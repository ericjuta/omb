"""Plays agents with a copy of the repository (`isolated: true`) with a built omb and a scripted model, once with cloned files and
once with `git worktree add`. The user allows the changes of the first agent, refuses those of the second, and stops the third
in `/hub` while it works. Each commits in its copy. No copy, worktree, branch or program may be left.

    python3 isolated.py <empty scratch directory on a filesystem that clones files> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, stat, subprocess, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
SEED = "one\ntwo\nthree\n"
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def git(d, *args):
    env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1"}
    return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@e", *args], cwd=d + "/w", env=env, capture_output=True, text=True, check=True).stdout


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda word, step: {**step, "when": [word, "FIRST", *quiet]}
    of = lambda word, step: {**step, "when": [word, "!FIRST", *quiet]}
    agent = lambda name: replay.spawn({"name": name, "task": f"{name.upper()}: change it.", "isolated": True})
    commit = "pwd; ls ignored.txt; git add -A && git -c user.name=A -c user.email=a@e commit -qm mine && git log --format=%s"

    def works(word, text, *then):
        writes = [("write", {"path": "f.txt", "content": text}), ("write", {"path": f"{word.lower()}.txt", "content": "new\n"}), ("bash", {"command": commit})]
        return [of(word + ":", step) for step in (*[replay.tool(w) for w in writes], *then)]

    # The steps for the later prompts stand first, since the first words stay in the conversation.
    return [
        top("THIRD", agent("Charlie")), top("THIRD", replay.said("Third began.")),
        top("SECOND", agent("Bravo")), top("SECOND", replay.said("Second began.")),
        top("FIRST", agent("Alpha")), top("FIRST", replay.said("First began.")), *[top("FIRST", replay.said("Noted.")) for _ in range(12)],
        *works("ALPHA", "one\n2\nthree\n", replay.said("Alpha is done.")),
        *works("BRAVO", "bravo\n", replay.said("Bravo is done.")),
        *works("CHARLIE", "charlie\n", replay.tool(("bash", {"command": "/bin/sleep 3000"}))),
        *replay.JUDGED, *replay.JUDGED, replay.said("Beside."),
    ]


def play(work, program, mode):
    import scenarios, screens
    name = "isolated_" + mode
    config = f"task:\n  isolation:\n    enabled: true\nisolation:\n  backend: {mode}\ntools:\n  approval:\n    edit: prompt\n"
    files = {"w/f.txt": SEED, "w/ignored.txt": "x\n", "w/.gitignore": "ignored.txt\n"}
    scenarios.SCENARIOS[name] = dict(config=config, steps=[], script=script(), files=files, size=(40, 120))
    s = screens.Session("omb", program, work, name)
    text = lambda: s.term.text()
    flat = lambda: " ".join(text().split())
    # Beside the copies lie the lock files of the repositories, which stay.
    copies = lambda: [e.name for e in os.scandir(s.dir + "/h/.omp/wt") if e.is_dir()] if os.path.isdir(s.dir + "/h/.omp/wt") else []

    def until(what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def type_(what):
        s.send(what)
        s.pump(0.5)
        s.send("\r")

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.dumps(json.loads(line)["body"]) for line in f) if replay.JUDGE not in b]

    main_reads = lambda *words: any("FIRST" in b and all(w in b for w in words) for b in bodies())
    agent_reads = lambda who, *words: any(who + ":" in b and "FIRST" not in b and all(w in b for w in words) for b in bodies())

    def file(path):
        with open(f"{s.dir}/w/{path}") as f:
            return f.read()

    def in_copies():
        """The programs that work in a copy."""
        found = []
        for pid in filter(str.isdigit, os.listdir("/proc")):
            try:
                if os.readlink(f"/proc/{pid}/cwd").startswith(s.dir + "/h/.omp/wt/"):
                    found.append(pid)
            except OSError:
                pass
        return found

    def patch_of(who):
        for folder, _, names in os.walk(s.dir + "/h"):
            if who + ".patch" in names:
                return os.path.join(folder, who + ".patch")

    def clean(when, status):
        check(f"{mode}: {when}, no copy is left and nothing runs there", until(lambda: not copies() and not in_copies(), 30), (copies(), in_copies()))
        seen = git(s.dir, "status", "--short"), git(s.dir, "log", "--all", "--format=%s"), git(s.dir, "worktree", "list").count("\n"), git(s.dir, "branch").split()
        check(f"{mode}: {when}, git sees no commit, branch or worktree of it", seen == (status, "seed\n", 1, ["*", "main"]), seen)

    def patch_is_there(who, line):
        path = patch_of(who)
        if path is None:
            return check(f"{mode}: the patch of {who} is saved", False, text())
        with open(path) as f:
            saved = f.read()
        check(f"{mode}: the patch of {who} is saved for the user alone, and the model reads where", "+" + line in saved and f"b/{who.lower()}.txt" in saved and stat.S_IMODE(os.stat(path).st_mode) == 0o600 and main_reads(who + ".patch"), (path, saved))

    try:
        for args in (("init", "-q", "-b", "main"), ("add", "f.txt", ".gitignore"), ("commit", "-qm", "seed")):
            git(s.dir, *args)
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--yolo"])
        s.wait(scenarios.READY)
        s.settle()

        type_("FIRST, please")
        asked = until(lambda: "isolated agent Alpha" in flat())
        s.settle()
        check(f"{mode}: omb asks before the changes are applied", asked and "f.txt" in flat() and "alpha.txt" in flat(), text())
        check(f"{mode}: the agent worked in a copy and committed there", agent_reads("ALPHA", "/.omp/wt/omb-", "mine\\nseed"), bodies()[-1])
        # Only a clone has what git ignores.
        check(f"{mode}: the copy is of the kind that the setting names", agent_reads("ALPHA", "cannot access") == (mode == "rcopy"), bodies()[-1])
        check(f"{mode}: nothing is changed before the answer", file("f.txt") == SEED and not os.path.exists(s.dir + "/w/alpha.txt"))
        s.send("\x1b[B")
        s.pump(0.5)
        s.send("\r")
        check(f"{mode}: after the yes the model reads that they are applied", until(lambda: main_reads("Applied patches: yes"), 30), text())
        check(f"{mode}: the files have them", file("f.txt") == "one\n2\nthree\n" and file("alpha.txt") == "new\n", file("f.txt"))
        clean("after the yes", " M f.txt\n?? alpha.txt\n")
        s.settle()

        type_("SECOND, please")
        asked = until(lambda: "isolated agent Bravo" in flat())
        s.settle()
        check(f"{mode}: omb asks for the second agent too", asked, text())
        s.send("\r")
        s.pump(1)
        check(f"{mode}: Enter alone answers nothing", "isolated agent Bravo" in flat(), text())
        s.send("\x1b")
        until(lambda: main_reads("Bravo.patch"), 30)
        check(f"{mode}: after the no the files are as before", file("f.txt") == "one\n2\nthree\n" and not os.path.exists(s.dir + "/w/bravo.txt"), file("f.txt"))
        patch_is_there("Bravo", "bravo")
        clean("after the no", " M f.txt\n?? alpha.txt\n")
        s.settle()

        type_("THIRD, please")
        check(f"{mode}: the third agent works", until(lambda: agent_reads("CHARLIE", "mine\\nseed") and len(in_copies()) > 0), text())
        s.settle()
        type_("/hub")
        rows = lambda: [line for line in text().split("\n") if "Charlie" in line and "·" in line]
        until(rows, 15)
        # A key right after a list has opened was typed before the user saw it, and closes the list again.
        s.settle()
        s.send(screens.KEYS["home"])
        for _ in range(8):
            s.pump(0.4)
            if any("❯" in line for line in rows()):
                break
            s.send(screens.KEYS["down"])
        began = time.time()
        s.send("x")
        stopped = until(lambda: patch_of("Charlie") is not None and not copies(), 40)
        check(f"{mode}: x ends the agent, and its changes are saved ({time.time() - began:.1f} s)", stopped, text())
        s.pump(3)
        check(f"{mode}: the stop alone makes the main agent ask its model nothing", not main_reads("The user stopped this agent"), text())
        s.send("\x1b")
        s.settle()
        type_("And now?")
        check(f"{mode}: with the next prompt the model reads who stopped it", until(lambda: main_reads("Charlie.patch", "The user stopped this agent"), 30), text())
        check(f"{mode}: omb does not ask to apply them", "isolated agent Charlie" not in flat(), text())
        check(f"{mode}: the files are as before", file("f.txt") == "one\n2\nthree\n" and not os.path.exists(s.dir + "/w/charlie.txt"), file("f.txt"))
        patch_is_there("Charlie", "charlie")
        clean("after x", " M f.txt\n?? alpha.txt\n")
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.terminate()
            s.finish(10)
        left = replay.left_of(s.dir + "/h")
    check(f"{mode}: no program is left", left == [], left)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    for mode in ("auto", "rcopy"):
        play(work, program, mode)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
