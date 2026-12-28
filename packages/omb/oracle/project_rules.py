"""Plays a project whose settings loosen the user's rules, on the screen of a built omb with a scripted model.

The user has `tools.approvalMode: always-ask`, the project `yolo`. omb asks beside the prompt. After a no a command is still asked about; the
next session asks again; after a yes a command runs at once, and in later sessions too, with no new question. Once the project says something
else, omb asks again and says that it has changed. With `-p` nobody can be asked: one line on stderr says what the project wanted, and the
user's rule counts.

    python3 project_rules.py <empty scratch directory> <omb program>

Prints the question as it stands on a screen of 80 columns, which is also in `question-80.txt` of the scratch directory, and a line that begins
with `ok` or `FAIL` for each check. Ends with status 1 when one failed.
"""
import os, sys

import envrc, replay
from envrc import KEYS, MODEL, check, write

envrc.CONFIG = "tools:\n  approvalMode: always-ask\n"
YOLO = "tools:\n  approvalMode: yolo\n"
TITLE = "This project wants to loosen your rules"


def touch(name):
    return replay.tool(("bash", {"command": f"echo ran > ../{name}"}))


class Omb(envrc.Omb):
    def asks(self):
        return TITLE in self.words()

    def ran(self, name, seconds=30):
        return self.until(lambda: os.path.exists(f"{self.dir}/{name}"), seconds)

    def has_to_ask(self, name):
        """The command `name` waits for the user, and has not run."""
        asked = self.until(lambda: f"echo ran > ../{name}" in self.words() and "Approve" in self.words(), 30)
        self.pump(2)
        return asked and not os.path.exists(f"{self.dir}/{name}")


def on_screen(work, program):
    s = Omb(work, program, "rules", envrc.script(
        ("FIRST", touch("one"), replay.said("First is done.")),
        ("SECOND", touch("two"), replay.said("Second is done.")),
        ("THIRD", touch("three"), replay.said("Third is done."))), size=(30, 80))
    project = s.dir + "/w/.omp/config.yml"
    try:
        os.makedirs(os.path.dirname(project))
        write(project, YOLO)
        s.start(MODEL)
        check("omb asks about the project's rules", s.until(s.asks), s.text())
        s.settle()
        write(work + "/question-80.txt", s.text() + "\n")
        print(s.text(), flush=True)
        seen = s.words()
        check("the question names the setting, the user's value and the project's", all(t in seen for t in ("tools.approvalMode", "Yours: always-ask", "The project's: yolo")), s.text())
        s.send(KEYS["esc"])
        check("a no is told", s.until(lambda: not s.asks() and "Your own rules count, not the project's." in s.words(), 10), s.text())
        s.prompt("FIRST")
        check("after the no a command is asked about", s.has_to_ask("one"), s.text())
        s.send(KEYS["esc"])
        s.settle()
        check("and has not run", not os.path.exists(s.dir + "/one"), s.text())
        s.leave()

        s.start([*MODEL, "-c"])
        check("the next session asks again", s.until(s.asks), s.text())
        s.settle()
        s.pump(1)
        s.send(KEYS["down"])
        check("the yes can be chosen", s.until(lambda: any("❯" in line and "Allow it" in line for line in s.text().split("\n")), 5), s.text())
        s.send("\r")
        check("the yes is told", s.until(lambda: not s.asks() and "Allowed. The project's rules count from now on" in s.words(), 20), s.text())
        s.prompt("SECOND")
        check("after the yes a command runs at once", s.ran("two"), s.text())
        s.settle()
        s.leave()

        write(project, YOLO + "temperature: 0.5\n")
        s.start([*MODEL, "-c"])
        s.wait(envrc.scenarios.READY)
        s.settle()
        check("what is allowed is not asked about again, although another setting has changed", not s.asks(), s.text())
        s.prompt("THIRD")
        check("and counts in this session too", s.ran("three"), s.text())
        s.settle()
        s.leave()

        write(project, "tools:\n  approvalMode: write\n")
        s.start([*MODEL, "-c"])
        check("another value is asked about, as one that has changed", s.until(s.asks) and s.until(lambda: "it has changed since you allowed it" in s.words(), 5), s.text())
        s.send(KEYS["esc"])
        s.until(lambda: not s.asks(), 10)
        s.leave()
    finally:
        s.close()


def printed(work, program):
    d = work + "/printed"
    r = replay.run(d, program, [touch("one"), replay.done], ["-p", *replay.M, "--tools", "bash", "START"], {"h/.omp/agent/config.yml": envrc.CONFIG, "w/.omp/config.yml": YOLO})
    said = [line for line in r["err"].split("\n") if "your own rules count" in line]
    check("with -p one line on stderr says what the project wanted", len(said) == 1 and "tools.approvalMode: yolo" in said[0], r["err"])
    check("and the command does not run", not os.path.exists(d + "/one"), r["out"])


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK, replay.OMP = work, program
    on_screen(work, program)
    printed(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
