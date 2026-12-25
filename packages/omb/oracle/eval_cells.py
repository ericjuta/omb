"""Uses `eval` from start to end with a scripted model: a session that prints runs cells of every kind, one without
`--yolo` is refused, and in the interactive mode a cell is allowed on the screen, stopped with Escape, and its state is
still there for the next one.

    python3 eval_cells.py <empty scratch directory> <omb program>
    python3 eval_cells.py <empty scratch directory> --omp <directory of the installed omp>

With `--omp` it plays the same against omp, which shows that the checks are right. It needs `python3` on PATH.
"""
import json, os, sys

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
# The runner looks for open figures in `matplotlib.pyplot`. This has what it asks for, so that no library is needed.
PYPLOT = f"""import base64
class Figure:
    def savefig(self, to, **_): to.write(base64.b64decode("{PNG}"))
_open = {{}}
def plot(*_): _open[1] = Figure()
def get_fignums(): return list(_open)
def figure(n): return _open[n]
def close(f): _open.clear()
"""
FILES = {"w/notes.txt": "a note\n", "w/more.py": "loaded = 7\n", "w/matplotlib/__init__.py": "", "w/matplotlib/pyplot.py": PYPLOT}
IMAGE = "<image>"
# The arguments of a cell, and texts that its result has. One that begins with `!` must not be in it.
CELLS = [
    ({"code": "x = 41\nprint('set')"}, ["set"]),
    ({"code": "x + 1"}, ["42"]),
    ({"code": "raise ValueError('bad')"}, ["ValueError: bad"]),
    ({"code": "print(read('notes.txt'))"}, ["a note"]),
    ({"code": "write('made.txt', 'made')\nprint(open('made.txt').read())"}, ["made"]),
    ({"code": "print(sh('echo from sh'))"}, ["from sh"]),
    ({"code": "print(await tool.read({'path': 'notes.txt'}))"}, ["a note"]),
    ({"code": "%load more.py"}, ["!Error"]),
    ({"code": "print(loaded + x)"}, ["48"]),
    ({"code": "import matplotlib.pyplot as plt\nplt.plot([1, 2])"}, [IMAGE]),
    ({"code": "import time\ntime.sleep(60)", "timeout": 1}, ["timed out"]),
    ({"code": "print(x)"}, ["41"]),
    ({"code": "import subprocess\n_ = subprocess.Popen(['sleep', '3000'], start_new_session=True)\nprint('x' in globals())", "reset": True}, ["False"]),
]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", repr(seen)[:1500], flush=True)


def cell(args):
    return replay.tool(("eval", {"language": "py", **args}))


def results(requests):
    """The text of every tool result of the conversation, with a word for a picture."""
    long = max(requests, key=lambda r: len(r["body"].get("messages", [])), default={"body": {"messages": []}})
    out = []
    for m in long["body"]["messages"]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                parts = b["content"] if isinstance(b["content"], list) else [{"type": "text", "text": b["content"]}]
                out.append("".join(p["text"] if p["type"] == "text" else IMAGE for p in parts))
    return out


def printed(work, program):
    script = [cell(args) for args, _ in CELLS] + [replay.done]
    r = replay.run(work + "/printed", program, script, ["-p", *replay.M, "--tools", "read,write,bash,eval", "--yolo", "Go"], FILES)
    check("the session ends well", r["code"] == 0, (r["code"], r["err"]))
    got = results(r["requests"])
    check("every cell has a result", len(got) == len(CELLS), got)
    for (args, want), text in zip(CELLS, got):
        if program == "omp" and "timeout" in args:
            # There the cell goes on in the background.
            continue
        check(args["code"].split("\n")[-1], all((w[1:] not in text) if w.startswith("!") else (w in text) for w in want), text)
    if program != "omp":
        # omp does not end what has left the group of the kernel.
        check("nothing goes on after the session", r["left"] == [], r["left"])
        r = replay.run(work + "/refused", program, [cell({"code": "open('ran', 'w')"}), replay.done], ["-p", *replay.M, "--tools", "eval", "Go"], {**FILES, "h/.omp/agent/config.yml": "tools:\n  approvalMode: always-ask\n"})
        check("nobody allows a cell without a screen", "requires approval" in "".join(results(r["requests"])) and not os.path.exists(work + "/refused/w/ran"), results(r["requests"]))


def on_screen(work, program, given):
    import scenarios, screens
    first = cell({"code": "import time\nkept = 5\nopen('begun', 'w').close()\ntime.sleep(60)"})
    second = cell({"code": "print('kept is', kept)"})
    scenarios.SCENARIOS["eval"] = dict(config=scenarios.ASK, steps=[], script=[
        {**first, "when": ["Begin", "!Again", "!composer-prediction", "!<conversation>"]}, {**second, "when": ["Again", "!composer-prediction", "!<conversation>"]}, replay.done])
    s = screens.Session(program, given, work, "eval")
    begun = s.dir + "/w/begun"

    def ask(text):
        s.send(text)
        s.pump(0.4)
        s.send("\r")
        shown = s.wait("[Aa]pprove")
        s.settle()
        text = s.term.text()
        if program == "omb":
            s.send("\x1b[B")
            s.pump(0.4)
        return shown, text

    def requests():
        with open(s.dir + "/log.jsonl") as f:
            return [json.loads(line) for line in f]

    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--tools", "eval"])
        s.wait(scenarios.READY)
        s.settle()
        shown, text = ask("Begin")
        check("the question shows the cell", shown and "kept = 5" in text, text)
        check("nothing runs before the answer", not os.path.exists(begun))
        s.send("\r")
        for _ in range(100):
            s.pump(0.2)
            if os.path.exists(begun):
                break
        check("the cell runs once it is allowed", os.path.exists(begun), s.term.text())
        s.send("\x1b")
        s.settle(1.5)
        ask("Again")
        s.send("\r")
        s.wait(r"Done\.")
        got = results(requests())
        check("a cell that was stopped keeps the state", len(got) == 2 and "kept is 5" in got[1], (got, s.term.text()))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.terminate()
            s.finish(10)
        replay.left_of(s.dir + "/h")


def main():
    if not (len(sys.argv) == 3 or len(sys.argv) == 4 and sys.argv[2] == "--omp"):
        raise SystemExit(__doc__)
    replay.enclose()
    work, given = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[-1])
    program = "omp" if len(sys.argv) == 4 else "omb"
    replay.WORK, replay.OMP = work, given
    printed(work, "omp" if program == "omp" else given)
    on_screen(work, program, given)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
