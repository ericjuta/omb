"""Plays agents with a copy of the repository on the screen of a built omb, with a scripted model, and `omb worktree`. A patch that
makes a link is asked about although every edit is allowed, and the question says why. Then omb is killed while an agent works
in its copy: `omb worktree` shows what is left, and removes it only after a yes.

    python3 worktree.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, pty, select, signal, subprocess, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
CONFIG = "task:\n  isolation:\n    enabled: true\ntools:\n  approvalMode: write\n  approval:\n" + "".join(f"    {t}: allow\n" for t in ("task", "bash", "write", "edit"))
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def script():
    beside = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda step, word: {**step, "when": [word, *beside]}
    of = lambda step, word: {**step, "when": [word, "!FIRST", "!SECOND", "!" + replay.JUDGE]}
    return [
        # The steps for the later prompt stand first, since the first words stay in the conversation.
        top(replay.spawn({"name": "Bravo", "task": "BRAVO: write it.", "isolated": True}), "SECOND"), *[top(replay.said("Resting."), "SECOND") for _ in range(4)],
        top(replay.spawn({"name": "Alpha", "task": "ALPHA: link it.", "isolated": True}), "FIRST"), *[top(replay.said("Noted."), "FIRST") for _ in range(4)],
        of(replay.tool(("bash", {"command": "ln -s elsewhere tools"})), "ALPHA:"), of(replay.said("Linked."), "ALPHA:"),
        of(replay.tool(("write", {"path": "b.txt", "content": "of the agent\n"})), "BRAVO:"), of(replay.slow(replay.said("Never."), 600_000), "BRAVO:"),
        *replay.JUDGED, replay.said("Beside."),
    ]


def at_terminal(command, cwd, env, answer):
    """What the program shows on a terminal when the user types `answer` after its question, and its status."""
    master, slave = pty.openpty()
    p = subprocess.Popen(command, cwd=cwd, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    seen, end, asked = b"", time.time() + 30, False
    while time.time() < end:
        if select.select([master], [], [], 0.1)[0]:
            try:
                seen += os.read(master, 65536)
            except OSError:
                break
        elif p.poll() is not None:
            break
        if not asked and b"[y/N]" in seen:
            asked = True
            os.write(master, answer.encode())
    if p.poll() is None and time.time() >= end:
        p.kill()
    code = p.wait()
    os.close(master)
    return code, seen.decode(errors="replace"), asked


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    scenarios.SCENARIOS["worktree"] = dict(config=CONFIG, steps=[], script=script(), files={"w/a.txt": "one\n"}, size=(40, 120))
    s = screens.Session("omb", program, work, "worktree")
    text = lambda: s.term.text()
    w = s.dir + "/w"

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

    def of_agent(word):
        with open(s.dir + "/log.jsonl") as f:
            bodies = [json.dumps(json.loads(line)["body"]) for line in f]
        return [b for b in bodies if word in b and "FIRST" not in b and "SECOND" not in b and replay.JUDGE not in b]

    def git(*args):
        own = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1"}
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@e", *args], cwd=w, env=own, capture_output=True, text=True, check=True).stdout

    try:
        for args in (("init", "-q", "-b", "main"), ("add", "a.txt"), ("commit", "-qm", "seed")):
            git(*args)
        s.start(["--model", "anthropic/claude-sonnet-4-5"])
        s.wait(scenarios.READY)
        s.settle()
        with open(f"/proc/{s.proc.pid}/environ", "rb") as f:
            env = dict(v.split("=", 1) for v in f.read().decode().split("\0") if "=" in v)
        run = lambda *words: subprocess.run([program, "worktree", *words], cwd=w, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        copies = lambda: json.loads(run("--json").stdout)

        type_("FIRST, please")
        why = "The patch makes, changes or removes links: tools"
        check("the question about a patch with a link comes and says why", until(lambda: why in " ".join(text().split())), text())
        check("nothing is there before the answer", not os.path.lexists(w + "/tools"))
        s.settle()
        s.send("\x1b[B")
        s.pump(0.4)
        s.send("\r")
        check("the link is there after a yes", until(lambda: os.path.islink(w + "/tools"), 30) and os.readlink(w + "/tools") == "elsewhere", text())
        check("no copy is left after that", until(lambda: copies() == [], 30), run().stdout)
        s.settle()

        type_("SECOND, please")
        check("an agent works in a copy", until(lambda: len(of_agent("BRAVO:")) == 2), text())
        seen = copies()
        check("the list has it as in use", [(c["state"], c.get("agent")) for c in seen] == [("in use", "Bravo")], seen)
        r = run("clear", "--yes")
        check("a copy in use is never removed", r.returncode == 0 and "No copies to remove." in r.stdout and copies() == seen, (r.stdout, r.stderr))

        s.proc.send_signal(signal.SIGKILL)
        s.proc.wait()
        replay.left_of(s.dir + "/h")
        seen = copies()
        check("after a kill it is left, with one changed file", [(c["state"], c.get("changedFiles")) for c in seen] == [("left", 1)] and seen[0]["bytes"] > 0, seen)
        path = seen[0]["path"] if seen else s.dir
        r = run()
        check("the list for people says so", "left     " + path in r.stdout and "agent Bravo" in r.stdout and "1 changed file" in r.stdout, r.stdout)
        r = run("clear")
        check("without a terminal nothing is removed without --yes", r.returncode == 2 and "--yes" in r.stderr and os.path.isdir(path), (r.returncode, r.stderr))
        r = run("clear", "--dry-run")
        check("--dry-run removes nothing", r.returncode == 0 and "1 copy would be removed." in r.stdout and os.path.isdir(path), r.stdout)
        code, shown, asked = at_terminal([program, "worktree", "clear"], w, env, "n\n")
        check("a no removes nothing", asked and code == 0 and "Nothing was removed." in shown and os.path.isdir(path), shown)
        code, shown, asked = at_terminal([program, "worktree", "clear"], w, env, "y\n")
        check("a yes removes it", asked and code == 0 and "removed  " + path in shown and not os.path.exists(path) and copies() == [], shown)
        check("the repository of the user is as it was", git("status", "--short") == "?? tools\n" and git("worktree", "list").count("\n") == 1 and not os.path.exists(w + "/b.txt"), git("status"))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
        replay.left_of(s.dir + "/h")
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
