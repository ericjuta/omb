"""Plays what the user changes about a session while it goes on, on the screen of a built omb with a scripted model: `/shake`, `/force`, `/sampling`
and `/skillful`.

`/shake` must ask no model, take out what the next request then lacks, and say that the prompt cache breaks. A tool that `/force` names must
stand in the next request and in no later one, and its call must wait for the user's yes like any other. `/sampling` must reach the requests, also
after `-c`. A list of skills that is turned on in the middle must come once, behind a system prompt that stays as it was. With `-p` all of them are
refused.

    python3 dials.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys

import envrc, folders, replay
from envrc import check, write
from pictures import png

MODEL = [*envrc.MODEL, "--thinking", "off"]
CONFIG = "skillful: false\ntools:\n  approvalMode: write\ncompaction:\n  asyncEnabled: false\n"
CACHE = "The next request breaks the prompt cache once."
# Each is more than /shake spares at the end of a conversation.
LONG = {name: "".join(f"{name} line {i} of a file {'that nobody needs any more ' * 4}\n" for i in range(1, 260)) for name in ("HEAVY", "NEWER")}


def call(name, args, n=[0]):
    n[0] += 1
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_d{n[0]:02d}", name, args)], "tool_use")


class Omb(folders.Omb):
    def last(self, word):
        """The last request for the prompt with `word`."""
        found = [b for b in self.requests() if isinstance(b, dict) and "messages" in b and word in json.dumps(b["messages"]) and replay.JUDGE not in json.dumps(b)]
        return found[-1] if found else {"messages": []}

    def of(self, word):
        """All requests for that prompt, before a later one."""
        return [b for b in self.requests() if isinstance(b, dict) and "messages" in b and word in json.dumps(b["messages"]) and replay.JUDGE not in json.dumps(b) and "composer-prediction" not in json.dumps(b)]

    def clears(self):
        self.send("\x03")
        self.pump(0.5)


def messages(body): return json.dumps(body["messages"], ensure_ascii=False)


def head(body):
    """The text of the system prompt."""
    system = body.get("system") or ""
    return system if isinstance(system, str) else "\n".join(b.get("text", "") for b in system)


def on_screen(work, program):
    envrc.CONFIG = CONFIG
    s = Omb(work, program, "dials", envrc.script(
        ("FIRST", call("read", {"path": "long.txt"}), call("read", {"path": "newer.txt"}), replay.said("Answer one.")),
        ("SECOND", replay.said("Answer two.")), ("THIRD", call("read", {"path": "red.png"}), replay.said("Answer three.")), ("FOURTH", replay.said("Answer four.")),
        ("FIFTH", call("bash", {"command": "touch forced.txt"}), replay.said("Answer five.")), ("SIXTH", replay.said("Answer six.")),
        ("SEVENTH", replay.said("Answer seven.")), ("EIGHTH", replay.said("Answer eight.")), ("NINTH", replay.said("Answer nine."))), size=(44, 140))
    try:
        write(s.dir + "/w/long.txt", LONG["HEAVY"])
        write(s.dir + "/w/newer.txt", LONG["NEWER"])
        with open(s.dir + "/w/red.png", "wb") as f:
            f.write(png((255, 0, 0)))
        folders.put(s.dir + "/h/.omp/agent/skills/deploy/SKILL.md", "---\nname: deploy\ndescription: Ships the DOOR to the customer\n---\nPack it.\n")
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()

        check("a prompt with two long files is answered", s.answered("FIRST", "Answer one."), s.text())
        got = messages(s.last("FIRST"))
        check("the model has read both", "HEAVY line 9 " in got and "NEWER line 9 " in got, got[-3000:])
        asked = len(s.requests())
        check("/shake says what it took out, and that the cache breaks", s.enters("/shake elide", CACHE) and "tool result" in s.words(), s.text())
        check("a mode that is none is refused", s.enters("/shake all", "Unknown /shake mode"), s.text())
        s.clears()
        check("no model was asked for that", len(s.requests()) == asked, s.requests()[asked:])
        check("a prompt after it is answered", s.answered("SECOND", "Answer two."), s.text())
        got = messages(s.last("SECOND"))
        check("the older file is gone from the request, and the newest stays", "HEAVY line 9 " not in got and "NEWER line 9 " in got and "FIRST, please" in got, got[-3000:])

        check("a prompt with a picture is answered", s.answered("THIRD", "Answer three."), s.text())
        check("the model has the picture", '"type": "image"' in messages(s.last("THIRD")), messages(s.last("THIRD"))[-2000:])
        check("/shake images says that it is gone", s.enters("/shake images", "1 image from the model context") and CACHE in s.words(), s.text())
        check("a second time there is none", s.enters("/shake images", "No images in the model context."), s.text())
        check("a prompt after it is answered", s.answered("FOURTH", "Answer four."), s.text())
        check("the picture is gone from the request", '"type": "image"' not in messages(s.last("FOURTH")), messages(s.last("FOURTH"))[-2000:])

        check("a tool that is not there is refused, and the prompt comes back", s.enters("/force nothing FIFTH, please", 'Tool "nothing" is not currently active.') and "FIFTH, please" in s.words() and not s.of("FIFTH"), s.text())
        s.clears()
        s.send("/force bash FIFTH, please")
        s.pump(0.5)
        s.send("\r")
        check("the forced call waits for a yes", s.until(lambda: "touch forced.txt" in s.words() and "Approve" in s.words(), 30), s.text())
        s.pump(1)
        first = s.of("FIFTH")
        check("the request names the tool", len(first) == 1 and first[0].get("tool_choice") == {"type": "tool", "name": "bash"}, [b.get("tool_choice") for b in first])
        check("nothing runs before it", not os.path.exists(s.dir + "/w/forced.txt"))
        for _ in range(6):
            if any("❯" in line and "Approve" in line for line in s.text().split("\n")):
                break
            s.send("\x1b[B")
            s.pump(0.5)
        s.send("\r")
        check("after the yes it runs, and the model answers", s.until(lambda: "Answer five." in s.words(), 30) and os.path.exists(s.dir + "/w/forced.txt"), s.text())
        check("then the model has to answer without a tool", [b.get("tool_choice") for b in s.of("FIFTH")][1:] == [{"type": "none"}], [b.get("tool_choice") for b in s.of("FIFTH")])
        s.settle()

        check("/sampling shows what it was set to", s.enters("/sampling temperature 0.3", "temperature: 0.3"), s.text())
        check("a value that is too large is refused", s.enters("/sampling top_p 2", "top_p expects a number from 0 to 1, or default."), s.text())
        check("a prompt after it is answered", s.answered("SIXTH", "Answer six."), s.text())
        sixth = s.last("SIXTH")
        check("the request has the value and names no tool", sixth.get("temperature") == 0.3 and "top_p" not in sixth and sixth.get("tool_choice") in (None, {"type": "auto"}), {k: v for k, v in sixth.items() if k not in ("messages", "system", "tools")})

        check("the skill is in no request so far", "Ships the DOOR" not in json.dumps(s.requests()))
        check("/skillful on says that the cache stays", s.enters("/skillful on", "Skill listing enabled for this session.") and "the prompt cache stays" in s.words(), s.text())
        check("a prompt after it is answered", s.answered("SEVENTH", "Answer seven."), s.text())
        check("one more too", s.answered("EIGHTH", "Answer eight."), s.text())
        for word in ("SEVENTH", "EIGHTH"):
            now = s.last(word)
            check(f"{word}: the list comes once, and the system prompt is as before", messages(now).count("Ships the DOOR") == 1 and head(now) == head(sixth) and "Ships the DOOR" not in head(now), messages(now)[-3000:])
        s.leave()

        s.start([*MODEL, "-c"])
        s.until(lambda: "Answer eight." in s.words(), 30)
        s.settle()
        check("a session that goes on still has the value", s.enters("/sampling", "temperature: 0.3, top_p: provider default, top_k: provider default"), s.text())
        check("a prompt in it is answered", s.answered("NINTH", "Answer nine."), s.text())
        ninth = s.last("NINTH")
        check("the value, the shaken file and the shaken picture are as they were", ninth.get("temperature") == 0.3 and "HEAVY line 9 " not in messages(ninth) and '"type": "image"' not in messages(ninth), messages(ninth)[-3000:])
        s.leave()

        # A new one, where nothing was said before the switch.
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()
        check("/skillful on before the first prompt", s.enters("/skillful on", "Skill listing enabled for this session.") and "the prompt cache stays" not in s.words(), s.text())
        before = len(s.requests())
        s.prompt("TENTH")
        check("a prompt after it goes out", s.until(lambda: any("TENTH" in json.dumps(b) for b in s.requests()[before:]), 30), s.text())
        s.settle()
        tenth = s.last("TENTH")
        check("then the list is in the system prompt and in no message", "Ships the DOOR" in head(tenth) and "Ships the DOOR" not in messages(tenth), head(tenth)[-3000:])
        s.leave()
    finally:
        s.close()


def refused_with_p(work, program):
    replay.WORK = work + "/p"
    for text in ("/shake", "/force bash go on", "/sampling top_p 0.5", "/skillful on"):
        d = replay.WORK + "/run"
        r = replay.run(d, program, [replay.said("Noted.") for _ in range(4)], [*envrc.MODEL, "-p", text], {})
        with open(d + "/log.jsonl") as f:
            asked = f.read()
        check(f"omb -p {text}: refused without a request", r["code"] == 2 and "only when you type it on the screen" in r["err"] and asked == "", (r, asked[:500]))


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    refused_with_p(work, program)
    on_screen(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
