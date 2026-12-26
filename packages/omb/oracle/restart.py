"""Enters `/restart` in a built omb on a terminal of its own, with a scripted model. The process must go on as a new run of the
program with the same session, without the first prompt of the command line, and leave the terminal as it was.

    python3 restart.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys, time

import replay
from hub import check, failed

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    only = lambda step: {**step, "when": ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]}
    scenarios.SCENARIOS["restart"] = dict(config="", steps=[], script=[only(replay.said(f"Answer {i}.")) for i in range(1, 6)] + [*replay.JUDGED, *replay.JUDGED, replay.said("Beside.")], size=(30, 100))
    s = screens.Session("omb", program, work, "restart")
    text = lambda: s.term.text()

    def until(what, seconds=30):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def words():
        with open(f"/proc/{s.proc.pid}/cmdline", "rb") as f:
            return [w.decode() for w in f.read().split(b"\0")[:-1]]

    def started():
        with open(f"/proc/{s.proc.pid}/environ", "rb") as f:
            return b"SCREENS_RUN=" + s.dir.encode() in f.read()

    def prompts():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.dumps(json.loads(line)["body"]) for line in f) if "FIRST" in b and replay.JUDGE not in b]

    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--yolo", "FIRST prompt"])
        check("the prompt of the command line is answered", until(lambda: "Answer 1." in text()), text())
        s.settle()
        begun = s.raw.count(b"\x1b[?5522h")
        s.send("/restart\r")
        check("the process has a new command line", until(lambda: "--resume" in words()), words())
        now = words()
        check("it keeps the flags and not the prompt", "--yolo" in now and "FIRST prompt" not in now and "--model" not in now and now[-1].endswith(".jsonl"), now)
        check("it has the environment of the first run", started())
        check("a new screen shows the session", until(lambda: s.raw.count(b"\x1b[?5522h") > begun and "Answer 1." in text()), text())
        s.settle()
        check("the first prompt is not sent again", len(prompts()) == 1, prompts()[1:])
        s.send("SECOND\r")
        check("the session goes on", until(lambda: "Answer 2." in text()) and "SECOND" in prompts()[-1] and "Answer 1." in prompts()[-1], text())
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends with status 0 and leaves the terminal as it was", s.proc.returncode == 0 and "line settings as before" in "\n".join(s.out) and "modes left on: none" in "\n".join(s.out) and "processes left: none" in "\n".join(s.out), "\n".join(s.out[-60:]))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
