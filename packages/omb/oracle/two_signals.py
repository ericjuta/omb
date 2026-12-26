"""Two signals at once, as systemd and a terminal that closes send them, and a signal followed by Ctrl+C, while a command of the model runs.
One of them ends omb in order whatever comes behind it: the session file names it, the answer that was cut off is marked as interrupted, and
the command does not go on.

    python3 two_signals.py <empty scratch directory> <omb program> [<rounds>, 10 if not given]
"""
import glob, json, os, signal, sys

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
FIRST = {"SIGTERM": 143, "SIGHUP": 129}
SCRIPT = [replay.tool(("bash", {"command": "echo $$ > runs; exec sleep 300"})), replay.done]
failed = []


def play(work, program, first, second, pause):
    import scenarios, screens
    scenarios.SCENARIOS["two"] = dict(config="", steps=[], script=SCRIPT, files={})
    s = screens.Session("omb", program, work, "two")
    try:
        s.start([*scenarios.M, "--yolo"])
        s.wait(scenarios.READY)
        s.settle()
        s.send("Go")
        s.pump(0.4)
        s.send("\r")
        for _ in range(200):
            s.pump(0.05)
            if os.path.exists(s.dir + "/w/runs"):
                break
        os.kill(s.proc.pid, getattr(signal, first))
        if pause:
            s.pump(pause)
        if second == "ctrl+c":
            s.send("\x03")
        elif second:
            os.kill(s.proc.pid, getattr(signal, second))
        s.finish(30)
        notes, answers = [], []
        for path in glob.glob(s.dir + "/h/**/sessions/**/*.jsonl", recursive=True, include_hidden=True):
            with open(path) as f:
                for o in map(json.loads, f):
                    if o.get("customType") == "session_exit":
                        notes.append((o["data"].get("reason"), o["data"].get("kind")))
                    if o.get("type") == "message" and o["message"]["role"] == "assistant":
                        answers.append((o["message"].get("stopReason"), o["message"].get("errorMessage")))
        left = [line for line in s.out if "processes left" in line]
        return s.proc.returncode, notes, answers, left
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    replay.WORK = work
    rounds = int(sys.argv[3]) if len(sys.argv) == 4 else 10
    for first, second, pause in (("SIGTERM", None, 0), ("SIGTERM", "SIGHUP", 0), ("SIGHUP", "SIGTERM", 0), ("SIGTERM", "SIGHUP", 0.02), *[("SIGTERM", "ctrl+c", p) for p in (0, 0.001, 0.002, 0.005, 0.02)]):
        seen = [play(work, program, first, second, pause) for _ in range(rounds)]
        name = f"{first}{f' and {second}' if second else ''}{f' after {pause} s' if pause else ''}"
        for what, good in (
            # The kernel hands over two that wait at the same time in an order of its own.
            ("one of them ends it, and the session names that one, once", lambda r: any(r[0] == code and r[1] == [(name.lower(), "signal")] for name, code in FIRST.items() if name == first or not pause and name == second)),
            ("the answer that was cut off is marked as interrupted", lambda r: r[2][-1:] == [("aborted", "Previous OMP process exited before completing the turn.")]),
            ("nothing goes on", lambda r: all("none" in line for line in r[3])),
        ):
            wrong = [r for r in seen if not good(r)]
            print("ok  " if not wrong else "FAIL", f"{name}: {what}", "" if not wrong else f"{len(wrong)} of {rounds}: {wrong[0]}", flush=True)
            if wrong:
                failed.append(name)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
