"""Writes `cells.json`, the cells that `cells.ts` runs in omp and `cells_tests.blood` in omb: one list for each session."""

import json
import sys

PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def cell(code, **more):
    return {"language": "py", "code": code, **more}


values = [
    "x = 41", "x + 1", "'text'", "None", "[1, 2, 3]", "{'b': 1, 'a': [1, 2]}", "{'n%d' % i: {'v': i, 'w': 'y' * 40} for i in range(6)}", "print({'a': 1})\nprint([{'a': 1, 'b': 2}, {'a': 3, 'b': 4}])",
    "for i in range(3):\n    print({'i': i, 'text': 'z' * 30 * i})", "(1, 'two', 3.5, None, True)", "set()", "b'bytes'", "'''a\nb'''", "1; 2", "x = 5; x", "def f():\n    return 1", "f()", "3 if x else 4;",
    "import collections\ncollections.OrderedDict(a=1)", "import datetime\ndatetime.date(2025, 1, 2)", "'é ß 漢字 🎉'", "class C:\n    def __repr__(self):\n        return 'C!'\nC()", "print('a', end='')\nprint('b')", "print()", "print('  spaces  ')",
    "print('\\x1b[31mred\\x1b[0m \\x07 tab\\tend\\r\\nnext')", "print('one\\rtwo')", "import sys\nsys.stdout.write('no newline')", "import sys\nprint('err', file=sys.stderr)", "'a' 'b'", "_ = 7\n_", "",
    "   ", "# only a comment", "log('one')\nprint('two')\nlog('three')", "log('alone')", "log('a\\nb')\nlog({'k': 1})\nlog(12)", "log()\nlog('')", "phase('Build')\nprint('x')", "for i in range(300):\n    log(f'line {i}')",
    "for i in range(3000):\n    log(f'a longer line that says it is number {i}')\nprint('end')", "log('x' * 100000)",
]
errors = [
    "print('before')\n1 / 0", "raise ValueError('bad')", "undefined_name", "def broken(:\n    pass", "if True:\nprint('x')", "import nothing_like_this", "raise KeyError('k')", "log('told')\nraise RuntimeError('after')",
    "def g():\n    raise OSError('deep')\ndef h():\n    g()\nh()", "try:\n    1 / 0\nexcept ZeroDivisionError as e:\n    raise ValueError('second') from e", "assert 1 == 2, 'unequal'", "raise SystemExit(3)", "import sys\nsys.exit()", "raise KeyboardInterrupt",
    "input('? ')", "print(1)\nraise Exception", "print('still here')",
]
shown = [
    f"import base64\nclass P:\n    def _repr_png_(self):\n        return base64.b64decode('{PNG}')\n    def __repr__(self):\n        return 'P!'\nP()", "print(P())", "P()\nP()", "class H:\n    def _repr_html_(self):\n        return '<b>bold</b>'\n    def __repr__(self):\n        return 'plain'\nH()",
    "class M:\n    def _repr_markdown_(self):\n        return '**bold**'\nM()", "class J:\n    def _repr_json_(self):\n        return {'a': 1}\n    def __repr__(self):\n        return 'J!'\nJ()", "log('with a picture')\nP()", "print('text')\nP()",
]
ways = [
    "import asyncio\nawait asyncio.sleep(0, 'done')", "async def a():\n    print('ran')\n    return 3\nasyncio.run(a())", "import threading\nt = threading.Thread(target=lambda: print('from a thread'))\nt.start(); t.join()", "!echo hi", "!echo a; exit 3",
    "out = !printf 'a\\nb'\nprint(out)", "%time x = 3", "import os\nos.path.basename(os.getcwd())", "env('EVAL_PROBE', 'v')\nprint(env('EVAL_PROBE'), env('NOT_THERE'))", "import os\nprint(os.environ['EVAL_PROBE'])", "%env EVAL_PROBE", "%nonsense", "%load script.py", "print(loaded)", "%load \"with space.py\"",
    "%load gone.py", "%load", "%load a b", "%load script.py\nprint(1)", "%load 'unclosed", "%load https://example.com/x.py", "print(read('notes.txt'))", "print(read('notes.txt', offset=2, limit=1))", "try:\n    read('missing.txt')\nexcept FileNotFoundError as e:\n    print(e)", "import mine\nmine.value", "__name__", "?print", "print?",
]
sessions = [
    [cell(c) for c in values], [cell(c) for c in errors], [cell(c) for c in shown], [cell(c) for c in ways],
    [cell("print('x')", timeout=99999), cell("print('x')", timeout=0.5), cell("print('x')", timeout=7), cell("print('x')", timeout=-1), cell("y = 1", title="Named"), cell("print('y' in globals())", reset=True), cell("1 / 0", timeout=0.2)],
    [cell("for i in range(20000):\n    print('line', i)"), cell("print('w' * 200000)"), cell("for i in range(5):\n    print(str(i) * 5000)"), cell("print('é' * 60000)"), cell("for i in range(9000):\n    print('n', i)\n1 / 0"),
     cell("for i in range(200):\n    print({'i': i, 't': 'q' * 2000})")],
    # `stop`: after how many milliseconds the user stops the cell.
    [cell("import time"), cell("kept = 5\nprint('begun')\ntime.sleep(60)", stop=1200), cell("print(kept)"), cell("time.sleep(60)", stop=600), cell("time.sleep(60)", timeout=1), cell("log('told')\nprint('begun')\ntime.sleep(60)", timeout=1),
     cell("while True:\n    pass", timeout=1), cell("try:\n    time.sleep(60)\nexcept KeyboardInterrupt:\n    print('caught')", timeout=1), cell("import asyncio\nawait asyncio.sleep(60)", timeout=1), cell("print(kept)"),
     cell("import signal\n_ = signal.signal(signal.SIGINT, signal.SIG_IGN)\nprint('deaf')\nwhile True:\n    time.sleep(1)", timeout=1), cell("print('kept' in globals())"),
     cell("import os\nprint('last', flush=True)\nos._exit(3)"), cell("print('again')"), cell("x = 1"), cell("print('x' in globals())", reset=True), cell("print('x' in globals())")],
]
json.dump(sessions, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
