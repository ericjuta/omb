#!/usr/bin/env python3
"""Compare the native utility rooms of the CLI's shell worker against installed Bash.

    scripts/offline python3 packages/omb/oracle/utility_replay.py SCRATCH OMB

The shared corpus and effect comparison live in builtins/oracle/replay.py. A sentinel on
PATH makes accidental fallback visible. Command-launching utilities are not in this slice.
The in-process engine must leave every utility on PATH: there only the sentinel may answer.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import shlex
import sys

import replay

HERE = Path(__file__).resolve().parent
CORPUS = importlib.util.spec_from_file_location('utility_corpus', HERE / '../../builtins/oracle/replay.py')
shared = importlib.util.module_from_spec(CORPUS)
CORPUS.loader.exec_module(shared)

# sort can invoke --compress-program through a raw child helper. Leave it on PATH as well.
ON_PATH = set('awk env fd find flock ifne rg sort xargs'.split())

# Fixed outputs/effects of these shared cases, covered by builtins' ported upstream tests.
# They verify the dispatch path but are NOT reported as a Bash/system parity comparison.
NO_SYSTEM_STDOUT = {
    'combine': 'beta\n', 'errno': 'ENOENT 2 No such file or directory\n', 'isutf8': '',
    'md5': 'MD5 (a) = 852e77b490fb4e8653fbc11f4c6f89c2\n', 'sd': 'new beta\n',
    'sponge': '', 'ts': '00:00 alpha\n00:00 beta\n',
}


# Installed programs of the same name from another implementation, known by a line of their output,
# and what GNU and upstream's builtin do instead. procps-ng's uptime takes no FILE operand.
OTHER_SYSTEM = {'uptime': ('For more details see uptime(1).', dict(status=1, stdout='', stderr="uptime: couldn't get boot time\n"))}


def compare(name, base, actual, kind, fell_back=False):
    missing = base['status'] == 127 and 'command not found' in base['stderr']
    expected = copy.deepcopy(base)
    other = name in OTHER_SYSTEM and OTHER_SYSTEM[name][0] in base['stdout'] + base['stderr']
    if other:
        expected.update(OTHER_SYSTEM[name][1])
    if missing and name in NO_SYSTEM_STDOUT:
        expected.update(status=0, stdout=NO_SYSTEM_STDOUT[name], stderr='')
        if name == 'sponge':
            expected['files']['a']['text'] += 'new\n'
    keys = [key for key in expected if actual[key] != expected[key]]
    if kind != 'builtin' or fell_back:
        return 'not-dispatched', keys
    if missing and name not in NO_SYSTEM_STDOUT:
        return 'unverified-no-system-command', keys
    if keys:
        return 'different', keys
    if other:
        return 'fixture-other-system-command', keys
    return ('fixture-no-system-command' if missing else 'equal'), keys



def prepare(directory):
    root = Path(directory, 'w')
    (root / 'sentinel').mkdir()
    for name, (_, data) in shared.CASES.items():
        if name in ON_PATH:
            continue
        case = root / name
        case.mkdir()
        shared.prepare(case / 'files')
        (case / 'stdin').write_bytes(data)
        sentinel = root / 'sentinel' / name
        marker = shlex.quote(str(root / 'sentinel-hit'))
        sentinel.write_text(f'#!/bin/sh\nprintf \"%s\\n\" {shlex.quote(name)} >> {marker}\necho unintended-PATH-fallback >&2\nexit 122\n')
        sentinel.chmod(0o700)


def script():
    commands = ['umask 022', 'export LC_ALL=C.UTF-8 TERM=dumb TZ=UTC', f'export PATH="$PWD/sentinel:{shared.SYSTEM_PATH}"']
    for name, (command, _) in shared.CASES.items():
        if name in ON_PATH:
            continue
        commands.append(f'''(cd {shlex.quote(name + '/files')} || exit 123
    type -t {shlex.quote(name)} > ../kind
    ({command}) < ../stdin > ../stdout 2> ../stderr
    printf '%s\\n' "$?" > ../status
)''')
    return [replay.tool(('bash', dict(command='\n'.join(commands), timeout=60))), replay.done]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    os.umask(0o022)
    root, program = Path(sys.argv[1]).resolve(), os.path.realpath(sys.argv[2])
    replay.WORK = str(root)
    root.mkdir(parents=True, exist_ok=True)
    bash = root / 'bash'
    bash.mkdir(exist_ok=True)
    (bash / 'home').mkdir(exist_ok=True)
    (bash / 'tmp').mkdir(exist_ok=True)
    report = {}
    diffs = []
    for engine in ('embedded', 'embedded-process'):
        os.environ['OMB_SHELL_ENGINE'] = engine
        ran = replay.run(str(root / engine), program, script(), ['-p', *replay.M, '--tools', 'bash', '--yolo', 'Go'], {}, prepare=prepare)
        if ran['code'] != 0:
            report[engine + '/engine'] = dict(outcome='engine-error', status=ran['code'])
            diffs.append((engine, 'engine', 'engine-error', []))
        w = Path(ran['dir'], 'w')
        marker = w / 'sentinel-hit'
        fallbacks = set(marker.read_text().splitlines()) if marker.exists() else set()
        for name, (command, data) in shared.CASES.items():
            if name in ON_PATH:
                continue
            case = w / name
            base = shared.replay(['/bin/bash', '-c'], command, data, bash, shared.SYSTEM_PATH, os.environ['OMB_OFFLINE'])
            try:
                actual = dict(status=int((case / 'status').read_text()),
                              stdout=(case / 'stdout').read_bytes().decode('latin1'),
                              stderr=(case / 'stderr').read_bytes().decode('latin1'),
                              files=shared.inventory(case / 'files'))
                kind = (case / 'kind').read_text().strip()
                if engine == 'embedded':
                    outcome, keys = ('on-path', []) if kind == 'file' and name in fallbacks else ('dispatched-in-process', [])
                else:
                    outcome, keys = compare(name, base, actual, kind, name in fallbacks)
                report[engine + '/' + name] = dict(outcome=outcome, kind=kind, differs=keys, bash=base, omb=actual)
            except (OSError, ValueError) as error:
                outcome, keys = 'incomplete', []
                report[engine + '/' + name] = dict(outcome=outcome, error=str(error), bash=base)
            if outcome not in ('equal', 'fixture-no-system-command', 'fixture-other-system-command', 'on-path'):
                diffs.append((engine, name, outcome, keys))
        passed = [e for key, e in report.items() if key.startswith(engine + '/')]
        print(engine, ', '.join(f'{sum(e["outcome"] == k for e in passed)} {k}' for k in ('equal', 'different', 'not-dispatched', 'fixture-no-system-command', 'fixture-other-system-command', 'on-path', 'dispatched-in-process', 'incomplete', 'unverified-no-system-command')))
    (root / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
    for e in diffs:
        print(*e)
    raise SystemExit(bool(diffs))


if __name__ == '__main__':
    main()
