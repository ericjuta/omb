"""Compare omb's shell utilities with standalone search programs on generated trees."""
import os
import subprocess
import sys

if __name__ == '__main__':
    offline = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'offline')
    if 'OMB_OFFLINE' not in os.environ:
        os.execv(offline, [offline, sys.executable, '-I', *sys.argv])
    if subprocess.run([offline, '--check'], check=False).returncode:
        sys.exit('refused: start inside scripts/offline')

import argparse
import array
import ctypes
import json
import platform
import resource
import shlex
import shutil
import socket
import struct
import tempfile
import time
from contextlib import ExitStack, contextmanager
from hashlib import sha256
from pathlib import Path
from statistics import median

TIMEOUT = 120
WORKER = '__omp_worker_shell_room'
FAMILIES = {'rg': ('omb-rg', 'bgrep', 'rg'), 'fd': ('omb-fd', 'bfd', 'fd')}
VERSIONS = {'omb': 'omb/', 'rg': 'ripgrep ', 'fd': ('fd ', 'fdfind '),
            'bgrep': 'bgrep ', 'bfd': 'bfd '}


def discover(name, override, cwd, env):
    # Never ask a shell to find an original: rg and fd can both be builtins.
    candidates = ['fd', 'fdfind'] if name == 'fd' else [name]
    path = override or next(filter(None, map(shutil.which, candidates)), None)
    info = {'path': path}
    if not path:
        return dict(info, unavailable='not on PATH: ' + ', '.join(candidates))
    try:
        binary = Path(path).resolve(strict=True)
        info['resolved'] = str(binary)
        proc = subprocess.run([binary, '--version'], cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=10, check=False)
        version = proc.stdout.decode(errors='replace').partition('\n')[0]
        info['version'] = version
        if proc.returncode or not version.startswith(VERSIONS[name]):
            return dict(info, unavailable=f'unexpected --version: {version!r}, exit {proc.returncode}')
        digest = sha256()
        with binary.open('rb') as source:
            for block in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(block)
        return dict(info, sha256=digest.hexdigest())
    except (OSError, subprocess.TimeoutExpired) as error:
        return dict(info, unavailable=str(error))


# Minimal client of packages/shell_host/{frames,worker}.blood. The terminal
# shell worker is not the Native room used for the embedded-process engine.
def number(n):
    return struct.pack('<Q', n)


def field(text):
    data = os.fsencode(text)
    return number(len(data)) + data


def frame(body):
    return struct.pack('<I', len(body)) + body


def receive(sock, kind):
    def read(n):
        data = bytearray()
        while len(data) < n:
            piece = sock.recv(n - len(data))
            if not piece:
                raise RuntimeError('room socket closed early')
            data.extend(piece)
        return bytes(data)

    while True:
        size, = struct.unpack('<I', read(4))
        if not 1 <= size <= 65536:
            raise RuntimeError(f'unexpected frame size {size}')
        body = read(size)
        if body[0] == 7:  # Jobs notification
            continue
        if body[0] != kind:
            raise RuntimeError(f'expected room frame {kind}, got {body[:100]!r}')
        return body


@contextmanager
def measure(sample, cpu_clock):
    if sample is None:  # dispatch check, correctness check, or warmup
        yield
        return
    cpu = cpu_clock()
    wall = time.perf_counter_ns()
    yield
    sample['wall_ns'] = time.perf_counter_ns() - wall
    sample['cpu_ns'] = cpu_clock() - cpu


@contextmanager
def room(binary, cwd, env):
    child, sock = socket.socketpair()
    with child, sock:
        sock.settimeout(TIMEOUT)
        # The single-threaded driver may already have fd 3 open. Remap only
        # in the child, without replacing a descriptor in the parent.
        def connect():
            if child.fileno() != 3:
                os.dup2(child.fileno(), 3)
                child.close()

        process = subprocess.Popen([binary, WORKER], cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, pass_fds=(3, child.fileno()),
                                   preexec_fn=connect)  # noqa: PLW1509 - single-threaded, see above
        child.close()
        try:
            pairs = b''.join(field(k) + field(v) for k, v in env.items())
            sock.sendall(frame(b'\1' + number(len(env)) + pairs + field(cwd)
                               + number(0) + b'\0' + number(0) + field('')))
            receive(sock, 1)  # Ready
            # Linux process CPU clock counts all worker threads while the
            # shell is still alive. No Python or unrelated child CPU.
            clock = ctypes.c_int()
            error = ctypes.CDLL(None).clock_getcpuclockid(process.pid, ctypes.byref(clock))
            if error:
                raise OSError(error, os.strerror(error))

            def run(argv, output, sample):
                start = frame(b'\2' + field(shlex.join(argv)) + b'\0' + number(0) + number(0))
                rights = (socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array('i', [output.fileno()]))
                with measure(sample, lambda: time.clock_gettime_ns(clock.value)):
                    if sock.sendmsg([start], [rights]) != len(start):
                        raise RuntimeError('short write to room')
                    end = receive(sock, 4)  # Ended
                if len(end) < 20 or any(end[9:12]):
                    raise RuntimeError(f'unexpected shell exit or cancellation: {end[:12]!r}')
                return struct.unpack_from('<Q', end, 1)[0]

            yield run
            sock.sendall(frame(b'\11'))  # Close
            if process.wait(timeout=10):
                raise RuntimeError(f'room exited {process.returncode}')
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()


def standalone(binary, cwd, env):
    def cpu_clock():
        usage = resource.getrusage(resource.RUSAGE_CHILDREN)
        return round((usage.ru_utime + usage.ru_stime) * 1e9)

    def run(argv, output, sample):
        with measure(sample, cpu_clock):
            proc = subprocess.run([binary, *argv[1:]], cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                  stdout=output, stderr=subprocess.PIPE, timeout=TIMEOUT, check=False)
        if proc.stderr:
            raise RuntimeError(f'exit {proc.returncode}, stderr: {proc.stderr[:160]!r}')
        return proc.returncode
    return run


def invoke(run, argv, sample=None):
    # Both write to regular files, never a TTY, a bounded pipe or /dev/null.
    with tempfile.TemporaryFile() as output:
        status = run(argv, output, sample)
        output.seek(0)
        return status, output.read()


def fixtures(root, load, threads):
    count, blocks = (4096, 262144) if load else (12, 8)
    line = b'synthetic ordinary text '.ljust(63, b'x') + b'\n'
    digest = sha256()
    files = size = 0

    def put(name, data):
        nonlocal files, size
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        digest.update(field(name) + number(len(data)))
        digest.update(data)
        files += 1
        size += len(data)

    put('small/one.txt', b'plain\nneedle\n')
    put('small/sub/two.log', b'plain\n')
    literal, regex, extension, names = [], [], [], []
    for i in range(count):
        stem = 'target' if i % 7 == 0 else 'other'
        ext = 'txt' if i % 3 == 0 else 'log'
        name = f'many/group-{i % 32:02}/part-{(i // 32) % 4}/{stem}-{i:04}.{ext}'
        first = f'entry {i:04} ' + ('needle' if i % 5 == 0 else 'plain')
        put(name, (first + '\n').encode() + line * (64 if load else 2))
        record = f'{name}:1:{first}'.encode()
        if i % 5 == 0:
            literal.append(record)
        if i % 2 == 0:
            regex.append(record)
        if ext == 'txt':
            extension.append(name.encode())
        if stem == 'target':
            names.append(name.encode())
    put('many/.hidden/target-9998.txt', b'entry 9998 needle\n')
    big = []
    for i in range(4):
        name = f'large/input-{i}.txt'
        put(name, line * blocks + b'needle\n')
        big.append(f'{name}:{blocks + 1}:needle'.encode())

    common = ['--no-ignore'] + (['-j', str(threads)] if threads else [])
    rg = ['-n', '-H', *common]
    fd = ['-t', 'f', *common]
    cases = [
        ('small literal', 'rg', [*rg, '-F', 'needle', 'small'], [b'small/one.txt:2:needle']),
        ('many literal', 'rg', [*rg, '-F', 'needle', 'many'], literal),
        ('many regex', 'rg', [*rg, '^entry [0-9]{3}[02468] ', 'many'], regex),
        ('large literal', 'rg', [*rg, '-F', 'needle', 'large'], big),
        ('large miss', 'rg', [*rg, '-F', 'absent', 'large'], []),
        ('small name', 'fd', [*fd, 'one', 'small'], [b'small/one.txt']),
        ('extension', 'fd', [*fd, '-e', 'txt', '.', 'many'], extension),
        ('name regex', 'fd', [*fd, r'^target-[0-9]+\.(txt|log)$', 'many'], names),
        ('name miss', 'fd', [*fd, '^absent$', 'many'], []),
    ]
    return {'files': files, 'bytes': size, 'sha256': digest.hexdigest()}, cases


def verify(status, output, expected_status, expected):
    if status != expected_status:
        return f'exit {status}, expected {expected_status}: {output[:120]!r}'
    if output and not output.endswith(b'\n'):
        return 'missing final newline'
    rows = output[:-1].split(b'\n') if output else []
    actual = sorted(row.removeprefix(b'./') for row in rows)
    if actual != expected:
        index = next((i for i, pair in enumerate(zip(actual, expected)) if pair[0] != pair[1]),
                     min(len(actual), len(expected)))
        return (f'{len(actual)} records, expected {len(expected)}; first difference at {index}: '
                f'{actual[index:index+1]!r} vs {expected[index:index+1]!r}')
    return None


FAILURES = (OSError, RuntimeError, subprocess.TimeoutExpired)


def runners(stack, tools, root, env):
    active, missing = {}, {}
    for name, info in tools.items():
        if name != 'omb' and 'unavailable' not in info:
            active[name] = standalone(info['resolved'], root, env)
    omb = tools['omb']
    if 'unavailable' not in omb:
        try:
            run = stack.enter_context(room(omb['resolved'], root, env))
        except FAILURES as error:
            omb['unavailable'] = f'room: {error}'
    for family, group in FAMILIES.items():
        for name in group[1:]:
            if name not in active:
                missing[name] = tools[name]['unavailable']
        name = group[0]
        if 'unavailable' in omb:
            missing[name] = omb['unavailable']
            continue
        try:
            code, out = invoke(run, ['type', family])
            if code or out != f'{family} is a shell builtin\n'.encode():
                raise RuntimeError(f'not a builtin: {out[:100]!r}')
            code, version = invoke(run, [family, '--version'])
            if code or not version.startswith((family + ' ').encode()):
                raise RuntimeError(f'unexpected version: {version[:100]!r}')
            omb[family] = {'dispatch': out.decode().strip(), 'version': version.decode().strip()}
            active[name] = run
        except FAILURES as error:
            missing[name] = str(error)
    return active, missing


def benchmark(cases, active, warmups, repeats):
    def check(case, name, expected, phase, timed=False):
        sample = {} if timed else None
        row = case['tools'][name]
        try:
            argv = [case['family'], *case['args']]
            code, out = invoke(active[name], argv, sample)
            problem = verify(code, out, case['expected_exit'], expected)
        except FAILURES as error:
            problem = str(error) or type(error).__name__
        if problem:
            # Discard earlier samples if even one repetition disagrees.
            row.clear()
            row['incomparable'] = f'{phase}: {problem}'
        elif timed:
            row['samples'].append(sample)

    # Check every candidate against the generator, not against a possibly
    # missing original. No timing rounds start until all cases are checked.
    results = []
    for label, family, args, records in cases:
        records.sort()
        rows = {name: {'samples': []} for name in FAMILIES[family] if name in active}
        case = {
            'case': label, 'family': family, 'args': args, 'expected_records': len(records),
            'expected_exit': int(family == 'rg' and not records), 'tools': rows,
        }
        results.append(case)
        for name in rows:
            check(case, name, records, 'preflight')

    for case, (_, _, _, records) in zip(results, cases):
        rows = case['tools']
        for trial in range(warmups + repeats):
            names = [name for name in rows if 'samples' in rows[name]]
            if not names:
                break
            offset = trial % len(names)
            for name in names[offset:] + names[:offset]:
                check(case, name, records, f'trial {trial}', trial >= warmups)
        valid = [row for row in rows.values() if 'samples' in row]
        case['paired'] = len(valid) >= 2
        for row in valid:
            row['median_ms'] = {key: median(s[key + '_ns'] for s in row['samples']) / 1e6
                                for key in ('wall', 'cpu')}
    return results


def report(data):
    def log(text):
        print(text, file=sys.stderr)

    log(f"{data['profile']} | {data['fixture']['files']} synthetic files | "
        f"{data['warmups']} warmups + {data['repeats']} measured")
    for name, info in data['tools'].items():
        if 'resolved' in info:
            log(f"{name}: {info['resolved']} {info.get('version', '')}")
    for name in FAMILIES:
        if name in data['tools']['omb']:
            info = data['tools']['omb'][name]
            log(f"{info['dispatch']} ({info['version']})")
    for name, reason in data['unavailable'].items():
        log(f'{name}: unavailable: {reason}')
    log('Median ms: wall / CPU. Warm omb room vs new CLI process. Smoke is not a ranking.')
    for case in data['results']:
        for name, row in case['tools'].items():
            prefix = f"{case['case']:14} {name:8}"
            if 'incomparable' in row:
                log(f"{prefix} incomparable: {row['incomparable']}")
            else:
                values = row['median_ms']
                suffix = '' if case['paired'] else ' (no peer)'
                log(f"{prefix} {values['wall']:9.3f} / {values['cpu']:9.3f}{suffix}")
    json.dump(data, sys.stdout, indent=2)
    print()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in VERSIONS:
        parser.add_argument('--' + name, metavar='BINARY', help='explicit local executable instead of PATH')
    parser.add_argument('--load', action='store_true', help='use large trees and repeated runs (requires --omb)')
    parser.add_argument('--threads', type=int, help='pass -j N to all tools, otherwise use tool defaults')
    parser.add_argument('--repeats', type=int, help='measured runs (default: smoke 1, load 9)')
    args = parser.parse_args()
    if not sys.platform.startswith('linux'):
        parser.error('requires Linux scripts/offline and process CPU clocks')
    if args.load and not args.omb:
        parser.error('--load requires an explicit --omb release binary')
    if any(n is not None and n < 1 for n in (args.threads, args.repeats)):
        parser.error('threads and repeats must be positive')
    repeats = args.repeats or (9 if args.load else 1)
    warmups = 2 if args.load else 0
    with tempfile.TemporaryDirectory(prefix='search-') as tmp, ExitStack() as stack:
        base = Path(tmp)
        root = base / 'tree'
        root.mkdir()
        (base / 'empty').mkdir()
        home = base / 'home'
        home.mkdir()
        env = {
            'HOME': str(home), 'PATH': str(base / 'empty'), 'TMPDIR': tmp,
            'LC_ALL': 'C', 'OMB_OFFLINE': os.environ['OMB_OFFLINE'],
        }
        for key in ('CONFIG', 'DATA', 'STATE', 'CACHE'):
            env[f'XDG_{key}_HOME'] = str(home / key.lower())
        tools = {name: discover(name, getattr(args, name), root, env) for name in VERSIONS}
        active, missing = runners(stack, tools, root, env)
        if args.load and not any(name.startswith('omb-') for name in active):
            parser.error(f'cannot run load without omb builtins: {missing}')
        fixture, cases = fixtures(root, args.load, args.threads)
        results = benchmark(cases, active, warmups, repeats)
    report({
        'profile': 'load' if args.load else 'smoke', 'fixture': fixture,
        'warmups': warmups, 'repeats': repeats, 'threads': args.threads,
        'tools': tools, 'unavailable': missing, 'results': results,
        'harness_sha256': sha256(Path(__file__).read_bytes()).hexdigest(),
        'platform': platform.platform(), 'cpus': len(os.sched_getaffinity(0)),
        'python': platform.python_version(),
        'dispatch': f'omb {WORKER} on empty PATH (persistent); standalone via resolved path (fresh)',
        'cpu': 'omb process clock; standalone user + system from RUSAGE_CHILDREN',
    })
    return 0 if any('samples' in row for c in results for row in c['tools'].values()) else 1


if __name__ == '__main__':
    sys.exit(main())
