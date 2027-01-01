#!/usr/bin/env python3
"""Compare this package's direnv with the one inside omp's shell.

  compare.py OMP DISPATCHER SCRATCH

OMP is a program that runs a command line in omp's shell, without a network and with a home of its own: `OMP DIR LINE`.
DISPATCHER is built from dispatch.blood.in (see PARITY.md). SCRATCH is a directory that this script makes and that must
not be there yet. Status and both outputs are compared. `gzenv` is unpacked and the random mark of `gha` replaced first.
"""
import base64
import json
import os
import random
import re
import shlex
import subprocess
import sys
import zlib
from pathlib import Path

SHELLS = 'bash elvish fish gha gzenv json murex pwsh systemd tcsh vim zsh'.split()
FILES = 800
DUMPS = 25


def env_text(rng):
    """One made-up .env file. Most lines of two in three are in order; the others have what comes."""
    tidy = rng.random() < .67
    names = ['A', 'B', 'C_1', 'PATH', 'x.y', '9Z', 'HOME', 'LONG_NAME', 'EMPTY']
    bits = ['a', 'b c', '$A', '${B}', '${NONE:-x y}', '${EMPTY:-d}', '${A:-}', '$PWD', '$HOME', '$NONE', '\\$A', '\\n', '\\r', '\\t', '\\\\', '\\"', "\\'", '#', ' # ', '$', '$$', '${', '${}',
            '$1', '${1}', '$*x', '${A B}', '${é}', 'é', '\u00a0', '=', ':', ': ', '  ', '\t', '{', '}', '\\', '`id`', '$(id)', '<&>', '\u2028', '\x01', '*?[', '\f', '\v', "'", '"', '~', ';', ',', '-', '/x/y']

    def value(depth=0):
        body = ''.join(rng.choice(bits) for _ in range(rng.randint(0, 5)))
        kind = rng.randrange(8)
        if kind < 2:
            return re.sub(r'[\s#]', '', body) if tidy else body
        if kind < 4:
            return '"' + body.replace('"', '\\"' if tidy or rng.random() < .8 else '"') + '"'
        if kind < 5:
            return "'" + body.replace("'", '') + "'"
        if kind < 6 and depth == 0:
            quote = rng.choice('"\'')
            return quote + '\n'.join(value(1).replace(quote, rng.choice(['', '\\' + quote, quote]) if rng.random() < .3 else '') for _ in range(rng.randint(2, 4))) + quote
        return re.sub(r'[\s#\'"]', '', body)

    def line():
        r = rng.random()
        if r < .06:
            return rng.choice(['', '# note', '  # note $A', '\t', '#', ' ', '\u00a0'])
        if r < (.07 if tidy else .1):
            return rng.choice(['nonsense', '=x', ':x', 'A', 'export', 'export A', 'A B=1', 'A-B=1', 'A:b', 'export=1', 'export = 1', 'export: 2', "A='open", 'B="open', 'A=b c', 'é=1', '-=1'])
        text = rng.choice(['', '', '', ' ', '\t']) + rng.choice(['', '', 'export ', 'export\t ', 'exportA', 'export']) + rng.choice(names)
        text += rng.choice(['=', '=', '=', ' = ', '= ', ' =', ': ', ':\t'] + ([] if tidy else [':', ' : ']))
        return text + value() + rng.choice(['', '', '', ' ', '\t', ' # note', '# x', ' # it\'s "x"'] + ([] if tidy else ['\u00a0', ' x']))

    end = rng.choice(['\n', '\n', '\n', '\r\n', '\r', '\n\n'])
    return end.join(line() for _ in range(rng.randint(1, 6))) + rng.choice(['', end])


def odd(rng):
    bits = ['a', 'Z', '0', ' ', '\n', '\t', '\r', "'", '"', '\\', '$', '`', '!', '%', '#', '*', '?', '[', ']', '{', '}', '(', ')', '<', '>', '&', '|', ';', ':', '=', '~', '^', '@', ',', '.', '-', '_', '/',
            '\x01', '\x1b', '\x7f', '\b', '\f', '\v', 'é', '\u2028', '\u2029', '😀', '\u0301', '\u00a0', '\\n', "''", '::', '+']
    text = ''.join(rng.choice(bits) for _ in range(rng.randint(0, 12)))
    return rng.choice([text, text, "'" + text + "'", '"' + text + '"', '"', "'", ''])


class Cases:
    def __init__(self, root):
        self.root, self.list = root, []

    def add(self, group, cwd, args, env=None, home=True):
        base = {'HOME': f'{self.root}/home', 'XDG_DATA_HOME': f'{self.root}/data', 'XDG_CONFIG_HOME': f'{self.root}/config', 'XDG_CACHE_HOME': f'{self.root}/cache',
                'PATH': '/usr/bin:/bin', 'TERM': 'dumb', 'TZ': 'UTC'} if home else {}
        base.update(env or {})
        self.list.append((group, cwd, args, {k: v for k, v in base.items() if v is not None}))

    def script(self, program, out):
        lines = []
        for n, (_, cwd, args, env) in enumerate(self.list):
            words = ' '.join(shlex.quote(w) for w in [f'{k}={v}' for k, v in env.items()] + [*program, *args])
            lines.append(f'cd {shlex.quote(str(cwd))}; env -i {words} >{out}/{n}.out 2>{out}/{n}.err </dev/null; echo $? >{out}/{n}.status')
        return '\n'.join(lines) + '\n'


def answer(out, n, args):
    read = lambda name: (out / f'{n}.{name}').read_bytes()
    text = read('out')
    shell = args[1] if len(args) > 1 else 'gzenv' if args and args[0] == 'dump' else ''
    if args and args[0] in ('dotenv', 'dump') and text:
        if shell == 'gzenv':
            text = zlib.decompress(base64.urlsafe_b64decode(text))
        if shell == 'gha':
            marks = {}
            text = re.sub(rb'ghadelimiter_[0-9a-f]{32}', lambda m: b'MARK%d' % marks.setdefault(m[0], len(marks)), text)
    return read('status').strip(), text, read('err')


def inventory(root):
    found = []
    for at, dirs, files in os.walk(root):
        for name in dirs + files:
            s = os.lstat(f'{at}/{name}')
            found.append((f'{at}/{name}', s.st_size if name in files else 0, s.st_mtime_ns))
    return sorted(found)


def main():
    omp, dispatcher, root = sys.argv[1], str(Path(sys.argv[2]).resolve()), Path(sys.argv[3])
    root.mkdir()
    root = root.resolve()
    rng = random.Random(20261231)
    for name in ('home', 'data', 'config', 'cache', 'ours', 'theirs', 'files'):
        (root / name).mkdir()
    cases = Cases(root)

    # .env files
    texts = {env_text(rng) for _ in range(FILES)}
    for n, text in enumerate(sorted(texts)):
        data = text.encode()
        if n % 40 == 7:
            data = data.replace(b'a', b'\xff\xc3a', 1)
        (root / 'files' / f'{n}.env').write_bytes(data)
        for shell in rng.sample(SHELLS, 3):
            cases.add('dotenv', root, ['dotenv', shell, f'files/{n}.env'], {'EMPTY': '', 'B': odd(rng) if n % 3 else 'from env'})
    (root / 'plain').mkdir()
    (root / 'plain/.env').write_text('HERE=$PWD\nA=${HOME}\n')
    (root / 'plain/locked').write_text('A=1\n')
    (root / 'plain/locked').chmod(0)
    for args in ([], ['bash'], ['bash', ''], ['bash', '../plain/./.env'], ['bash', str(root / 'plain/.env')], ['bash', '.'], ['bash', 'none'], ['bash', 'locked'], ['bash', '.env/x'], ['csh'], ['-zsh', '.env', 'more'], ['', '.env']):
        cases.add('dotenv', root / 'plain', ['dotenv', *args])

    # dump
    for shell in SHELLS + ['', 'ksh', '/bin/bash/', '--', None]:
        for n in range(DUMPS):
            env = {rng.choice(['A', 'B1', '_x', 'PATH', 'a.b', 'x-y', 'n*?[]{}', 'é', '1a', "q'"]) + str(rng.randrange(3) or ''): odd(rng) for _ in range(rng.randint(0, 6))}
            cases.add('dump', root, ['dump'] + ([shell] if shell is not None else []), env, home=False)

    # hook, version, help
    for shell in SHELLS + ['', 'ksh', '-zsh', '/usr/bin/fish', None]:
        for path in (None, '/opt/direnv', "/opt/my direnv's $x"):
            cases.add('hook', root, ['hook'] + ([shell] if shell is not None else []), {'DIRENV_EXE_PATH': path})
    cases.add('hook', root, ['hook', 'bash'], home=False)
    cases.add('hook', root, ['hook', 'bash'], {'HOME': '/h', 'XDG_CACHE_HOME': '/c'}, home=False)
    for v in ['2.38.2', '2.38.3', 'v2', '3', '2.x', '', 'v', 'V2', '02.1', '2.38.2-rc1', '2.38.2-01', '2.38.2-0a', '2.38.9-a+b', '2.38.2+', '2.38.2+01', '2.38.2-', '2.38', '2.38-a', '2.', '2.38.2.1', '2.100', '10.0.0', '2.9.99', '00', '0', '2.38.2-a..b', '2.38.2+é']:
        cases.add('version', root, ['version', v])
    for args in (['version'], ['--version'], ['--version', '9'], ['help'], ['--help'], ['help', 'x'], ['--help', 'x']):
        cases.add('help', root, args)

    # .envrc files; the lists are omp's own work
    tree = root / 'rc'
    for name in ('none', 'allowed/sub/deeper', 'denied', 'new', 'changed', 'both', 'dir/.envrc', 'dotenv', 'trusted/x', 'exact', 'broken', 'older'):
        (tree / name).mkdir(parents=True)
    for name in ('allowed', 'denied', 'new', 'changed', 'both', 'trusted', 'exact', 'older'):
        (tree / name / '.envrc').write_text(rng.choice(['', 'export A=1\n']))
    (tree / 'dotenv/.env').write_text('A=1\n')
    (tree / 'linked').mkdir()
    (tree / 'linked/.envrc').symlink_to('../allowed/.envrc')
    (tree / 'by-link').symlink_to('allowed')
    (tree / 'broken/.envrc').symlink_to('nowhere')
    os.utime(tree / 'older/.envrc', (86400, 86400))
    home = f"env -i HOME={root}/home XDG_DATA_HOME={root}/data XDG_CONFIG_HOME={root}/config XDG_CACHE_HOME={root}/cache PATH=/usr/bin:/bin TERM=dumb"
    setup = '\n'.join(f'{home} direnv {verb} {tree}/{name}/.envrc' for verb, name in (('allow', 'allowed'), ('deny', 'denied'), ('allow', 'changed'), ('allow', 'both'), ('deny', 'both'), ('allow', 'linked')))
    (root / 'setup.sh').write_text(setup + f'\ncd {root}\n{home} direnv watch json {tree}/allowed/.envrc {tree}/none/absent > {root}/watches\n')
    made = subprocess.run([omp, str(root), '. ./setup.sh'], capture_output=True, text=True, timeout=120)
    if made.returncode or not (root / 'data/direnv/allow').is_dir():
        raise SystemExit(f'omp made no lists: {made}')
    (tree / 'changed/.envrc').write_text('export A=3\n')
    watches = json.loads((root / 'watches').read_text())['DIRENV_WATCHES']
    old = base64.urlsafe_b64encode(zlib.compress(json.dumps([{'Path': '/a "b"\u0301', 'Modtime': 5, 'Exists': True}, {}, {'modtime': 10**12}, {'path': str(tree), 'modtime': -1}]).encode())).decode()
    configs = ['', '[global]\nload_dotenv = true\n', f'load_dotenv = true\nwarn_timeout = "90s"\n[whitelist]\nprefix = ["{tree}/trusted", "~/x"]\nexact = ["{tree}/exact", "{tree}/new/.envrc", "~/y", "/b/../a", "/b/../a"]\n',
               '[global]\nbash_path = "/my/bash"\ndisable_stdin = true\nlog_filter = "a+"\nstrict_env = true\nskip_dotenv = true\n', 'load_dotenv = false\n[global]\nload_dotenv = true\n']
    bad = ['load_dotenv = "yes"\n', '[whitelist]\nprefix = "x"\n', '[whitelist]\nexact = [1]\n', '[global]\nwarn_timeout = 5\n', 'warn_timeout = "5"\n', 'warn_timeout = "5q"\n', 'warn_timeout = "é"\n', 'log_filter = "a("\n', 'log_format = 1\n', 'global = 1\nwarn_timeout = "1.50ms"\n', 'whitelist = [1]\n']
    dirs = sorted(p for p in tree.rglob('*') if p.is_dir()) + [tree, tree / 'by-link/sub']
    for n, text in enumerate(configs + bad):
        where = root / 'config' / f'c{n}'
        where.mkdir()
        if text:
            (where / ('direnv.toml' if n % 2 else 'config.toml')).write_text(text)
        for at in dirs if n < len(configs) else dirs[:1]:
            for args in (['status'], ['status', '--json'], ['status', '-json', 'x']):
                cases.add('status', at, args, {'DIRENV_CONFIG': str(where), 'TZ': rng.choice(['UTC', 'Europe/Berlin', 'America/St_Johns', None]), 'TERM': rng.choice(['dumb', 'xterm'])})
    for text in ('5s', '-1h', '0', '1.5us', '1h1ns', '999ns', '3ms', '', 'x', '1', '1.', '1s2', '.5m', '100000000h', '7d', '+3s', '1µs', '1s 2s'):
        cases.add('status', tree, ['status'], {'DIRENV_WARN_TIMEOUT': text, 'TERM': None})
    for env in ({'DIRENV_WATCHES': watches}, {'DIRENV_WATCHES': old}, {'DIRENV_WATCHES': 'x'}, {'DIRENV_WATCHES': ''}, {}, {'DIRENV_WATCHES': base64.urlsafe_b64encode(zlib.compress(b'null')).decode()}):
        for file in ('allowed/.envrc', 'denied/.envrc', 'gone/.envrc'):
            for args in (['status'], ['status', '--json']):
                cases.add('loaded', tree / 'new', args, {'DIRENV_FILE': f'{tree}/{file}', **env})
    cases.add('status', tree, ['status'], {'PATH': ''})
    cases.add('status', tree, ['status'], {'PATH': None, 'DIRENV_BASH': '/x/bash'})
    cases.add('status', tree, ['status'], {'HOME': None, 'XDG_DATA_HOME': None})
    cases.add('status', tree, ['status'], {'XDG_DATA_HOME': '', 'XDG_CONFIG_HOME': '', 'XDG_CACHE_HOME': ''})

    before = inventory(root / 'data') + inventory(tree) + inventory(root / 'config') + inventory(root / 'files')
    (root / 'theirs.sh').write_text(cases.script(['direnv'], root / 'theirs'))
    (root / 'ours.sh').write_text(cases.script([dispatcher], root / 'ours'))
    subprocess.run([omp, str(root), '. ./theirs.sh'], timeout=1200, check=True)
    subprocess.run(['/bin/bash', str(root / 'ours.sh')], timeout=1200, check=True)
    if before != inventory(root / 'data') + inventory(tree) + inventory(root / 'config') + inventory(root / 'files'):
        raise SystemExit('a file has changed')

    total, wrong = {}, {}
    for n, (group, cwd, args, env) in enumerate(cases.list):
        ours, theirs = answer(root / 'ours', n, args), answer(root / 'theirs', n, args)
        total[group] = total.get(group, 0) + 1
        if ours != theirs:
            wrong[group] = wrong.get(group, 0) + 1
            if wrong[group] <= 8:
                print(f'--- {n} {group} {args} in {cwd} with { {k: v for k, v in env.items() if k not in ("HOME", "PATH")} }\nomb {ours}\nomp {theirs}')
    failed = sum((root / 'theirs' / f'{n}.status').read_text() != '0\n' for n in range(len(cases.list)))
    print(f'{len(texts)} .env files. Cases: ' + ', '.join(f'{g} {t}' for g, t in total.items()) + f'; {len(cases.list)} in all, {failed} of them errors in omp too. {sum(wrong.values())} differ {wrong or ""}')
    return bool(wrong)


if __name__ == '__main__':
    raise SystemExit(main())
