"""Plays plan mode beside an agent with a built omb and a scripted model: an agent that rests is woken while the session plans and changes
nothing, and after the approval it does. Prompts of the command line go out once `plan.defaultOnStartup` has begun the planning.

    python3 plan_agents.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
failed = []
PLAN = "# Door\n\n1. Oil the hinge\n"
CLAUDE = ["--model", "anthropic/claude-sonnet-4-5", "--yolo"]


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


ids = [0]


def call(name, args):
    ids[0] += 1
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_a{ids[0]:02d}", name, args)], "tool_use")


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda step, word: {**step, "when": [word, "BEGIN", *quiet]}
    helper = lambda step, *words: {**step, "when": ["HELPER:", *words, "!BEGIN", *quiet]}
    change = lambda: call("write", {"path": "a.txt", "content": "changed\n"})
    return [
        # The steps for later words stand first, since the first words stay in the conversation.
        top(call("write", {"path": "agent://Helper", "content": "AGAIN: change a.txt."}), "Plan approved"), *[top(replay.said("Handed over."), "Plan approved") for _ in range(4)],
        top(call("write", {"path": "agent://Helper", "content": "WOKEN: change a.txt."}), "SECOND"), top(call("write", {"path": "local://door-plan.md", "content": PLAN}), "SECOND"),
        top(call("propose", {"title": "door"}), "SECOND"),
        top(replay.spawn({"name": "Helper", "task": "HELPER: say what you see."}), "BEGIN"), *[top(replay.said("Resting."), "BEGIN") for _ in range(3)],
        helper(change(), "AGAIN"), helper(replay.said("Changed it."), "AGAIN"), helper(change(), "WOKEN", "!AGAIN"), helper(replay.said("I may not."), "WOKEN", "!AGAIN"),
        helper(replay.said("HELPER saw a door."), "!WOKEN"), *replay.JUDGED, *replay.JUDGED,
    ]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    scenarios.SCENARIOS["plan-agents"] = dict(config="", steps=[], script=script(), files={"w/a.txt": "one\n"}, size=(44, 120))
    scenarios.SCENARIOS["plan-start"] = dict(config="plan:\n  defaultOnStartup: true\n", steps=[], script=[call("propose", {"title": "none"}), replay.said("No plan yet."), replay.said("No plan yet."), *replay.JUDGED], files={}, size=(44, 120))

    def play(name, args, story):
        s = screens.Session("omb", program, work, name)
        text = lambda: s.term.text()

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
            if not os.path.exists(s.dir + "/log.jsonl"):
                return []
            with open(s.dir + "/log.jsonl") as f:
                return [b for b in (json.loads(line)["body"] for line in f) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]

        try:
            s.start([*CLAUDE, *args])
            s.wait(scenarios.READY)
            story(s, text, until, type_, bodies)
            type_("/exit")
            s.finish(30)
            check("omb ends with status 0 and leaves nothing behind", s.proc.returncode == 0 and "processes left: none" in "\n".join(s.out), "\n".join(s.out[:12]))
        finally:
            s.server.terminate()
            s.server.wait()
            if getattr(s, "proc", None) and s.proc.poll() is None:
                s.proc.kill()
                s.proc.wait()

    def beside_an_agent(s, text, until, type_, bodies):
        here = lambda: open(s.dir + "/w/a.txt").read()
        of_helper = lambda word: [b for b in bodies() if word in json.dumps(b["messages"]) and "BEGIN" not in json.dumps(b["messages"])]
        tools = lambda b: [t["name"] for t in b.get("tools", [])]
        s.settle()
        type_("BEGIN, please")
        check("an agent does its work and rests", until(lambda: "Resting." in text() and of_helper("HELPER:")), text())
        check("it could write", "write" in tools(of_helper("HELPER:")[0]), tools(of_helper("HELPER:")[0]))
        until(lambda: False, 3)
        type_("/plan SECOND: and the door")
        check("the plan opens", until(lambda: "Approve and execute" in text() and "Oil the hinge" in text()), text())
        check("the agent was woken with the tools that read", until(lambda: len(of_helper("WOKEN")) >= 2) and "write" not in tools(of_helper("WOKEN")[0]) and "read" in tools(of_helper("WOKEN")[0]), [tools(b) for b in of_helper("WOKEN")])
        until(lambda: False, 3)
        check("and it has changed nothing", here() == "one\n", here())
        count = len(bodies())
        until(lambda: False, 5)
        check("nothing goes on below the review", len(bodies()) == count and "Approve and execute" in text(), text())
        s.settle()
        for name in ["down", "down", "enter"]:
            s.send(screens.KEYS[name])
            s.pump(0.4)
        check("after the approval the same agent writes", until(lambda: here() == "changed\n"), text())
        s.settle()

    def at_the_start(s, text, until, type_, bodies):
        check("the first prompt goes out with the rules of planning", until(lambda: bodies() and "Plan mode active." in json.dumps(bodies()[0]["messages"]) and "FIRST" in json.dumps(bodies()[0]["messages"])), text())
        until(lambda: "No plan yet." in text(), 20)
        s.settle()

    play("plan-agents", [], beside_an_agent)
    play("plan-start", ["FIRST: look around"], at_the_start)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
