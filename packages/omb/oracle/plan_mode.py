"""Plays plan mode with a built omb and a scripted model: the agent may write its plan and nothing else, a proposed plan opens for the user,
notes send it back, an approval lets the agent work, planning goes on after a restart, and "Approve and execute" begins a new session.
An Enter that is pressed at the moment the plan comes up, or a little later, approves nothing.

    python3 plan_mode.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import glob, json, os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
failed = []
PLAN = "# Door\n\n## Steps\n\n1. Oil the hinge\n\n## Checks\n\nIt is quiet.\n"
RULES = "Plan mode active."
CLAUDE = ["--model", "anthropic/claude-sonnet-4-5", "--yolo"]


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-5000:].replace("\n", "\n    "), flush=True)


calls = [0]


def call(name, args):
    calls[0] += 1
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_p{calls[0]:02d}", name, args)], "tool_use")


def script():
    # Used in turn. Requests of omb's own, such as those of a judge, have steps of their own.
    return [
        # BEGIN
        call("write", {"path": "a.txt", "content": "changed\n"}), call("write", {"path": "local://door-plan.md", "content": PLAN}), call("propose", {"title": "door"}),
        # The user's notes
        call("propose", {"title": "door"}),
        # Approved: keep the context
        call("write", {"path": "b.txt", "content": "built\n"}), replay.said("Built it."),
        # SECOND: words alone, and then what omb asks for
        replay.said("Let me think."), call("write", {"path": "local://window-plan.md", "content": PLAN.replace("Door", "Window")}), call("propose", {"title": "window"}),
        # In the new session
        call("write", {"path": "c.txt", "content": "fresh\n"}), replay.said("Fresh and done."), replay.said("Noted."),
        *[{**step, "when": [replay.JUDGE]} for step in [replay.said("low")] * 8],
    ]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    scenarios.SCENARIOS["plan"] = dict(config="plan:\n  autosave: true\n  autosaveDir: kept\n", steps=[], script=script(), files={"w/a.txt": "one\n"}, size=(44, 120))
    s = screens.Session("omb", program, work, "plan")
    text = lambda: s.term.text()

    def until(what, seconds=40):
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

    def key(name):
        s.send(screens.KEYS[name])
        s.pump(0.4)

    def enter_early(after):
        """Opens the review and presses Enter `after` seconds later. False: this host was never fast enough for that to say anything."""
        for _ in range(5):
            type_("/plan-review")
            unseen = time.monotonic()
            end = unseen + 15
            while time.monotonic() < end:
                began = time.monotonic()
                s.pump(0.01)
                if "Approve and execute" in text():
                    break
                unseen = began
            s.pump(after)
            # For the first 500 ms omb takes no approval. 200 ms of them are left for the key to arrive.
            if time.monotonic() - unseen < 0.3:
                s.send("\r")
                s.pump(1)
                return True
            key("esc")
            s.settle()
        return False

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.loads(line)["body"] for line in f) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]

    says = lambda b: json.dumps(b["messages"])
    tools = lambda b: [t["name"] for t in b.get("tools", [])]
    here = lambda name: open(s.dir + "/w/" + name).read() if os.path.exists(s.dir + "/w/" + name) else None
    review = lambda: "Approve and execute" in text() and "Oil the hinge" in text()

    try:
        s.start(CLAUDE)
        s.wait(scenarios.READY)
        s.settle()
        type_("/plan-review")
        check("/plan-review says that nobody plans", until(lambda: "Plan mode is not active." in text(), 15), text())
        s.settle()
        type_("/plan BEGIN: fix the door")
        check("/plan turns plan mode on and says which file", until(lambda: "Plan mode enabled. Plan file: local://PLAN.md" in text()), text())
        check("the plan opens once it is proposed", until(review), text())
        first = bodies()
        check("the first request has the rules and `propose`", len(first) == 3 and RULES in says(first[0]) and "propose" in tools(first[0]) and "write" in tools(first[0]), [tools(b) for b in first])
        check("a file of the project was not written, and the model reads why", here("a.txt") == "one\n" and "Plan mode: the working tree is read-only" in says(first[-1]), says(first[-1]))
        check("nothing was asked after `propose`", len(bodies()) == 3)

        s.settle()
        key("tab")
        s.send("a")
        s.pump(0.4)
        s.send("Also the lock")
        s.pump(0.4)
        key("enter")
        check("a note stands below its line", until(lambda: "Also the lock" in text() and "Refine plan" in text(), 10), text())
        key("esc")
        check("Escape closes the review, and the session goes on planning", until(lambda: "Approve and execute" not in text(), 10) and len(bodies()) == 3 and "Plan" in text(), text())
        type_("/plan-review")
        check("/plan-review opens it again with the note", until(lambda: review() and "Also the lock" in text(), 15), text())
        s.settle()
        key("enter")
        check("the note goes to the model", until(lambda: len(bodies()) >= 4 and "Also the lock" in says(bodies()[3]) and "Refinement feedback on the plan" in says(bodies()[3])), text())
        check("and the next proposal opens", until(lambda: review() and "Also the lock" not in text()), text())

        s.settle()
        key("down")
        key("down")
        key("enter")
        check("after the approval the agent works", until(lambda: "Built it." in text() and here("b.txt") == "built\n"), text())
        after = bodies()
        check("it reads the plan, has no `propose`, and none of the rules", len(after) == 6 and "Oil the hinge" in says(after[4]) and "propose" not in tools(after[4]) and "Plan mode active." not in says(after[4]), tools(after[4]))
        check("a copy of the plan was kept", bool(glob.glob(s.dir + "/w/kept/*.md")), os.listdir(s.dir + "/w"))

        s.settle()
        type_("/plan SECOND: and the window")
        check("words alone are not enough: the model must ask or propose", until(lambda: len(bodies()) >= 8 and "Plan mode turn ended without a required tool call" in says(bodies()[7]) and bodies()[7].get("tool_choice", {}).get("type") == "any"), text())
        check("the second plan opens", until(lambda: "Window" in text() and "Approve and execute" in text()), text())
        s.settle()
        key("esc")
        s.settle()
        type_("/exit")
        s.finish(30)
        check("omb ends with status 0", s.proc.returncode == 0, "\n".join(s.out[:12]))

        s.out = []
        s.start([*CLAUDE, "-c"])
        s.wait(scenarios.READY)
        check("a session that planned goes on planning", until(lambda: "Plan mode enabled. Plan file: local://window-plan.md" in text(), 20), text())
        s.settle()
        before = len(bodies())
        late = "not sent: the picture came too late each time"
        is_open = lambda: "Approve and execute" in text()
        sent = enter_early(0)
        # Nobody reacts within 150 ms, so such a key was meant for the prompt, which gets the keyboard back.
        check("an Enter at the moment the plan comes up approves nothing", sent and len(bodies()) == before and is_open() != ("You went on typing, so nothing was opened" in text()), text() if sent else late)
        if is_open():
            key("esc")
        s.settle()
        sent = enter_early(0.2)
        check("nor does one a little later, and the plan stays there", sent and len(bodies()) == before and is_open(), text() if sent else late)
        s.send("\x1b[200~\r\x1b[201~")
        s.pump(1)
        check("a pasted line feed approves nothing", "Approve and execute" in text() and len(bodies()) == before, text())
        key("enter")
        check("a later Enter approves it, and a new session carries the plan out", until(lambda: "Fresh and done." in text() and here("c.txt") == "fresh\n"), text())
        fresh = bodies()[before]
        check("which knows the plan and nothing of the talk", "Oil the hinge" in says(fresh) and "SECOND" not in says(fresh) and "BEGIN" not in says(fresh) and "propose" not in tools(fresh), says(fresh))
        s.settle()
        type_("/plan")
        until(lambda: "Plan mode enabled" in text(), 15)
        s.settle()
        type_("/plan")
        check("leaving asks, because there are plans", until(lambda: "Exit plan mode?" in text(), 15), text())
        s.settle()
        key("home")
        key("enter")
        check("and a yes ends it", until(lambda: "Plan mode disabled." in text(), 15), text())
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
