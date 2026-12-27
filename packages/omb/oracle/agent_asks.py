"""Plays agents whose commands need the user's approval, on the screen of a built omb with a scripted model. Two agents ask at once:
the questions stand in one line, name the agent, and a message to the session answers none of them. One agent is stopped while its
question waits. An answer for one agent counts for no other. Escape denies one call and stops nobody. When the agent whose question is
shown is stopped, a key for its question does not answer the next one. `/new` takes a question along that is still open. With `-p` such a
call is refused. A call that is longer than the screen is read to its end, page by page, while nothing else happens, and only then allowed.

    python3 agent_asks.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
CONFIG = "tools:\n  approvalMode: write\n  approval:\n    task: allow\n    write: allow\n"
MODEL = ["--model", "anthropic/claude-sonnet-4-5"]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda word, step: {**step, "when": [word, "FIRST", *quiet]}
    of = lambda word, step: {**step, "when": [word + ":", "!FIRST", *quiet]}
    bash = lambda command: replay.tool(("bash", {"command": command}))
    agent = lambda name: {"name": name, "task": f"{name.upper()}: do it."}
    # The steps for the later prompts stand first, since the first words stay in the conversation.
    return [
        {**replay.said("A fresh start."), "when": ["SIXTH", "!FIRST", *quiet]},
        top("FIFTH", replay.slow(replay.tool(("write", {"path": "proc://Delta/kill", "content": ""})), 4000)), top("FIFTH", replay.said("Delta is stopped.")),
        top("FOURTH", replay.spawn(agent("Delta"), agent("Echo"))), top("FOURTH", replay.said("Fourth began.")),
        top("THIRD", replay.spawn(agent("Charlie"))), top("THIRD", replay.said("Third began.")),
        top("SECOND", replay.tool(("write", {"path": "proc://Bravo/kill", "content": ""}))), top("SECOND", replay.said("Bravo is stopped.")),
        top("FIRST", replay.spawn(agent("Alpha"), agent("Bravo"))), top("FIRST", replay.said("First began.")), *[top("FIRST", replay.said("Noted.")) for _ in range(20)],
        of("ALPHA", bash("touch one")), of("ALPHA", bash("touch two")), of("ALPHA", replay.said("Alpha is done.")),
        of("BRAVO", replay.slow(bash("touch three"), 1500)), of("BRAVO", replay.slow(replay.said("Never."), 600_000)),
        of("CHARLIE", bash("touch four")), of("CHARLIE", replay.said("Charlie is done.")),
        of("DELTA", bash("touch five")), of("DELTA", replay.slow(replay.said("Never."), 600_000)),
        of("ECHO", replay.slow(bash("touch six"), 1500)), of("ECHO", replay.said("Echo is done.")),
        *replay.JUDGED, *replay.JUDGED, replay.said("Beside."),
    ]


def on_screen(work, program):
    import scenarios, screens
    scenarios.SCENARIOS["agent_asks"] = dict(config=CONFIG, steps=[], script=script(), files={"w/a.txt": "one\n"}, size=(40, 120))
    s = screens.Session("omb", program, work, "agent_asks")
    text = lambda: s.term.text()
    there = lambda name: os.path.exists(f"{s.dir}/w/{name}")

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

    agent_reads = lambda who, words: any(who + ":" in b and "FIRST" not in b and words in b for b in bodies())
    main_reads = lambda words: any("FIRST" in b and words in b for b in bodies())
    asks = lambda who: f"the agent {who} (" in " ".join(text().split())

    def choose(label):
        for _ in range(6):
            if any("❯" in line and label in line for line in text().split("\n")):
                return s.send("\r")
            s.send("\x1b[B")
            s.pump(0.4)
        check(f"there is a choice {label}", False, text())

    try:
        s.start(MODEL)
        s.wait(scenarios.READY)
        s.settle()
        type_("FIRST, please")
        check("the question names the agent and shows its command", until(lambda: asks("Alpha") and "touch one" in text()), text())
        check("the question of the second agent waits behind it", until(lambda: "(1 more waiting)" in text(), 30) and asks("Alpha"), text())
        check("nothing runs before the answer", not there("one") and not there("three"))
        check("there is no answer that counts for others", "for this agent" in text() and "for this session" not in text() and "lways" not in text(), text())

        type_("SECOND, please")
        check("a message to the session goes to the session", until(lambda: main_reads("SECOND, please"), 30), text())
        check("a stopped agent takes its question along", until(lambda: "more waiting" not in text(), 30), text())
        check("and the other question is still there", asks("Alpha") and "touch one" in text() and not there("one"), text())
        s.settle()
        choose("for this agent")
        check("after the yes the agent goes on, and is not asked again", until(lambda: there("one") and there("two") and agent_reads("ALPHA", "touch two"), 30), text())
        check("the stopped one has done nothing", not there("three"))
        s.settle()

        type_("THIRD, please")
        check("what one agent may do counts for no other", until(lambda: asks("Charlie") and "touch four" in text()), text())
        s.settle()
        s.send("\x1b")
        check("Escape denies that call, and the agent goes on", until(lambda: agent_reads("CHARLIE", "Tool call denied by user: bash"), 30) and not there("four"), text())
        check("nobody else is stopped", until(lambda: main_reads("Charlie is done."), 30) and "nterrupted" not in text(), text())
        s.settle()

        type_("FOURTH, please")
        check("two agents ask again", until(lambda: asks("Delta") and "(1 more waiting)" in text()), text())
        type_("FIFTH, please")
        s.pump(1)
        s.send("\x1b[B")
        check("the yes for the first question is marked", until(lambda: any("❯" in line and "Approve" in line for line in text().split("\n")), 2) and asks("Delta"), text())
        gone = until(lambda: asks("Echo"), 30)
        # The user wanted to answer the question that has just gone.
        s.send("\r")
        s.pump(0.1)
        s.send("\x1b[B\r")
        s.pump(2)
        check("the question of the stopped agent makes way for the next", gone and "touch six" in text(), text())
        check("no key for the first question has answered the second", asks("Echo") and not there("five") and not there("six") and not agent_reads("ECHO", "tool_result"), text())

        type_("/new")
        check("/new takes the open question along", until(lambda: "the agent Echo" not in " ".join(text().split()), 30), text())
        s.settle()
        type_("SIXTH, please")
        check("the new session answers, and nobody asks in it", until(lambda: "A fresh start." in text(), 30) and not asks("Echo"), text())
        s.pump(1)
        check("the call that was open has not run", not there("six") and not agent_reads("ECHO", '"is_error": false'), text())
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
        replay.left_of(s.dir + "/h")


def long_call(work, program):
    import scenarios, screens
    lines = [f": line {i:03}" for i in range(1, 60)]
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    steps = [{**step, "when": ["FIRST", *quiet]} for step in (replay.spawn({"name": "Alpha", "task": "ALPHA: do it."}), *[replay.said("Noted.") for _ in range(4)])]
    steps += [{**step, "when": ["ALPHA:", "!FIRST", *quiet]} for step in (replay.tool(("bash", {"command": "\n".join([*lines, "touch long"])})), replay.said("Alpha is done."))]
    scenarios.SCENARIOS["long_call"] = dict(config=CONFIG, steps=[], script=[*steps, *replay.JUDGED, replay.said("Beside.")], files={"w/a.txt": "one\n"}, size=(20, 60))
    s = screens.Session("omb", program, work, "long_call")
    text = lambda: s.term.text()
    ran = lambda: os.path.exists(s.dir + "/w/long")

    def until(what, seconds):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None and not what():
            s.pump(0.1)
        return bool(what())

    try:
        s.start(MODEL)
        s.wait(scenarios.READY)
        s.settle()
        s.send("FIRST, please")
        s.pump(0.5)
        s.send("\r")
        check("a long call of an agent says that there is more to read", until(lambda: "to read" in text(), 60) and lines[-1] not in text(), text())
        s.settle(limit=3)
        s.send(screens.KEYS["down"] + "\r")
        s.pump(1)
        pages = [text()]
        for _ in range(40):
            if "to read" not in text():
                break
            before = text()
            # The yes comes with each page, so with the last one too.
            s.send(screens.KEYS["pagedown"] + "\r")
            until(lambda: text() != before, 5)
            s.settle(0.3, 2)
            pages.append(text())
        missing = [line for line in [*lines, "touch long"] if line not in "\n".join(pages)]
        check("each line of it was on the screen, and then nothing is left to read", "to read" not in text() and not missing, missing or text())
        check("nothing has run until then", not ran())
        s.pump(1)
        s.send(screens.KEYS["down"])
        check("now the yes can be marked", until(lambda: any("❯" in line and "Approve" in line for line in text().split("\n")), 5), text())
        s.send("\r")
        check("and the call runs", until(ran, 20), text())
    finally:
        s.server.terminate()
        s.server.wait()
        if s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
        replay.left_of(s.dir + "/h")


def printed(work, program):
    replay.WORK, replay.OMP = work, program
    script_ = [replay.spawn({"name": "Alpha", "task": "ALPHA: do it."}), replay.tool(("wait", {})), replay.done,
        replay.to("ALPHA:", replay.tool(("bash", {"command": "touch one"}))), replay.to("ALPHA:", replay.said("Refused."), "tool_result")] + replay.JUDGED
    r = replay.run(work + "/printed", program, script_, ["-p", *replay.M, "--tools", "read,write,bash,task,wait", "START"], {"h/.omp/agent/config.yml": CONFIG, "w/a.txt": "one\n"})
    told = [b for b in (json.dumps(q["body"]) for q in r["requests"]) if "ALPHA:" in b and "START" not in b]
    check("with -p the call is refused", any("requires approval but no interactive UI available" in b for b in told) and not os.path.exists(work + "/printed/w/one"), (told, r["err"]))


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    printed(work, program)
    on_screen(work, program)
    long_call(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
