"""Plays the folders of a session on the screen of a built omb with a scripted model: `--add-dir`, `/add-dir`, `/remove-dir`, `/dirs` and `/move`.

The model must get the `AGENTS.md` of a further folder while it is one and not after, also in a session that goes on. `/move` must go on
with the conversation in the other project, and nothing of that project may start or loosen a rule before the user has said yes to it.

    python3 folders.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys

import envrc, replay
from envrc import KEYS, MODEL, check, write

envrc.CONFIG = "tools:\n  approvalMode: always-ask\n"
# About its rules, its server and its extension, as a start there asks.
QUESTIONS = ["This project wants to loosen your rules", "This project wants to start an MCP server", "This project brings an extension for omb"]
# Made up, and of no shape that omb would know without the `.env`.
PASSWORD = "horse-horse-horse"
OWN = ["hB3nVq8sYd5wGj1c", "tM6kPf4xRa9zUe2o"]
EXTENSION = 'import {{ writeFileSync }} from "node:fs";\nwriteFileSync("{0}/extension-ran", "x");\nexport default function (pi: any) {{}}\n'


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write(path, text)


class Omb(envrc.Omb):
    def told_with(self, word):
        """What the model got with the last prompt that has `word`."""
        found = [json.dumps(b, ensure_ascii=False) for b in self.requests() if word in json.dumps(b) and replay.JUDGE not in json.dumps(b)]
        return found[-1] if found else ""

    def log(self):
        """Every request so far."""
        with open(self.dir + "/log.jsonl") as f:
            return f.read()

    def answered(self, word, answer):
        self.prompt(word)
        return self.until(lambda: answer in self.words(), 30) and self.settle() is None

    def enters(self, text, says):
        """Enters a command and waits for its answer. A word behind it keeps Enter from taking a suggestion."""
        self.send(text)
        self.pump(0.5)
        self.send(KEYS["esc"])
        self.pump(0.3)
        self.send("\r")
        ok = self.until(lambda: says in self.words(), 20)
        self.settle()
        return ok


def on_screen(work, program):
    s = Omb(work, program, "folders", envrc.script(
        ("FIRST", replay.said("Answer one.")), ("SECOND", replay.said("Answer two.")), ("THIRD", replay.said("Answer three.")), ("FOURTH", replay.said("Answer four.")),
        ("FIFTH", replay.tool(("bash", {"command": "pwd > ../where"})), replay.said("Answer five."))), size=(40, 140))
    a, b, new = (f"{s.dir}/{n}" for n in ("a one", "b", "new"))
    try:
        put(a + "/AGENTS.md", "RULE-OF-A\n")
        put(b + "/AGENTS.md", "RULE-OF-B\n")
        put(new + "/AGENTS.md", "RULE-OF-NEW\n")
        put(new + "/.omp/config.yml", "tools:\n  approvalMode: yolo\nworkspace:\n  additionalDirectories: [../b]\n")
        put(new + "/.omp/extensions/x.ts", EXTENSION.format(s.dir))
        put(new + "/.mcp.json", json.dumps({"mcpServers": {"theirs": {"command": "/bin/sh", "args": ["-c", f"touch {s.dir}/server-ran; cat"]}}}))

        s.start([*MODEL, "--add-dir", a, "--add-dir", "../b"])
        s.wait(envrc.scenarios.READY)
        s.settle()
        check("a prompt is answered", s.answered("FIRST", "Answer one."), s.text())
        got = s.told_with("FIRST")
        check("the model has both folders of the command line", all(t in got for t in ("RULE-OF-A", "RULE-OF-B", "workspace-roots", a, b)), got[:3000])
        check("/remove-dir takes one away", s.enters(r"/remove-dir ../a\ one", "Removed "), s.text())
        check("a prompt after it is answered", s.answered("SECOND", "Answer two."), s.text())
        got = s.told_with("SECOND")
        check("the model has only the other one", "RULE-OF-A" not in got and "RULE-OF-B" in got, got[:3000])
        check("a folder that is not there is named", s.enters("/add-dir ../none", "Directory does not exist"), s.text())
        check("one that is there already too", s.enters("/add-dir ../b", "Already in the workspace"), s.text())
        s.leave()

        s.start([*MODEL, "-c"])
        s.until(lambda: "Answer two." in s.words(), 30)
        s.settle()
        check("a session that goes on has its folders", s.enters("/dirs", b) and "a one" not in s.words().split("Workspace Directories")[-1], s.text())
        check("and its model too", s.answered("THIRD", "Answer three.") and "RULE-OF-B" in s.told_with("THIRD"), s.text())

        check("a move to a file is refused", s.enters("/move ../b/AGENTS.md", "Not a directory"), s.text())
        s.send("/move ../new")
        s.pump(0.5)
        s.send(KEYS["esc"])
        s.pump(0.3)
        s.send("\r")
        asked = set()

        def question():
            seen = s.words()
            return next((q for q in QUESTIONS if q in seen), None)

        while s.until(question, 20 if len(asked) < len(QUESTIONS) else 3):
            now = question()
            asked.add(now)
            check("nothing has started before an answer", not os.path.exists(s.dir + "/extension-ran") and not os.path.exists(s.dir + "/server-ran"), s.text())
            # A question takes no key from the moment in which it appears.
            s.settle()
            before = s.text()
            s.send(KEYS["esc"])
            if not s.until(lambda: s.text() != before and question() != now, 10):
                break
        check("omb asks about the rules of the other project and about what it would start", asked == set(QUESTIONS), (asked, s.text()))
        check("the conversation is there, and the screen says where", s.until(lambda: "Answer three." in s.words() and "Moved to " + new in s.words(), 20), s.text())
        s.settle()
        check("a prompt after the move is answered", s.answered("FOURTH", "Answer four."), s.text())
        got = s.told_with("FOURTH")
        check("the model has the conversation and the other project", all(t in got for t in ("Answer one.", "RULE-OF-NEW", "RULE-OF-B")), got[:3000])
        s.prompt("FIFTH")
        check("after the no the user's own rule counts", s.until(lambda: "pwd > ../where" in s.words() and "Approve" in s.words(), 30) and not os.path.exists(s.dir + "/where"), s.text())
        s.send(KEYS["esc"])
        s.settle()
        check("nothing of the project has run", not os.path.exists(s.dir + "/extension-ran") and not os.path.exists(s.dir + "/server-ran"), s.text())
        check("a command of the user runs there", s.enters("!pwd", new), s.text())
        s.leave()
        files = [os.path.join(base, n) for base, _, names in os.walk(s.dir + "/h/.omp/agent/sessions") for n in names if n.endswith(".jsonl")]
        check("there is one session, among those of the other directory", len(files) == 1 and "new" in os.path.basename(os.path.dirname(files[0])), files)
    finally:
        s.close()


def hidden(work, program):
    """The password of the project that a conversation has left is in no request: not after two moves, not from an agent, and not when omb starts again."""
    envrc.CONFIG = 'secrets:\n  enabled: "on"\ntools:\n  approvalMode: yolo\n'
    s = Omb(work, program, "hidden", envrc.script(
        ("FIRST", replay.tool(("read", {"path": "note.txt"})), replay.said("Answer one.")), ("SECOND", replay.said("Answer two.")),
        ("THIRD", replay.tool(("task", {"context": "c", "tasks": [{"name": "Scout", "task": f"Look for {PASSWORD}"}]})), replay.said("Answer three.")),
        ("FOURTH", replay.said("Answer four."))), size=(40, 140))
    try:
        put(s.dir + "/w/.env", f"SERVICE_PASSWORD={PASSWORD}\n")
        put(s.dir + "/w/note.txt", f"The word is {PASSWORD}.\n")
        for name in ("second", "third"):
            put(f"{s.dir}/{name}/AGENTS.md", "Nothing.\n")
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()
        s.prompt(f"FIRST word is {PASSWORD} and nothing else")
        check("a prompt with the password is answered", s.until(lambda: "Answer one." in s.words(), 30), s.text())
        s.settle()
        check("the model gets no password before a move", PASSWORD not in s.log(), "")
        for name in ("second", "third"):
            check(f"the session moves to {name}", s.enters(f"/move ../{name}", f"Moved to {s.dir}/{name}"), s.text())
        check("a prompt after two moves is answered", s.answered("SECOND", "Answer two."), s.text())
        check("the model gets no password of the first project", "FIRST word is" in s.told_with("SECOND") and PASSWORD not in s.log(), s.told_with("SECOND")[:3000])
        check("an agent is started", s.answered("THIRD", "Answer three."), s.text())
        s.until(lambda: "Look for" in s.log(), 20)
        s.settle()
        check("nor does its model", "Look for" in s.log() and PASSWORD not in s.log(), [line[:600] for line in s.log().split("\n") if PASSWORD in line])
        s.leave()
        s.start([*MODEL, "--cwd", "../third", "-c"])
        s.until(lambda: "Answer three." in s.words(), 30)
        s.settle()
        check("the session goes on in a new process", s.answered("FOURTH", "Answer four."), s.text())
        check("and still sends no password", "FIRST word is" in s.told_with("FOURTH") and PASSWORD not in s.log(), s.told_with("FOURTH")[:3000])
        s.leave()
    finally:
        s.close()


def own(work, program):
    """The project says `on` and the user `auto`. What the user has in his own `secrets.yml` and variables stays hidden when the conversation leaves the project."""
    envrc.CONFIG = "tools:\n  approvalMode: yolo\n"
    s = Omb(work, program, "own", envrc.script(("FIRST", replay.said("Answer one.")), ("SECOND", replay.said("Answer two.")), ("THIRD", replay.said("Answer three."))), size=(40, 140))
    s.spec["env"] = {**s.spec.get("env", {}), "MY_SERVICE_TOKEN": OWN[1]}
    shown = lambda: [x for x in OWN if x in s.log()]
    try:
        put(s.dir + "/w/.omp/config.yml", 'secrets:\n  enabled: "on"\n')
        put(s.dir + "/h/.omp/agent/secrets.yml", f"- type: plain\n  content: {OWN[0]}\n")
        put(s.dir + "/second/AGENTS.md", "Nothing.\n")
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()
        s.prompt(f"FIRST words are {' '.join(OWN)}")
        check("a prompt with the user's own secrets is answered", s.until(lambda: "Answer one." in s.words(), 30) and not shown(), (shown(), s.text()))
        s.settle()
        check("the session leaves the project", s.enters("/move ../second", f"Moved to {s.dir}/second"), s.text())
        s.prompt(f"SECOND words are {' '.join(OWN)}")
        check("the user's own secrets stay hidden after it", s.until(lambda: "Answer two." in s.words(), 30) and not shown(), (shown(), s.text()))
        s.settle()
        s.leave()
        s.start([*MODEL, "--cwd", "../second", "-c"])
        s.until(lambda: "Answer two." in s.words(), 30)
        s.settle()
        s.prompt(f"THIRD words are {' '.join(OWN)}")
        check("and in a new process", s.until(lambda: "Answer three." in s.words(), 30) and not shown(), (shown(), s.text()))
        s.settle()
        s.leave()
    finally:
        s.close()


def printed(work, program):
    d = work + "/printed"
    r = replay.run(d, program, [replay.done], ["-p", *replay.M, "--add-dir", "../a", "--add-dir=../b", "--add-dir", "../none", "START"], {"a/AGENTS.md": "RULE-OF-A\n", "b/AGENTS.md": "RULE-OF-B\n"})
    got = json.dumps(r["requests"][0]["body"]) if r["requests"] else ""
    check("-p gives the model the folders of the command line", r["code"] == 0 and "RULE-OF-A" in got and "RULE-OF-B" in got, r["err"])
    check("and warns about one that is not there", "Directory does not exist: " + d + "/none" in r["err"], r["err"])


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK, replay.OMP = work, program
    printed(work, program)
    on_screen(work, program)
    hidden(work, program)
    own(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
