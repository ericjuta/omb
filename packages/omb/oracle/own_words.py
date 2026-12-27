"""Only the words of the user name files with `@path`. A file outside of the project is named in a text file and a document that
are given as `@file`, in what is piped in, in a paste that is folded, and in a command of the project and one of the user, with `-p` and on the screen of a built omb. It must be in no
request. The same name in the user's own words takes it along.

    python3 own_words.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys, time

import replay
from hub import check, failed

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
OUTSIDE = "THE-TEXT-OUTSIDE"
INSIDE = "THE-TEXT-INSIDE"
NAMES = "See @~/notes/private.txt and @near.txt here."
FILES = {"w/given.docx": replay.docx(NAMES), "h/notes/private.txt": OUTSIDE + "\n", "w/near.txt": INSIDE + "\n", "w/given.txt": NAMES + "\n",
    "h/notes/pasted.txt": "THE-PASTED-OUTSIDE\n", "w/pasted.txt": "THE-PASTED-INSIDE\n", "h/notes/typed.txt": "THE-TYPED\n",
    "w/.omp/commands/look.md": NAMES + "\n", "h/.omp/agent/commands/mine.md": NAMES + "\n"}


def printed(work, program):
    def sent(name, args, piped=None):
        r = replay.run(f"{work}/printed-{name}", program, [replay.said("Read.")], ["-p", *replay.M, *args], FILES, piped=piped)
        check(f"-p, {name}: omb asks the model", r["code"] == 0 and len(r["requests"]) == 1, r["err"])
        return json.dumps([q["body"] for q in r["requests"]])

    for name, args, piped in (("a file", ["@given.txt", "Sum it up"], None), ("a document", ["@given.docx", "Sum it up"], None), ("stdin", ["Sum it up"], NAMES), ("stdin alone", [], NAMES)):
        body = sent(name, args, piped)
        check(f"-p, {name}: its words are there, and take no file along", "private.txt" in body and OUTSIDE not in body and INSIDE not in body, body[-1500:])
    body = sent("own words", ["@given.txt", "And @~/notes/private.txt too"])
    check("-p: the user's words take a file along", OUTSIDE in body and INSIDE not in body, body[-1500:])


def on_screen(work, program):
    import scenarios, screens
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    script = [{**replay.said(f"Read {i}."), "when": quiet} for i in range(1, 6)] + [*replay.JUDGED, *replay.JUDGED, replay.said("Beside.")]
    scenarios.SCENARIOS["own_words"] = dict(config="", steps=[], script=script, files=FILES, size=(40, 120))
    s = screens.Session("omb", program, work, "own_words")

    def until(what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.dumps(json.loads(line)["body"]) for line in f) if replay.JUDGE not in b]

    def ask(line, number):
        s.settle()
        s.send(line)
        s.pump(0.5)
        s.send("\r")
        check(f"{line}: the model answers", until(lambda: f"Read {number}." in s.term.text()), s.term.text())

    try:
        s.start([*scenarios.M, "@given.txt", "Sum it up"])
        check("the first prompt is sent", until(lambda: "Read 1." in s.term.text()), s.term.text())
        check("a file on the command line takes no file along", "private.txt" in bodies()[0] and not any(OUTSIDE in b or INSIDE in b for b in bodies()), bodies()[0][-1500:])
        ask("/look", 2)
        check("the text of a command takes files of the project along", any(INSIDE in b for b in bodies()), s.term.text())
        check("and no others, which the user can see", not any(OUTSIDE in b for b in bodies()) and "is that of a file" in " ".join(s.term.text().split()), s.term.text())
        ask("/mine", 3)
        check("a command of the user does no more", not any(OUTSIDE in b for b in bodies()), s.term.text())
        s.settle()
        s.send("See @~/notes/typed.txt ")
        s.send("\x1b[200~" + "\n".join(["A line."] * 19 + ["@~/notes/pasted.txt and @pasted.txt"]) + "\x1b[201~")
        check("a long paste is folded", until(lambda: "[Paste #1, 20 lines]" in s.term.text(), 10), s.term.text())
        s.send("\r")
        check("the model answers to the paste", until(lambda: "Read 4." in s.term.text()), s.term.text())
        last = bodies()
        check("a folded paste takes files of the project along, and no others", any("THE-PASTED-INSIDE" in b for b in last) and not any("THE-PASTED-OUTSIDE" in b for b in last), s.term.text())
        check("what is typed beside it is the user's", any("THE-TYPED" in b for b in last), s.term.text())
        ask("Now @~/notes/private.txt too", 5)
        check("the user's words take it along", any(OUTSIDE in b for b in bodies()), s.term.text())
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends with status 0", s.proc.returncode == 0, "\n".join(s.out[-60:]))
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
    replay.WORK, replay.OMP = work, program
    printed(work, program)
    on_screen(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
