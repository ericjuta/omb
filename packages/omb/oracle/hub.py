"""Plays `/hub` with a built omb and a scripted model: two agents work, the user reads one, writes to it, stops the other and
lets it come back, which the model cannot. Then the same with an agent that has one below it. What an agent wrote must not reach the terminal as a control sequence. The status line names the branch,
and `/jobs` and `/tools` answer.

    python3 hub.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, subprocess, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
EVIL = "\x1b]0;EVIL\x07"
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def script():
    top = lambda step: {**step, "when": ["BEGIN", "!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]}
    of = lambda step, *words: {**step, "when": [*words, "!BEGIN", "!" + replay.JUDGE]}
    agents = [{"name": "Alpha", "task": "ALPHA: say what you see."}, {"name": "Bravo", "task": "BRAVO: say what you see."}]
    second = lambda step, word: {**step, "when": [word, "!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]}
    return [
        # Later: an agent with one below it. The steps for the later prompts stand first, since the first words stay in the conversation.
        second(replay.tool(("write", {"path": "agent://Charlie.Delta", "content": "Go on."})), "THIRD"), second(replay.said("It is refused."), "THIRD"),
        second(replay.spawn({"name": "Charlie", "task": "CHARLIE: let somebody look."}), "SECOND"), second(replay.said("Two more."), "SECOND"),
        of(replay.spawn({"name": "Delta", "task": "DELTA: say what you see."}), "CHARLIE:"), of(replay.slow(replay.said("Never."), 600_000), "CHARLIE:"),
        of(replay.slow(replay.said("Never."), 600_000), "DELTA:", "!CHARLIE:"),
        top(replay.spawn(*agents)), top(replay.said("Resting.")), top(replay.said("Noted.")),
        # It has read that Bravo was stopped, and tries to wake it.
        top(replay.tool(("write", {"path": "agent://Bravo", "content": "Go on."}))), *[top(replay.said("Noted.")) for _ in range(12)],
        of(replay.slow(replay.said(f"ALPHA saw a {EVIL}door."), 1000), "ALPHA:"), of(replay.said("ALPHA heard it."), "WRITTEN"),
        of(replay.tool(("read", {"path": "a.txt"})), "BRAVO:"), of(replay.slow(replay.said("Never."), 600_000), "BRAVO:"),
        *replay.JUDGED, *replay.JUDGED, replay.said("Beside."),
    ]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    scenarios.SCENARIOS["hub"] = dict(config="task:\n  maxRecursionDepth: 2\n", steps=[], script=script(), files={"w/a.txt": "one\n"}, size=(40, 120))
    s = screens.Session("omb", program, work, "hub")
    text = lambda: s.term.text()

    def until(what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def row(name, below=0):
        lines = text().split("\n")
        at = [i for i, line in enumerate(lines) if name in line and "·" in line]
        return lines[at[0] + below] if at else ""

    def type_(what):
        s.send(what)
        s.pump(0.5)
        s.send("\r")

    def choose(name):
        s.send(screens.KEYS["home"])
        s.pump(0.4)
        for _ in range(8):
            if "❯" in row(name):
                return
            s.send(screens.KEYS["down"])
            s.pump(0.4)

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.dumps(json.loads(line)["body"]) for line in f) if replay.JUDGE not in b]

    def requests(word):
        return [b for b in bodies() if word in b and "BEGIN" not in b]

    def main_reads(words):
        return any("BEGIN" in b and words in b for b in bodies())

    try:
        subprocess.run(["git", "init", "-q", "-b", "topic"], cwd=s.dir + "/w", check=True, env={"PATH": os.environ["PATH"], "HOME": s.dir + "/h"})
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--yolo"])
        s.wait(scenarios.READY)
        s.settle()
        check("the status line names the branch and what is new there", until(lambda: "topic ?1" in text(), 15), text())
        type_("BEGIN, please")
        check("two agents work", until(lambda: "Resting." in text() and requests("ALPHA:") and requests("BRAVO:")), text())
        s.settle()
        type_("/hub")
        check("/hub lists both", until(lambda: row("Alpha") and row("Bravo"), 15), text())
        check("one ends, the other works on", until(lambda: "idle" in row("Alpha") and "running" in row("Bravo") and "$" in row("Bravo"), 30), text())
        s.settle()

        choose("Bravo")
        s.send("x")
        check("x stops an agent, and its row says so", until(lambda: "stopped" in row("Bravo") and "Stopped by you" in row("Bravo", 1), 30), text())
        before = len(requests("BRAVO:"))
        s.pump(3)
        check("a stopped agent asks its model nothing more", len(requests("BRAVO:")) == before, requests("BRAVO:")[before:])

        check("a stop of the user makes the main agent ask its model nothing", not main_reads("The user stopped this agent."), text())

        choose("Alpha")
        s.send("\r")
        check("the transcript has what the agent said", until(lambda: "ALPHA saw a" in text() and "door." in text(), 15), text())
        s.settle()
        type_("xr WRITTEN")
        check("a line goes to the agent", until(lambda: "ALPHA heard it." in text(), 30) and any("xr WRITTEN" in b for b in requests("WRITTEN")), text())
        s.settle()
        s.send("\x1b")
        s.settle()
        check("x and r are letters there", row("Alpha") != "" and "stopped" not in row("Alpha"), text())

        s.send("\x1b")
        s.settle()
        type_("And now?")
        check("with the next prompt the model reads who stopped it, and not to start it again", until(lambda: main_reads("The user stopped this agent. Do not start it or its work again"), 15), text())
        woke = until(lambda: main_reads("The user has stopped agent Bravo; only he can make it go on"), 30)
        s.settle()
        type_("/hub")
        until(lambda: row("Bravo") != "", 15)
        s.settle()
        check("a message of the model does not wake it", woke and "stopped" in row("Bravo") and len(requests("BRAVO:")) == before, text())

        choose("Bravo")
        s.send("r")
        check("r lets a stopped agent come back", until(lambda: "Revived" in row("Bravo", 1) and "stopped" not in row("Bravo"), 30), text())
        s.settle()
        s.send("\x1b")
        s.settle()
        said = "\n".join(s.term.past()) + "\n" + text()
        check("the screen says that the user stopped the job, not that it failed", "Background job Bravo was stopped by you" in said and "Background job Bravo failed" not in said, said)
        check("Escape closes the list", "x stop" not in text(), text())
        check("nothing that an agent wrote is a control sequence", b"]0;EVIL" not in s.raw, text())

        type_("SECOND, please")
        below = lambda: len(requests("CHARLIE:")) + len([b for b in requests("DELTA:") if "CHARLIE:" not in b])
        check("an agent starts one of its own", until(lambda: "Two more." in text() and below() >= 3), text())
        s.settle()
        type_("/hub")
        check("/hub shows it below the other", until(lambda: "running" in row("Charlie") and "running" in row("Delta"), 30), text())
        s.settle()
        choose("Charlie")
        s.send("x")
        check("x stops the one below too, and says so", until(lambda: "stopped" in row("Charlie") and "stopped" in row("Delta") and "with 1 agent below it" in text(), 30), text())
        before = below()
        s.pump(3)
        check("neither asks its model any more", below() == before, before)
        s.send("\x1b")
        s.settle()
        type_("THIRD, please")
        check("a message of the model does not wake the one below", until(lambda: main_reads("The user has stopped agent Charlie.Delta; only he can make it go on"), 30) and below() == before, text())
        s.settle()
        type_("/hub")
        until(lambda: row("Charlie") != "", 15)
        s.settle()
        choose("Charlie")
        s.send("r")
        check("r on the upper one brings back only that one", until(lambda: "Revived" in row("Charlie", 1) and "stopped" not in row("Charlie"), 30) and "stopped" in row("Delta") and below() == before, text())
        s.settle()
        s.send("\x1b")
        s.settle()

        type_("/tools")
        check("/tools lists the tools", until(lambda: "read —" in text() or "read —" in "\n".join(s.term.past()), 15), text())
        s.settle()
        type_("/jobs")
        check("/jobs answers", until(lambda: "Background Jobs" in text() or "No background jobs running" in text(), 15), text())
        s.settle()
        type_("/exit")
        s.finish(30)
        check("omb ends with status 0 and leaves nothing behind", s.proc.returncode == 0 and "processes left: none" in "\n".join(s.out), "\n".join(s.out[:12]))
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
