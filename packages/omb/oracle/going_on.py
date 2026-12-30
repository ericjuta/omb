"""Plays the work that goes on by itself with a built omb and a scripted model: `/queue`, `/pause`, `/goal` and `/loop`, and above all what
stops them: Escape, a model that says it is done, a turn that does nothing new, a turn that fails, a condition, a count, what the session may
cost, its time, and the end of omb.

    python3 going_on.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
failed = []
CLAUDE = ["--model", "anthropic/claude-sonnet-4-5", "--yolo"]
GOES_ON = "Continue active goal."
calls = [0]


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-5000:].replace("\n", "\n    "), flush=True)


def call(name, args):
    calls[0] += 1
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_g{calls[0]:02d}", name, args)], "tool_use")


def write(name, text="x\n"):
    return call("write", {"path": name, "content": text})


def script():
    # Used in turn. A judge of omb's own has steps of its own.
    return [
        # /queue: two turns, one after the other
        {**replay.said("Queue one."), "delayMs": 1500}, replay.said("Queue two."),
        # /goal: the user's turn, one that goes on by itself, and one that reaches it
        write("g1.txt"), replay.said("Part one."), write("g2.txt"), replay.said("Part two."), call("goal", {"op": "complete"}), replay.said("Goal done."),
        # A goal that stands still: a turn of words alone
        replay.said("Started."), replay.said("Nothing to do."),
        # The next goal: Escape before the next turn
        write("g3.txt"), replay.said("Third."),
        # In the next session, after /goal resume; then one that fails
        write("g4.txt"), replay.said("Fourth."), replay.E400,
        # /pause while a turn is under way
        {**write("p.txt"), "delayMs": 2500}, replay.said("After the pause."),
        # /loop 2
        replay.said("Loop a."), replay.said("Loop b."), replay.said("Loop c."),
        # /loop --until
        write("made.txt"), replay.said("Made it."),
        # /loop that Escape stops
        replay.said("Loop x."), {**replay.said("Loop y."), "delayMs": 6000},
        # An agent that goes on in the background, and a prompt meanwhile
        replay.spawn(replay.A), replay.said("It waits."), replay.said("I see it."), replay.to("ALPHA", {**replay.said("Never."), "delayMs": 60000}),
        *[{**step, "when": [replay.JUDGE]} for step in [replay.said("low")] * 12],
    ]


def limited(work, program, name, args, delay=0):
    """A loop whose rounds each begin with an empty conversation: its limits count for all of them together. An answer costs $0.0006."""
    import scenarios, screens
    rounds = [{**replay.said(f"Round {i}."), "delayMs": delay} for i in range(40)]
    judged = [{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(40)]
    scenarios.SCENARIOS[name] = dict(config="loop:\n  mode: reset\n", steps=[], script=rounds + judged, files={}, size=(44, 120))
    s = screens.Session("omb", program, work, name)
    text = lambda: s.term.text()

    def asked():
        with open(s.dir + "/log.jsonl") as f:
            return len([b for b in (json.loads(line)["body"] for line in f) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)])

    try:
        s.start([*CLAUDE, *args])
        s.wait(scenarios.READY)
        s.settle()
        s.send("/loop go round")
        s.pump(0.5)
        s.send("\r")
        end = time.time() + 60
        while time.time() < end and s.proc.poll() is None and "The loop is paused" not in text():
            s.pump(0.2)
        count = asked()
        s.pump(5)
        check(f"a loop with new conversations comes to its limit: {' '.join(args)}", "The loop is paused" in text() and 2 <= count <= 7 and asked() == count, f"{count}, then {asked()}\n" + text())
        if "--max-cost" in args:
            check("the prompt that was not sent is in the field again", text().rstrip().split("\n")[-1].endswith("go round"), text())
            # What is typed now would stand behind it.
            s.send(screens.KEYS["ctrl+c"])
            s.pump(0.5)
        s.send("/exit")
        s.pump(0.5)
        s.send("\r")
        s.finish(30)
        check("omb ends with status 0", s.proc.returncode == 0, "\n".join(s.out[:12]))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    for i, kept in enumerate([[], ["--no-session"]]):
        limited(work, program, f"cost{i}", [*kept, "--max-cost", "0.0017"])
        limited(work, program, f"time{i}", [*kept, "--max-time", "16"], 2500)
    scenarios.SCENARIOS["going"] = dict(steps=[], script=script(), files={"w/note.txt": "zebra-note\n"}, size=(44, 120))
    s = screens.Session("omb", program, work, "going")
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

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.loads(line)["body"] for line in f) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]

    def agree():
        """Chooses the yes of a form, and sends it."""
        s.settle()
        key("tab")
        s.send(" ")
        s.pump(0.4)
        key("ctrl+enter")

    def rests(count, seconds=4):
        """No request comes by itself."""
        s.pump(seconds)
        return len(bodies()) == count

    says = lambda b: json.dumps(b["messages"])
    tools = lambda b: [t["name"] for t in b.get("tools", [])]
    here = lambda name: os.path.exists(s.dir + "/w/" + name)

    try:
        s.start(CLAUDE)
        s.wait(scenarios.READY)
        s.settle()
        type_("/queue first thing")
        until(lambda: len(bodies()) == 1)
        type_("/queue second thing")
        check("/queue sends the first at once, and the second when the turn is over", until(lambda: "Queue two." in text()) and len(bodies()) == 2 and "second thing" not in says(bodies()[0]) and "second thing" in says(bodies()[1]), text())

        s.settle()
        type_("/goal set Ship the door")
        check("a goal goes on by itself until the model says that it is reached", until(lambda: "Goal done." in text() and "The goal is reached" in text()), text())
        all_ = bodies()
        check("its first request has the objective and the tool `goal`", len(all_) == 8 and "Ship the door" in says(all_[2]) and "goal" in tools(all_[2]) and "Goal mode active" in says(all_[2]), [tools(b) for b in all_])
        check("the turns after it have omb's words, not the user's", GOES_ON in says(all_[4]) and GOES_ON not in says(all_[3]), says(all_[4]))
        check("both turns have worked, and nothing follows", here("g1.txt") and here("g2.txt") and rests(8), text())

        type_("/goal set Stand still")
        check("a turn that does nothing new is the last", until(lambda: "nothing new for the goal" in text()) and rests(10), text())
        type_("/goal drop")
        until(lambda: "Drop goal?" in text(), 15)
        agree()
        check("/goal drop asks, and removes it", until(lambda: "The goal is dropped." in text(), 15), text())

        s.settle()
        type_("/goal set Paint it")
        until(lambda: "Third." in text())
        s.pump(0.2)
        key("esc")
        check("Escape before the next turn pauses the goal", until(lambda: "The goal is paused." in text(), 10) and rests(12), text())
        type_("/exit")
        s.finish(30)
        check("omb ends with status 0", s.proc.returncode == 0, "\n".join(s.out[:12]))

        s.out = []
        s.start([*CLAUDE, "-c"])
        s.wait(scenarios.READY)
        check("a session with a goal says so, and sends nothing by itself", until(lambda: "This session has a goal that rests: Paint it" in text(), 20) and rests(12), text())
        type_("/goal resume")
        check("after /goal resume it goes on, and a turn that fails is the last", until(lambda: here("g4.txt") and "the last turn has failed" in text()) and rests(15), text())
        s.settle()
        type_("/goal drop")
        until(lambda: "Drop goal?" in text(), 15)
        agree()
        until(lambda: "The goal is dropped." in text(), 15)

        s.settle()
        type_("write a file")
        until(lambda: len(bodies()) == 16)
        type_("/pause")
        check("/pause says what still has to settle", until(lambda: "Paused for" in text(), 10), text())
        check("a request under way ends, and its tool does not begin", until(lambda: "ready to suspend" in text(), 20) and rests(16) and not here("p.txt"), text())
        key("enter")
        check("and the agent goes on after it", until(lambda: "After the pause." in text() and here("p.txt")) and "agents are running again" in text(), text())

        s.settle()
        type_("/loop 2 look again")
        check("/loop sends its prompt as often as it was told", until(lambda: "Loop limit reached." in text()) and "Loop c." in text() and rests(20), text())
        check("the same words each time", [json.dumps(b["messages"][-1]).count("look again") for b in bodies()[-3:]] == [1, 1, 1], says(bodies()[-1]))
        type_("/loop --until 'test -e made.txt' make it")
        check("a loop ends when its condition says so", until(lambda: "is now satisfied" in text() and here("made.txt")) and rests(22), text())
        type_("/loop go round")
        until(lambda: len(bodies()) == 24)
        s.pump(1)
        key("esc")
        check("Escape in a turn stops it, and the loop rests", until(lambda: "The loop is paused." in text(), 15) and rests(24), text())
        type_("/loop")
        check("/loop ends it", until(lambda: "Loop paused" not in text(), 10), text())
        s.settle()
        # The word by which the server knows the session at the top from its agent.
        type_("START it")
        until(lambda: "It waits." in text())
        s.pump(1.5)
        check("a session that only waits for an agent looks idle", "Working…" not in text() and "Waiting for background work" not in text(), text())
        type_("look at @note.txt please")
        check("a prompt meanwhile takes its files along", until(lambda: "I see it." in text(), 20) and "zebra-note" in says(bodies()[-1]), says(bodies()[-1]))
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
