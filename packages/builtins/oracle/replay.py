#!/usr/bin/env python3
"""Replay the same commands in Bash and omb, forcing Blood utilities on omb's PATH.

    scripts/offline python3 packages/builtins/oracle/replay.py OMB DISPATCHER REPORT.json

The dispatcher is the standalone omb_builtins.replay.main entry. This compares the
utility implementations, not a proposed native shell adapter. Commands started by
a utility use the standalone test runner. Neither program uses the user's home.
"""
import argparse
import json
import os
from pathlib import Path
import shlex
import shutil
import stat
import subprocess
import tempfile

SYSTEM_PATH = '/usr/bin:/bin'

# argv and stdin for the common cases. Each shell gets exactly the same files and cwd.
CASES = {
    'ast-grep': ("echo 'let beta = 1' > n.js; ast-grep run -l js -p 'let $A = $B' n.js", b''),
    'awk': ("awk '{n += $2} END {print n}'", b'a 2\nb 3\n'),
    'b2sum': ('b2sum a', b''),
    'base32': ('base32 -w 0', b'abc\x00'),
    'base64': ('base64 -w 0', b'abc\x00'),
    'basename': ('basename -s .txt folder/name.txt', b''),
    'cat': ('cat -n a b', b''),
    'chmod': ('chmod 600 a', b''),
    'cksum': ('cksum a', b''),
    'cmp': ('cmp -s a b', b''),
    'column': ("column -t -s ':'", b'name:value\na:2\n'),
    'combine': ('combine a and b', b''),
    'comm': ('comm -12 a b', b''),
    'cp': ('cp -p a copy', b''),
    'cut': ("cut -d ':' -f 2", b'a:bee:c\n'),
    'date': ('date -u -d @1234567890 +%FT%TZ', b''),
    'dd': ('dd if=a of=copy bs=1 count=5 status=none', b''),
    'df': ('df --output=fstype,target .', b''),
    'diff': ('diff a b', b''),
    'direnv': ("echo A=1 > .env; direnv dotenv bash .env", b''),
    'dirname': ('dirname folder/name.txt bare', b''),
    'du': ('du -b a b', b''),
    'entr': ('echo a | entr -nz /usr/bin/cat a', b''),
    'env': ('env ANSWER=42 /usr/bin/printenv ANSWER', b''),
    'errno': ('errno 2', b''),
    'fd': ('fd --color never -t f alpha tree', b''),
    'find': ("find tree -type f -name 'alpha*'", b''),
    'flock': ('flock -n lock /usr/bin/printf locked', b''),
    'file': ('file a tree; file -bi a', b''),
    'fold': ('fold -w 4', b'abcdef\n'),
    'free': ('free -k | head -n 1', b''),
    'fswatch': ('fswatch --version', b''),
    'grep': ('grep -nF beta a', b''),
    'gunzip': ('/usr/bin/gzip -c a > c.gz; gunzip c.gz', b''),
    'gzip': ('gzip -9c a | /usr/bin/gzip -dc', b''),
    'head': ('head -n 1 a', b''),
    'hostname': ('hostname', b''),
    'id': ('id', b''),
    'ifne': ('ifne /usr/bin/cat', b'content\n'),
    'isutf8': ('isutf8 a', b''),
    'jq': ('jq -c "[.a, (.b | length), (.b | add)]"', b'{"a":"x","b":[1,2.5]}\n'),
    'ln': ('ln -s a sym', b''),
    'lsof': ('lsof -w -p 2147483647', b''),
    'ls': ('ls -1 tree', b''),
    'md5': ('md5 a', b''),
    'md5sum': ('md5sum a', b''),
    'mkdir': ('mkdir -p x/y', b''),
    'mktemp': ('d=$(mktemp -d -p . tmp.XXXXXX) && [ -d "$d" ] && /usr/bin/rmdir "$d" && echo made', b''),
    'mv': ('mv a moved', b''),
    'nl': ('nl -ba a', b''),
    'nproc': ('nproc --all', b''),
    'od': ('od -An -tx1 a', b''),
    'open': ('DISPLAY=:9 open -W -a /usr/bin/touch --args made', b''),
    'paste': ('paste a b', b''),
    'pgrep': ('pgrep -c -x zzqqombrp', b''),
    'pidwait': ('pidwait -x zzqqombrp', b''),
    'pkill': ('pkill -0 -x zzqqombrp', b''),
    'ps': ('ps -o comm= -p 1', b''),
    'printenv': ('MARK=from-shell printenv MARK', b''),
    'readlink': ('readlink link', b''),
    'realpath': ('realpath --relative-to=. tree/alpha.txt link', b''),
    'rg': ('rg --color never -n beta a', b''),
    'rm': ('rm -r tree', b''),
    'rmdir': ('rmdir tree', b''),
    'rsync': ('rsync -ai --delete tree/ made; rsync -an --delete a made', b''),
    'sd': ("sd 'alpha' 'new'", b'alpha beta\n'),
    'sed': ("sed -i 's/beta/new/' a", b''),
    'seq': ('seq -s : 1 2 7', b''),
    'sg': ("echo 'let beta = 1' > n.js; sg run -l js -p 'let $A = $B' n.js", b''),
    'sha1sum': ('sha1sum a', b''),
    'sha224sum': ('sha224sum a', b''),
    'sha256sum': ('sha256sum a', b''),
    'sha384sum': ('sha384sum a', b''),
    'sha512sum': ('sha512sum a', b''),
    'shasum': ('shasum -a 256 a', b''),
    'shuf': ('shuf a | /usr/bin/sort', b''),
    'sleep': ('sleep 0.01', b''),
    'sort': ('sort -n -u', b'8\n2\n2\n10\n'),
    'split': ('split -l 1 a part.', b''),
    'sponge': ('sponge -a a', b'new\n'),
    'stat': ("stat -c '%n %s %F %a' a link", b''),
    'strings': ('strings -n 4', b'\x00abc\x00hello\x01world\x00'),
    'tac': ('tac a', b''),
    'tail': ('tail -n 1 a', b''),
    'tar': ('/bin/mkdir x && tar -cf - a link tree/alpha.txt tree/beta.txt | tar -xvf - -C x', b''),
    'tee': ('tee -a a b', b'new\n'),
    'top': ('top -r 0', b''),
    'touch': ('touch new', b''),
    'tr': ('tr a-z A-Z', b'alpha beta\n'),
    'truncate': ('truncate -s 3 a', b''),
    'ts': ("ts -s '%H:%M'", b'alpha\nbeta\n'),
    'uname': ('uname -s -m', b''),
    'uniq': ('uniq -c', b'a\na\nb\n'),
    'unzstd': ('/usr/bin/zstd -q a; unzstd -f a.zst', b''),
    'uptime': ('uptime -p /nonexistent/utmp', b''),
    'watchexec': ('watchexec --version', b''),
    'wc': ('wc -l -w -c a', b''),
    'which': ('which sh', b''),
    'whoami': ('whoami', b''),
    'xargs': ("xargs -n 1 /usr/bin/printf '<%s>\\n'", b'aa "b c"\n'),
    'xdg-open': ('DISPLAY=:9 xdg-open -W -a /usr/bin/touch --args made', b''),
    'xxd': ('xxd -g 1 a', b''),
    'yes': ('yes marker | /usr/bin/head -n 3', b''),
    'zcat': ('/usr/bin/gzip -c a | zcat', b''),
    'zstd': ('zstd -qc a | /usr/bin/zstd -dc', b''),
    'zstdcat': ('/usr/bin/zstd -qc a | zstdcat', b''),
}

# Installed programs of the same name from another implementation, known by a line of their output,
# and what GNU and upstream's builtin do instead. procps-ng's uptime takes no FILE operand; its top has
# no -r, which upstream's takes for the number of rows.
OTHER_SYSTEM = {
    'uptime': ('For more details see uptime(1).', dict(status=1, stdout='', stderr="uptime: couldn't get boot time\n")),
    'top': ("invalid option -- 'r'", dict(status=1, stdout='', stderr='top: row count must be greater than zero\n')),
    # `sg` of the login tools runs a command as a member of a group.
    'sg': ("group 'run' does not exist", dict(status=0, stdout='n.js:1:let beta = 1\n', stderr='')),
}

# The program on `PATH` comes first for these.
AFTER_PATH = {'file', 'rsync'}


def prepare(cwd):
    cwd.mkdir()
    (cwd / 'a').write_bytes(b'alpha\nbeta\n')
    (cwd / 'b').write_bytes(b'beta\ngamma\n')
    (cwd / 'tree').mkdir()
    (cwd / 'tree/alpha.txt').write_bytes(b'alpha\n')
    (cwd / 'tree/beta.txt').write_bytes(b'beta\n')
    (cwd / 'link').symlink_to('a')


def inventory(cwd):
    """Compare names, kinds, permissions, bytes and link targets, not wall-clock times."""
    effects = {}
    for entry in sorted(cwd.rglob('*')):
        meta = entry.lstat()
        item = {'mode': meta.st_mode}
        if stat.S_ISREG(meta.st_mode):
            item['text'] = entry.read_bytes().decode('latin1')
        if stat.S_ISLNK(meta.st_mode):
            item['target'] = os.readlink(entry)
        effects[entry.relative_to(cwd).as_posix()] = item
    return effects


def replay(shell, command, data, root, path, offline):
    cwd = root / 'work'
    prepare(cwd)
    env = dict(PATH=path, HOME=str(root / 'home'), TMPDIR=str(root / 'tmp'), LC_ALL='C.UTF-8',
               TERM='dumb', TZ='UTC', SHELL='/bin/bash', OMB_OFFLINE=offline, OMB_UTILITY_REPLAY='1')
    try:
        p = subprocess.run([*shell, command], cwd=cwd, env=env, input=data, capture_output=True,
                           timeout=15, umask=0o022)
        return dict(status=p.returncode, stdout=p.stdout.decode('latin1'), stderr=p.stderr.decode('latin1'),
                    files=inventory(cwd))
    except subprocess.TimeoutExpired as e:
        return dict(status='timeout', stdout=(e.stdout or b'').decode('latin1'),
                    stderr=(e.stderr or b'').decode('latin1'), files=inventory(cwd))
    finally:
        shutil.rmtree(cwd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--gate', action='store_true', help='exit nonzero if a comparison differs')
    parser.add_argument('omb', type=Path)
    parser.add_argument('dispatcher', type=Path)
    parser.add_argument('report', type=Path)
    parser.add_argument('names', nargs='*', choices=tuple(CASES), metavar='UTILITY')
    args = parser.parse_args()
    offline = os.environ.get('OMB_OFFLINE')
    if not offline or subprocess.run([offline, '--check']).returncode:
        parser.error('run this script inside scripts/offline')
    omb = [str(args.omb.resolve()), '__omp_worker_shell_process', '--']
    dispatcher = args.dispatcher.resolve()
    if not os.access(omb[0], os.X_OK) or not os.access(dispatcher, os.X_OK):
        parser.error('OMB and DISPATCHER must be executable files')
    results = {}
    with tempfile.TemporaryDirectory(prefix='omb-utility-replay-') as tmp:
        root = Path(tmp)
        for name in ('bin', 'home', 'tmp'):
            (root / name).mkdir()
        marker = root / 'dispatched'
        for name in CASES:
            wrapper = root / 'bin' / name
            wrapper.write_text(f'#!/bin/sh\nprintf "%s\\n" {shlex.quote(name)} >> {shlex.quote(str(marker))}\n'
                               f'exec {shlex.quote(str(dispatcher))} {shlex.quote(name)} "$@"\n')
            wrapper.chmod(0o700)
        for name in args.names or CASES:
            command, data = CASES[name]
            bash = replay(['/bin/bash', '-c'], command, data, root, SYSTEM_PATH, offline)
            marker.write_text('')
            own = replay(omb, command, data, root, f'{root}/bin:{SYSTEM_PATH}', offline)
            if marker.read_text().splitlines() != [name]:
                raise SystemExit(f'{name}: utility dispatcher did not run exactly once: {own}')
            other = OTHER_SYSTEM.get(name)
            if other and other[0] in bash['stdout'] + bash['stderr']:
                expected = dict(bash, **other[1])
                diff = [key for key in expected if own[key] != expected[key]]
                kind = 'different' if diff else 'other-system-command'
            else:
                diff = [key for key in bash if own[key] != bash[key]]
                kind = ('different' if diff or 'timeout' in (bash['status'], own['status']) else 'equal') if shutil.which(name, path=SYSTEM_PATH) else 'no-system-command'
            results[name] = dict(case=command, outcome=kind, differs=diff, bash=bash, omb=own)
            print(f'{name}: {kind}' + (f' ({", ".join(diff)})' if diff else ''), flush=True)
    args.report.write_text(json.dumps(results, indent=2) + '\n')
    print(', '.join(f'{sum(r["outcome"] == k for r in results.values())} {k}'
                    for k in ('equal', 'different', 'no-system-command', 'other-system-command')))
    return int(args.gate and any(r['outcome'] == 'different' for r in results.values()))


if __name__ == '__main__':
    raise SystemExit(main())
