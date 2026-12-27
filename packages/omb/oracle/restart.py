"""Enters `/restart` in a built omb on a terminal of its own, with a scripted model. The process must go on as a new run of the
program with the same session, without the first prompt of the command line, and leave the terminal as it was.

    python3 restart.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, shutil, sys, time

import replay
from hub import check, failed

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")


TOKEN = "scene-token-of-the-terminal-1"


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    only = lambda step: {**step, "when": ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]}
    scenarios.SCENARIOS["restart"] = dict(config="", steps=[], script=[only(replay.said(f"Answer {i}.")) for i in range(1, 6)] + [*replay.JUDGED, *replay.JUDGED, replay.said("Beside.")], size=(30, 100))
    # A launcher of its own, so that an update can put another file under the same name.
    place = work + "/bin"
    os.makedirs(place)
    program, first = place + "/omb", program
    shutil.copy2(first, program)
    scenarios.SCENARIOS["restart"]["env"] = {"PATH": place + ":" + os.environ["PATH"], "OSC7577_TOKEN": TOKEN, "TERN_HIBERNATE_RESUME": "0"}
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

    def variable(name):
        """What the running program was started with. Its own copy can be shorter by now."""
        with open(f"/proc/{s.proc.pid}/environ", "rb") as f:
            return next((v.split(b"=", 1)[1].decode() for v in f.read().split(b"\0") if v.startswith(name.encode() + b"=")), None)

    def seen_by_shell():
        """The names that a program started from the screen gets."""
        path = s.dir + "/names.txt"
        if os.path.exists(path):
            os.remove(path)
        s.send("!env | cut -d= -f1 > " + path + "; echo done >> " + path + "\r")
        until(lambda: os.path.exists(path) and "done" in open(path).read())
        s.settle()
        return [n for n in open(path).read().split() if n in ("OSC7577_TOKEN", "TERN_HIBERNATE_RESUME", "OMB_RESTARTED_ELSEWHERE")]

    def runs():
        """The file that runs, by its place on the disk."""
        now = os.stat(f"/proc/{s.proc.pid}/exe")
        return now.st_dev, now.st_ino

    def prompts():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.dumps(json.loads(line)["body"]) for line in f) if "FIRST" in b and replay.JUDGE not in b]

    try:
        # Relative paths, which must not lead on from the directory that they led to.
        os.makedirs(s.dir + "/w/sub")
        with open(s.dir + "/w/sub/own.yml", "w") as f:
            f.write("setupVersion: 999\n")
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--yolo", "--cwd", "sub", "--config", "own.yml", "FIRST prompt"])
        check("the prompt of the command line is answered", until(lambda: "Answer 1." in text()), text())
        s.settle()
        check("no program that omb starts gets the token", seen_by_shell() == [], seen_by_shell())
        begun = s.raw.count(b"\x1b[?5522h")
        s.send("/restart\r")
        check("the process has a new command line", until(lambda: "--resume" in words()), words())
        now = words()
        check("it keeps the flags and not the prompt", "--yolo" in now and "FIRST prompt" not in now and "--model" not in now and now[-1].endswith(".jsonl"), now)
        check("it has the whole path of --cwd", now[now.index("--cwd") + 1] == s.dir + "/w/sub" and "own.yml" in now, now)
        check("it has the environment of the first run", started())
        check("it has the token of the terminal, and not the mark of a hibernated pane", variable("OSC7577_TOKEN") == TOKEN and variable("TERN_HIBERNATE_RESUME") is None, [variable("TERN_HIBERNATE_RESUME")])
        check("a new screen shows the session", until(lambda: s.raw.count(b"\x1b[?5522h") > begun and "Answer 1." in text()), text())
        s.settle()
        check("nor one that the next run starts", seen_by_shell() == [], seen_by_shell())
        check("the token is not on the screen", TOKEN.encode() not in s.raw)
        check("the first prompt is not sent again", len(prompts()) == 1, prompts()[1:])
        s.send("SECOND\r")
        check("the session goes on", until(lambda: "Answer 2." in text()) and "SECOND" in prompts()[-1] and "Answer 1." in prompts()[-1], text())
        s.settle()

        shutil.copy2(first, program + ".new")
        os.replace(program + ".new", program)
        new = os.stat(program)
        check("the update is another file", runs() != (new.st_dev, new.st_ino))
        begun = s.raw.count(b"\x1b[?5522h")
        s.send("/restart\r")
        check("a restart takes the updated program", until(lambda: runs() == (new.st_dev, new.st_ino) and s.raw.count(b"\x1b[?5522h") > begun and "Answer 2." in text()), text())
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends with status 0 and leaves the terminal as it was", s.proc.returncode == 0 and "line settings as before" in "\n".join(s.out) and "modes left on: none" in "\n".join(s.out) and "processes left: none" in "\n".join(s.out), "\n".join(s.out[-60:]))

        # A program that cannot run: the key of the command line must not be on the terminal.
        s.start(["-c", "--cwd", "sub", "--model", "anthropic/claude-sonnet-4-5", "--api-key", "sk-HIDDEN-KEY"])
        until(lambda: "Answer 2." in text())
        s.settle()
        os.remove(program)
        with open(program, "w") as f:
            f.write("#!/nowhere/at/all\n")
        os.chmod(program, 0o755)
        s.send("/restart\r")
        s.finish(30)
        said = "\n".join(s.term.past() + s.term.lines())
        check("a restart that fails says how to go on", s.proc.returncode == 1 and "could not start again" in said and "omb --resume" in said, said[-3000:])
        check("and does not show the key", b"HIDDEN-KEY" not in s.raw, said[-3000:])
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
