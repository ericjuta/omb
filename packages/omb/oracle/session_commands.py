"""Plays the commands about the session itself on the screen of a built omb with a scripted model: `/session`, `/status`, `/btw`, `/secrets`,
`/forget-approvals`, `/open`, `/reload` and `/delete`.

A question of `/btw` must reach the model with the conversation and stay out of it. A value given to `/secrets add` must be on no screen, in no
request and in no file but the user's store and, as he typed it in a prompt, his history of prompts. `/reload` must go on with the conversation
and what the project says now. `/delete` must remove nothing without a yes and all of the session after a yes.

    python3 session_commands.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, sys

import envrc, folders, replay
from envrc import KEYS, MODEL, check, write

CONFIG = 'secrets:\n  enabled: "on"\ntools:\n  approvalMode: yolo\n'
# Made up, and of no shape that omb would know by itself.
VALUE = "horse battery staple nine"


class Omb(folders.Omb):
    def sessions(self):
        return [os.path.join(base, n) for base, _, names in os.walk(self.dir + "/h/.omp/agent/sessions") for n in names]

    def transcripts(self):
        return [f for f in self.sessions() if f.endswith(".jsonl")]

    def types(self, text):
        self.send(text)
        self.pump(0.5)
        self.send("\r")

    def places_of(self, value):
        """The files below omb's home with this text in them."""
        found = []
        for path in [os.path.join(base, n) for base, _, names in os.walk(self.dir + "/h") for n in names]:
            if os.path.isfile(path) and not os.path.islink(path):
                with open(path, "rb") as f:
                    if value.encode() in f.read():
                        found.append(os.path.relpath(path, self.dir))
        return found


def play(work, program):
    envrc.CONFIG = CONFIG
    s = Omb(work, program, "session", envrc.script(
        ("FIRST", replay.said("Answer one. See https://example.test/page for more.")), ("BESIDE", replay.said("Because of the lock.")), ("SECOND", replay.said("Answer two.")),
        ("THIRD", replay.said("Answer three."))), size=(44, 140))
    try:
        folders.put(s.dir + "/w/AGENTS.md", "RULE-BEFORE\n")
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()
        check("a session that is not saved yet is not deleted", s.enters("/delete", "Session has not been saved yet"), s.text())
        check("a prompt is answered", s.answered("FIRST", "Answer one."), s.text())
        check("/session tells of the model and the messages", s.enters("/session", "MCP Servers") and all(t in s.words() for t in ("Provider", "User: 1", "Assistant: 1")), s.text())
        check("/status lists what extends the session", s.enters("/status", "Context files"), s.text())
        check("/forget-approvals says so", s.enters("/forget-approvals", "Remembered approvals forgotten"), s.text())

        check("/btw is answered", s.enters("/btw Why does it wait BESIDE us?", "Because of the lock."), s.text())
        asked = s.told_with("BESIDE")
        check("the question goes out with the conversation", "Answer one." in asked and "Ephemeral side question" in asked, asked[:3000])
        s.send(KEYS["esc"])
        s.settle()
        check("a prompt after it is answered", s.answered("SECOND", "Answer two."), s.text())
        got = s.told_with("SECOND")
        check("neither the question nor the answer is in the conversation", got and "BESIDE" not in got and "Because of the lock" not in got, got[:3000])
        text = "".join(open(f, errors="replace").read() for f in s.transcripts())
        check("the session's file has its cost and no word of it", '"purpose":"btw"' in text and "BESIDE" not in text and "Because of the lock" not in text, text[-3000:])
        check("/btw alone shows it again", s.enters("/btw", "Because of the lock."), s.text())
        s.send(KEYS["esc"])
        s.settle()

        check("/secrets add asks for the value", s.enters("/secrets add horse-key", "Secret value"), s.text())
        s.settle()
        s.send(VALUE)
        check("and does not show it", s.until(lambda: "characters, not shown" in s.words(), 10) and VALUE not in s.text(), s.text())
        s.send("\r")
        check("the secret is saved", s.until(lambda: "Saved @s:horse-key" in s.words(), 20), s.text())
        s.settle()
        s.prompt(f"THIRD word is {VALUE} and nothing else")
        check("a prompt with it is answered", s.until(lambda: "Answer three." in s.words(), 30), s.text())
        s.settle()
        check("the model does not get it", "THIRD word is" in s.log() and VALUE not in s.log(), s.told_with("THIRD")[:3000])
        # The history of prompts has what the user typed, as in omp.
        places = s.places_of(VALUE)
        check("it is nowhere but in the user's store and in his history of prompts", all(os.path.basename(p).startswith(("agent.db", "history.db")) for p in places), places)
        agent = s.dir + "/h/.omp/agent"
        modes = {n: oct(os.stat(n).st_mode & 0o777) for n in [agent, *(f"{agent}/{n}" for n in os.listdir(agent) if n == "agent.db" or n.startswith("history.db"))]}
        check("which nobody else may read", modes.pop(agent) == "0o700" and set(modes.values()) == {"0o600"}, modes)
        check("/secrets lists the name", s.enters("/secrets", "@s:horse-key"), s.text())

        write(s.dir + "/w/AGENTS.md", "RULE-AFTER\n")
        check("/reload goes on with the conversation", s.enters("/reload", "Read again: prompt files") and s.until(lambda: "Answer three." in s.words(), 30), s.text())
        s.settle()
        s.prompt(f"FOURTH word is {VALUE} too")
        s.until(lambda: "FOURTH word is" in s.log(), 30)
        s.settle()
        got = s.told_with("FOURTH")
        check("the model has the new file, not the old one", "RULE-AFTER" in got and "RULE-BEFORE" not in got and "Answer one." in got, got[:3000])
        check("the secret is hidden after it too", "FOURTH word is" in s.log() and VALUE not in s.log(), got[:3000])
        check("/secrets rm removes it", s.enters("/secrets rm horse-key", "Removed @s:horse-key") and s.enters("/secrets", "Saved secrets: None"), s.text())

        check("/delete asks and names the file", s.enters("/delete", "Delete this session for good?") and ".jsonl" in s.words() and "Nothing can bring it back" in s.words(), s.text())
        s.settle()
        s.send(KEYS["esc"])
        check("a no keeps it", s.until(lambda: "Delete cancelled" in s.words(), 20) and len(s.transcripts()) == 1, s.text())
        s.settle()
        before = s.sessions()
        check("/delete asks again", s.enters("/delete", "Delete this session for good?"), s.text())
        s.settle()
        for keys in ("\t", " ", KEYS["ctrl+enter"]):
            s.send(keys)
            s.pump(0.3)
        gone = s.until(lambda: "Session deleted" in s.words() and not any(os.path.exists(f) for f in before), 30)
        check("a yes removes the file and all beside it, and a new session begins", gone and "Answer one." not in s.words(), (s.sessions(), s.text()))
        s.leave()
    finally:
        s.close()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK, replay.OMP = work, program
    play(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
