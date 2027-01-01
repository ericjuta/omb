#!/usr/bin/env python3
"""Compares `open` and `xdg-open` with omp's own on generated command lines and generated desktops.

compare.py DISPATCH OMP SCRATCH [--seed N] [--lines N] [--desktops N] [--only N]

DISPATCH is the program made of dispatch.blood.in, OMP the installed omp. Both run inside of scripts/offline, which the variable
OMB_OFFLINE names. No real application can be reached: every directory of desktop entries, every program that may be started and the
address of the session bus are made up in SCRATCH. Each program that is started writes its arguments, directory, streams and
environment into a file of its own, and these are compared with the status, both outputs and the files that are left behind.
"""
import argparse
import os
import random
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

RECORDER = r'''#!/bin/sh
fds="$(readlink /proc/$$/fd/0) $(readlink /proc/$$/fd/1) $(readlink /proc/$$/fd/2)"
{
  echo "program ${0##*/}"
  for a; do printf 'arg <%s>\n' "$a"; done
  case "$1" in */open_*.txt) cat "$1" ;; esac
  echo "in $PWD"
  echo "streams $fds"
  env | grep -E '^(T_|LANG=|DISPLAY=|PATH=|HOME=|XDG_)' | sort
  [ "$(readlink /proc/$$/fd/0)" = /dev/null ] || { echo "input"; cat; }
} > "$T_LOG/$$.new"
echo "said by $1"
echo "complained by $1" >&2
mv "$T_LOG/$$.new" "$T_LOG/$$.txt"
'''

FILES = {
    'note.txt': 'plain text\n', 'a b.txt': 'text\n', 'caf\u00e9 #1.md': '# x\n', 'page.html': '<p>\n', 'PAGE.HTML': '<p>\n', 'noext': 'hello\n', 'htmlish': ' \n<!DocType HTML>',
    'pic.png': '\x89PNG', 'pdf': '%PDF-1.7', 'zip.bin': 'PK\x03\x04', 'bin': '\x00\x01', 'script.py': 'print()\n', 'Makefile': 'all:\n', 'x.tar.gz': '\x1f\x8b', 'dir/in.txt': 'in\n', 'd-e/x.c': 'c\n',
    'empty': '', '%41.txt': 'percent\n', 'x.C': 'c++\n', 'ls.1': 'man\n', '-dash': 'dash\n', '--args': 'args\n', 'mailto:me': 'file\n', 'app.desktop/f': '',
}
TYPES = ['text/plain', 'text/html', 'text/markdown', 'text/x-python', 'text/x-makefile', 'text/x-csrc', 'image/png', 'application/pdf', 'application/zip', 'application/gzip', 'application/x-compressed-tar',
         'inode/directory', 'application/octet-stream', 'x-scheme-handler/https', 'x-scheme-handler/mailto', 'x-scheme-handler/x-odd']
URLS = ['https://example.com/a?b=c#d', 'HTTPS://EXAMPLE.com', 'mailto:someone@example.com', 'x-odd:thing', 'nosuch://host/x', 'ftp:', 'http://h/%20%s%%']


class Case:
    def __init__(self, number, words, env, tree, stdin=''):
        self.number, self.words, self.env, self.tree, self.stdin = number, words, env, tree, stdin


def handler_env(root, rng, display=True):
    env = {'HOME': f'{root}/home', 'PATH': f'{root}/bin:/usr/bin:/bin', 'XDG_CONFIG_HOME': f'{root}/config', 'XDG_CONFIG_DIRS': f'{root}/etc1:{root}/etc2', 'XDG_DATA_HOME': f'{root}/data',
           'XDG_DATA_DIRS': f'{root}/share1:{root}/share2', 'XDG_RUNTIME_DIR': f'{root}/run', 'DBUS_SESSION_BUS_ADDRESS': f'unix:path={root}/no-bus', 'T_LOG': f'{root}/log', 'T_MORE': 'x y'}
    if display:
        env[rng.choice(['DISPLAY', 'DISPLAY', 'WAYLAND_DISPLAY'])] = ':made-up'
    return env


def base_tree(root):
    tree = {f'work/{name}': text for name, text in FILES.items()}
    for name in ['view', 'edit', 'browse', 'term', 'files', 'two words']:
        tree[f'bin/{name}'] = RECORDER
    tree['bin/lost'] = '#!/nonexistent/interpreter\n'
    tree['bin/plain'] = 'echo "a text"\n'
    tree['bin/unready'] = None
    for name in ['log/.keep', 'home/.keep', 'run/.keep']:
        tree[name] = ''
    return tree


GLOBS = ['50:text/plain:*.txt', '50:text/markdown:*.md', '50:text/html:*.html', '50:text/html:*.htm', '50:image/png:*.png', '50:text/x-python:*.py', '50:text/x-makefile:[Mm]akefile', '50:application/gzip:*.gz',
         '50:application/x-compressed-tar:*.tar.gz', '50:text/x-csrc:*.c', '50:text/x-c++src:*.C:cs', '60:text/x-readme:note*', '40:text/x-odd:*', '50:text/troff:*.[0-9]', '50:text/plain:a?b.*', 'x:bad:*.txt', '50:short',
         '+50:text/html:page.*', '80:text/x-special:*[!a-z]1*', '50:text/x-csrc:*.C', '4294967296:text/x-big:*.txt', '50:text/upper:PAGE.*:foo,cs', '# comment']


def a_line(rng, root):
    """A command line, most of them with something wrong."""
    flags = ['-n', '-g', '-j', '-F', '-W', '-e', '-t', '-R', '-f', '--wait-apps', '--reveal', '--new', '--hide', '--background', '--fresh', '-h', '-H', '--header', '--help', '-Wn', '-gjF', '-WR',
             '--wait', '-x', '--version', '-V', '--nope', '--reveal=x', '-', '--', '-We']
    good = ['-n', '-g', '-j', '-F', '-W', '-e', '-t', '-R', '-f', '--reveal', '-Wn']
    options = ['-a', '-b', '-s', '-u', '--url', '-i', '--stdin', '-o', '--stdout', '-E', '--stderr', '--env', '--arch', '--ur']
    values = ['view', 'viewer', 'viewer.desktop', 'Some Name', '', 'gone', 'note.txt', 'out.log', 'dir/out.log', 'gone/out.log', 'https://example.com', 'A=1', '=x', '-n', '--', 'arm64', '/', 'file:///nonexistent', f'file://{root}/work/note.txt',
              f'file://localhost{root}/work/a%20b.txt', 'local://x', 'lost', 'plain', 'unready', 'two words', './note.txt', '../bin/view', 'sub.viewer', 'EDITOR']
    operands = list(FILES) + URLS + ['gone.txt', 'gone/x', '.', '..', '/', '', './dir/', 'dir//in.txt', 'agent://x', f'file://{root}/work/gone', f'FILE:{root}/work/pdf?x#y', 'C:\\x', 'a:b', 'file:%', 'file://other/x', 'local://note.txt']
    words = []
    for _ in range(rng.choice([0, 1, 1, 2, 2, 3, 4])):
        kind = rng.random()
        if kind < 0.3:
            words.append(rng.choice(flags if rng.random() < 0.4 else good))
        elif kind < 0.6:
            name, value = rng.choice(options), rng.choice(values)
            shape = rng.random()
            if shape < 0.7:
                words += [name, value]
            elif shape < 0.85:
                words.append(f'{name}={value}' if name.startswith('--') else name + value)
            else:
                words.append(name)
        else:
            words.append(rng.choice(operands))
    if rng.random() < 0.15:
        words += ['--args'] + [rng.choice(['-x', '--args', 'a b', '--', '', '%f', '-W']) for _ in range(rng.randrange(3))]
    return words


STANDARD = {
    'data/applications/viewer.desktop': '[Desktop Entry]\nName=Some Name\nExec=view --file %f\n',
    'data/applications/org.sub.viewer.desktop': '[Desktop Entry]\nName=Other\nExec=edit %U\n',
    'share1/applications/Editor.desktop': '[Desktop Entry]\nName=Ed\nExec=edit %F\n',
    'share2/applications/files.desktop': '[Desktop Entry]\nName=Files\nExec=files %u\n',
    'config/mimeapps.list': '[Default Applications]\ntext/plain=Editor.desktop\ninode/directory=files.desktop\nx-scheme-handler/https=viewer.desktop\n',
    'data/mime/globs2': '\n'.join(GLOBS[:12]) + '\n',
}


def line_case(rng, root, number):
    tree = {**base_tree(root), **STANDARD}
    env = handler_env(root, rng, display=rng.random() < 0.6)
    if rng.random() < 0.5:
        env['BROWSER'] = rng.choice(['browse', 'gone:browse --new %s', 'browse %s %c %% %x', '::', 'gone', 'lost:browse', 'two words'])
    return Case(number, [rng.choice(['open', 'xdg-open'])] + a_line(rng, root), env, tree, stdin='from input\n')


def exec_line(rng):
    programs = ['view', 'edit', 'browse', '"two words"', 'files', '"vi"ew', '"../bin/view"'] * 4 + ['gone', 'lost', '""', 'plain', 'unready', '/nonexistent/x']
    parts = ['%f', '%F', '%u', '%U', '%i', '%c', '%k', '%%', '--x=%f', '--url=%u', '%d%n', '--old=%m', '"%f"', '"a \\\\"b"', '"a\\\\$x"', '\\s', 'a\\tb', '"with space"', '%', '--name=%c!', '%F%F', "'%f'", '"\\\\\\\\"', 'caf\u00e9', '\\\\', '%z', '""']
    out = [rng.choice(programs)] + [rng.choice(parts) for _ in range(rng.randrange(4))]
    if rng.random() < 0.03:
        out.append('"open')
    if rng.random() < 0.02:
        return rng.choice(['', '%i', '%f', '  '])
    return rng.choice([' ', ' ', '  ', '\\t']).join(out)


def desktop_case(rng, root, number):
    tree = base_tree(root)
    places = ['data/applications', 'share1/applications', 'share2/applications']
    ids = ['viewer', 'kde4-okular', 'org.example.Editor', 'a-b-c', 'Firefox', 'org.gnome.TextEditor', 'plain', 'x.y']
    known = []
    for app in rng.sample(ids, rng.randint(2, 7)):
        spot = app
        if '-' in app and rng.random() < 0.7:
            at = rng.choice([i for i, c in enumerate(app) if c == '-'])
            spot = app[:at] + '/' + app[at + 1:]
        rows = [('Type', 'Application'), ('Name', rng.choice([app, app.upper(), 'Text Editor', 'App \\s x', 'Okular ']))]
        if rng.random() < 0.95:
            rows.append(('Exec', exec_line(rng)))
        if rng.random() < 0.4:
            rows.append(('Icon', rng.choice(['an-icon', '', '/x/y.png', 'two words'])))
        if rng.random() < 0.15:
            rows.append(('Terminal', rng.choice(['true', 'true', 'false', 'True'])))
        if rng.random() < 0.15:
            rows.append(('DBusActivatable', rng.choice(['true', 'false'])))
        if rng.random() < 0.3:
            rows.append(('Path', rng.choice([f'{root}/work/dir', f'{root}/work', '/nonexistent/place', 'relative', '', f'{root}/work/noext'])))
        rows.append(('Name[de]', 'Anwendung'))
        rng.shuffle(rows)
        gap = rng.choice(['=', '=', ' = '])
        text = rng.choice(['', '# comment\n', '[Other]\nExec=wrong\n']) + '[Desktop Entry]\n' + ''.join(f'{k}{gap}{v}\n' for k, v in rows)
        text += rng.choice(['', '', '[Desktop Action New]\nExec=wrong\nName=wrong\n', 'Exec\n', '\r\n'])
        tree[f'{rng.choice(places)}/{spot}.desktop'] = text
        known.append(app)
    if rng.random() < 0.1:
        tree['data/applications/broken.desktop'] = b'[Desktop Entry]\nExec=view \xff\n'
        known.append('broken')
    desktop = rng.choice(['', '', 'GNOME', 'ubuntu:GNOME', 'KDE:', '\u00c9lan:X'])
    names = ['mimeapps.list'] + [f'{one.lower()}-mimeapps.list' for one in desktop.split(':') if one]

    def id_list():
        ids = [rng.choice(known + known + ['gone', 'missing-one', 'a/b']) + rng.choice(['.desktop', '.desktop', '.desktop', '']) for _ in range(rng.randint(1, 3))]
        return rng.choice([';', ';', ' ; ', ';;']).join(ids) + rng.choice(['', ';'])

    types = rng.sample(TYPES, 12)
    for place in ['config', 'etc1', 'etc2'] + places:
        for name in names:
            if rng.random() < 0.5:
                text = ''
                for group in rng.sample(['Default Applications', 'Added Associations', 'Removed Associations', 'Other', 'MIME Cache'], rng.randint(1, 4)):
                    text += f'[{group}]\n' + ''.join(f'{t}{rng.choice(["=", " = "])}{id_list()}\n' for t in rng.sample(types, rng.randint(2, 8)))
                tree[f'{place}/{name}'] = text
    for place in places:
        if rng.random() < 0.3:
            tree[f'{place}/defaults.list'] = '[Default Applications]\n' + ''.join(f'{t}={id_list()}\n' for t in rng.sample(types, 3))
        if rng.random() < 0.5:
            tree[f'{place}/mimeinfo.cache'] = '[MIME Cache]\n' + ''.join(f'{t}={id_list()}\n' for t in rng.sample(TYPES, rng.randint(2, 10)))
    for place in ['data', 'share1', 'share2']:
        if rng.random() < 0.6:
            tree[f'{place}/mime/globs2'] = '\n'.join(rng.sample(GLOBS, rng.randint(4, len(GLOBS)))) + '\n'
        if rng.random() < 0.4:
            tree[f'{place}/mime/subclasses'] = ''.join(f'{a} {b}\n' for a, b in [rng.sample(TYPES, 2) for _ in range(4)])
        if rng.random() < 0.3:
            tree[f'{place}/mime/aliases'] = ''.join(f'{a} {b}\n' for a, b in [rng.sample(TYPES, 2) for _ in range(3)])
    env = handler_env(root, rng)
    env['XDG_CURRENT_DESKTOP'] = desktop
    if rng.random() < 0.15:
        # The usual places below the home directory.
        for name, usual in [('XDG_CONFIG_HOME', 'home/.config'), ('XDG_DATA_HOME', 'home/.local/share')]:
            old = env.pop(name).removeprefix(f'{root}/')
            tree = {(usual + key[len(old):] if key.startswith(f'{old}/') else key): value for key, value in tree.items()}
    if rng.random() < 0.05:
        env['SNAP'] = '/snap/x'
    if rng.random() < 0.4:
        env['BROWSER'] = rng.choice(['browse', 'gone:browse %s', 'gone'])
    if rng.random() < 0.3:
        tree[f'bin/{rng.choice(["xdg-terminal-exec", "x-terminal-emulator"])}'] = RECORDER
    elif rng.random() < 0.6:
        env['TERMINAL'] = 'term'
    words = [rng.choice(['open', 'xdg-open'])]
    how = rng.random()
    if how < 0.15:
        words += ['-a', rng.choice(known + ['texteditor', 'EDITOR', 'Text Editor', 'okular', 'view', 'gone', 'FIREFOX.desktop', 'App   x'])]
    elif how < 0.22:
        words += ['-b', rng.choice(known + ['gone'])]
    elif how < 0.3:
        words.append(rng.choice(['-t', '-e', '-R', '-R']))
    if rng.random() < 0.6:
        words.append('-W')
    if rng.random() < 0.2:
        words += ['--env', rng.choice(['T_NEW=a b=c', 'T_MORE', 'T_MORE=caf\u00e9', 'PATH=/usr/bin:/bin'])]
    for option in ['-i', '-o', '-E']:
        if rng.random() < 0.12:
            words += [option, 'noext' if option == '-i' else 'made.log']
    things = [name for name in FILES if not name.startswith('-')] + ['.', 'dir', f'file://{root}/work/a%20b.txt'] + ([] if words[-1] == '-R' or '-R' in words else URLS)
    words += rng.sample(things, rng.choice([1, 1, 1, 2, 3]))
    if rng.random() < 0.15:
        words += ['--args', '-x', 'a b']
    return Case(number, words, env, tree)


def write_tree(root, tree):
    shutil.rmtree(root, ignore_errors=True)
    for name, content in tree.items():
        file = Path(root, name)
        file.parent.mkdir(parents=True, exist_ok=True)
        if content is None:
            file.write_text('#!/bin/sh\n')
            file.chmod(0o644)
            continue
        file.write_bytes(content if isinstance(content, bytes) else content.encode('latin1' if any(0x7f < ord(c) < 0xa0 for c in content) else 'utf8'))
        if name.startswith('bin/'):
            file.chmod(0o755)


def script_for(case, root):
    lines = ['(']
    lines += [f'unset {name}' for name in ['DISPLAY', 'WAYLAND_DISPLAY', 'BROWSER', 'TERMINAL', 'SNAP', 'XDG_CURRENT_DESKTOP', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME']]
    lines += [f'export {name}={shlex.quote(value)}' for name, value in case.env.items()]
    lines.append(f'cd {root}/work')
    lines.append(f'{" ".join([case.words[0]] + [shlex.quote(w) for w in case.words[1:]])} < {root}/input > {root}/out 2> {root}/err')
    lines.append(f'echo $? > {root}/status')
    lines.append(')')
    return '\n'.join(lines) + '\n'


def logs(root):
    return sorted(without_random(p.read_text(errors='surrogateescape')) for p in Path(root, 'log').glob('*.txt'))


def in_order(text):
    """Programs that run at the same time write in any order."""
    return '\n'.join(sorted(without_random(text).splitlines()))


def without_random(text):
    return re.sub(r'\bopen_\w{6}\b', 'open_XXXXXX', text)


def told(root):
    texts = {name: Path(root, name).read_text(errors='surrogateescape') if Path(root, name).exists() else None for name in ['status', 'out', 'err']}
    left = sorted(p.relative_to(root).as_posix() + (':' + in_order(p.read_text(errors='surrogateescape')) if p.name.endswith('.log') else '')
                  for place in ['work', 'home'] for p in Path(root, place).rglob('*'))
    return {**texts, 'left': left}


def run_side(command, cases, roots, wanted=None):
    """Runs all cases in one shell and answers for each what it told and what its programs wrote."""
    for case, root in zip(cases, roots):
        write_tree(root, case.tree)
        Path(root, 'input').write_text(case.stdin)
    subprocess.run(command(''.join(script_for(case, root) for case, root in zip(cases, roots))), check=True, stdin=subprocess.DEVNULL, timeout=900)
    # Programs that nobody waits for: until all wrote that did on the other side, or until nothing more has come for a while.
    until = time.time() + 30
    seen, since = None, time.time()
    while time.time() < until:
        now = [logs(root) for root in roots]
        running = any(p for root in roots for p in Path(root, 'log').glob('*.new'))
        if now != seen or running:
            seen, since = now, time.time()
        if not running and time.time() - since > (0.5 if wanted is not None and [len(x) for x in now] == [len(x) for x in wanted] else 4):
            break
        time.sleep(0.1)
    # The programs' output is written last.
    return [(told(root), logs(root)) for root in roots]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('dispatch')
    parser.add_argument('omp')
    parser.add_argument('scratch')
    parser.add_argument('--seed', type=int, default=1)
    parser.add_argument('--lines', type=int, default=200)
    parser.add_argument('--desktops', type=int, default=200)
    parser.add_argument('--only', type=int)
    parser.add_argument('--batch', type=int, default=50)
    args = parser.parse_args()
    fence = os.environ.get('OMB_OFFLINE')
    if not fence:
        sys.exit('compare.py: OMB_OFFLINE names no scripts/offline')
    scratch = Path(args.scratch).resolve()
    home = scratch / 'shell-home'
    fenced = [fence, f'HOME={home}', *[f'XDG_{n}_HOME={home}/{n}' for n in ['CONFIG', 'DATA', 'STATE', 'CACHE']], f'TMPDIR={home}/tmp', 'PATH=/usr/bin:/bin']
    (home / 'tmp').mkdir(parents=True, exist_ok=True)
    dispatch = shlex.quote(str(Path(args.dispatch).resolve()))
    functions = f'open() {{ {dispatch} open "$@"; }}\nxdg-open() {{ {dispatch} xdg-open "$@"; }}\n'

    def theirs(script):
        return [*fenced, args.omp, '__omp_worker_shell_process', '--', script]

    def ours(script):
        return [*fenced, 'OMB_UTILITY_REPLAY=1', 'bash', '-c', functions + script]

    cases = []
    for number in range(args.lines + args.desktops):
        rng = random.Random(args.seed * 1_000_003 + number)
        cases.append((line_case if number < args.lines else desktop_case)(rng, str(scratch / f'c{number}'), number))
    if args.only is not None:
        cases = [cases[args.only]]
    differing = 0
    counts = {}
    for at in range(0, len(cases), args.batch):
        batch = cases[at:at + args.batch]
        roots = [str(scratch / f'c{case.number}') for case in batch]
        want = run_side(theirs, batch, roots)
        got = run_side(ours, batch, roots, [w[1] for w in want])
        for case, root, w, g in zip(batch, roots, want, got):
            kind = 'line' if case.number < args.lines else 'desktop'
            started = 'started' if w[1] else f'status {(w[0]["status"] or "?").strip()}'
            counts[(kind, started)] = counts.get((kind, started), 0) + 1
            if w != g:
                differing += 1
                print(f'--- case {case.number}: {shlex.join(case.words)}')
                for side, name, other in [(w, 'omp', g), (g, 'omb', w)]:
                    print(f'{name}: status {side[0]["status"]!r}\n  out {side[0]["out"]!r}\n  err {side[0]["err"]!r}')
                    for log in side[1]:
                        if log not in other[1]:
                            print('  ran ' + '\n      '.join(row for row in log.splitlines() if not row.startswith('XDG_')))
                if w[0]['left'] != g[0]['left']:
                    print('  left behind:', sorted(set(w[0]['left']) ^ set(g[0]['left'])))
            if args.only is None:
                shutil.rmtree(root, ignore_errors=True)
    for (kind, started), n in sorted(counts.items()):
        print(f'{kind:8} {started:10} {n}')
    print(f'{len(cases)} cases, {differing} differ')
    return 1 if differing else 0


if __name__ == '__main__':
    sys.exit(main())
