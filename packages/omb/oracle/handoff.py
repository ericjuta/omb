"""Makes the conversation smaller in each way that the user can ask for, on the screen of a built omb with a scripted model:
`/handoff --local`, which asks no model and changes nothing, `/handoff` with a focus, `/compact shake`, which asks no model either, and
`/compact soft`. A way that omb does not have and a focus where none can be are refused with a line. After each one the next request must
have what the screen has said.

    python3 handoff.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import glob, json, os, sys, time

import replay
from hub import check, failed

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
MODEL = ["--model", "anthropic/claude-sonnet-4-5"]
# A shake takes out only what is over its target, and this conversation is short.
CONFIG = "compaction:\n  keepRecentTokens: 100\n  asyncEnabled: false\n  spotlightTargetTokens: 2000\n"
WANTS_DOCUMENT = "Write a handoff document for another instance of yourself."
DOCUMENT = "## Goal\nPaint the DOCUMENTED door.\n\n## Next\nBuy paint."
SUMMARY = "The SUMMARIZED door is blue."
LONG = "".join(f"HEAVY line {i} of a file that nobody needs any more\n" for i in range(1500))


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>", "!" + WANTS_DOCUMENT]
    of = lambda word, *steps: [{**step, "when": [word, *quiet]} for step in steps]
    read = lambda path: replay.tool(("read", {"path": path}))
    return [
        {**replay.said(DOCUMENT), "when": [WANTS_DOCUMENT]},
        # The later prompts stand first, since earlier words stay in the conversation.
        *of("SEVENTH", replay.said("Answer seven.")), *of("SIXTH", replay.said("Answer six.")), *of("FIFTH", replay.said("Answer five.")), *of("FOURTH", read("long.txt"), replay.said("Answer four.")),
        *of("THIRD", replay.said("Answer three.")), *of("SECOND", replay.said("Answer two.")), *of("FIRST", read("a.txt"), replay.said("Answer one.")),
        *replay.JUDGED, *replay.JUDGED, *[{**replay.said(SUMMARY), "when": ["<conversation>"]} for _ in range(4)], *[replay.said("Beside.") for _ in range(4)],
    ]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    import scenarios, screens
    scenarios.SCENARIOS["handoff"] = dict(config=CONFIG, steps=[], script=script(), files={"w/a.txt": "EARLY words\n" * 40, "w/long.txt": LONG}, size=(40, 120))
    s = screens.Session("omb", program, work, "handoff")
    # Rows may break anywhere.
    text = lambda: " ".join(line.strip(" │") for line in s.term.text().split("\n"))

    def until(what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def type_(what):
        s.settle()
        s.send(what)
        s.pump(0.5)
        s.send("\r")

    def bodies():
        """All requests but those that judge or guess beside the conversation."""
        with open(s.dir + "/log.jsonl") as f:
            all_ = [json.dumps(json.loads(line)["body"]) for line in f]
        return [b for b in all_ if replay.JUDGE not in b and "composer-prediction" not in b]

    def say(word, answer):
        type_(word + ", please")
        check(f"{word} is answered", until(lambda: answer in text()), text())
        return next((b for b in reversed(bodies()) if word in b), "")

    def order(what, line, asks):
        """Enters a command and waits for its line on the screen. `asks`: whether the model may be asked for it."""
        s.settle()
        before = len(bodies())
        type_(what)
        check(f"{what}: the screen says so", until(lambda: line in text(), 30), text())
        s.settle(1.5)
        new = bodies()[before:]
        check(f"{what}: {'the model is asked' if asks else 'no model is asked'}", bool(new) == asks, new)
        return new

    try:
        s.start(MODEL)
        s.wait(scenarios.READY)
        say("FIRST", "Answer one.")
        say("SECOND", "Answer two.")

        order("/compact spotlight", "omb does not have Spotlight", False)
        order("/compact shake the names", "does not take focus instructions", False)
        s.send("\x03")
        s.pump(0.5)

        order("/handoff --local", "Local handoff:", False)
        briefs = [p for p in glob.glob(s.dir + "/h/**/*", recursive=True, include_hidden=True) if os.path.isfile(p) and not p.endswith(".jsonl") and b'"pathsNamedByCalls"' in open(p, "rb").read()]
        brief = json.load(open(briefs[0])) if len(briefs) == 1 else {}
        check("the brief has what the user wanted and the files", any("FIRST" in r for r in brief.get("requests", [])) and any("a.txt" in p for p in brief.get("pathsNamedByCalls", {}).get("read", [])), (briefs, brief))

        asked = order("/handoff the color of the door", "handed the work over", True)
        check("the model reads the conversation, the order and the focus", len(asked) == 1 and WANTS_DOCUMENT in asked[0] and "the color of the door" in asked[0] and "EARLY words" in asked[0], asked)
        sent = say("THIRD", "Answer three.")
        check("then the document stands for the beginning", "DOCUMENTED door" in sent and "EARLY words" not in sent and WANTS_DOCUMENT not in sent, sent)

        say("FOURTH", "Answer four.")
        sent = say("FIFTH", "Answer five.")
        check("the model has the long result", "HEAVY line 150 " in sent, sent)
        order("/compact shake", "were taken out", False)
        sent = say("SIXTH", "Answer six.")
        check("then it is gone, and what was said is still there", "HEAVY line 150 " not in sent and "FOURTH, please" in sent and "DOCUMENTED door" in sent, sent)

        asked = order("/compact soft the paint", "now reads a summary", True)
        check("the summary is asked for with the focus", any("the paint" in b for b in asked), asked)
        sent = say("SEVENTH", "Answer seven.")
        check("then the summary stands for the beginning", "SUMMARIZED door" in sent and "FOURTH, please" not in sent, sent)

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
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
