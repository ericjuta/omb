"""Plays the private capture of `autolearn.autoContinue` on the screen of a built omb with a scripted model.

After a typed prompt that used enough tools, omb asks the model once more, on its own, what is worth keeping. The skill that the model then
writes must be on the disk and named on the screen, and the capture itself must not reach the next request. Without the user's own setting,
also when the project asks for it, no such request may be made.

    python3 autolearn.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, sys

import envrc, folders, replay
from envrc import MODEL, check
from session_commands import Omb

ON = "autolearn:\n  enabled: true\n  autoContinue: true\n  minToolCalls: 1\n  maxTurns: 3\n"
PLAIN = "tools:\n  approvalMode: yolo\n"
CAPTURE = "Automated capture turn"


def play(work, program, name, config, project, captures):
    envrc.CONFIG = config
    steps = envrc.script(("FIRST", replay.tool(("read", {"path": "notes.txt"})), replay.said("Answer one.")), ("SECOND", replay.said("Answer two.")))
    private = [{**step, "when": [CAPTURE]} for step in (replay.tool(replay.skill("create", "row-words")), replay.said("Kept."))]
    s = Omb(work, program, name, [*private, *steps], size=(44, 140))
    try:
        folders.put(s.dir + "/w/notes.txt", "alpha\nbeta\n")
        if project:
            folders.put(s.dir + "/w/.omp/config.yml", project)
        s.start(MODEL)
        s.wait(envrc.scenarios.READY)
        s.settle()
        check(f"{name}: a prompt with a tool is answered", s.answered("FIRST", "Answer one."), s.text())
        saved = lambda: [f for f in s.places_of("When it breaks") if f.endswith("row-words/SKILL.md")]
        if captures:
            check(f"{name}: the screen names the skill that was kept", s.until(lambda: 'Created "row-words"' in s.words(), 30), (s.text(), CAPTURE in s.log()))
            check(f"{name}: the skill is on the disk", len(saved()) == 1, s.places_of("When it breaks"))
        else:
            s.pump(5)
            check(f"{name}: no request for a capture", CAPTURE not in s.log(), s.text())
            check(f"{name}: no skill", not saved(), saved())
        check(f"{name}: the next prompt is answered", s.answered("SECOND", "Answer two."), s.text())
        check(f"{name}: the capture is not in the conversation", s.told_with("SECOND") and CAPTURE not in s.told_with("SECOND"), s.told_with("SECOND")[-1500:])
        s.leave()
    finally:
        s.close()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK, replay.OMP = work, program
    play(work, program, "own", PLAIN + ON, "", True)
    play(work, program, "off", PLAIN, "", False)
    play(work, program, "project", PLAIN, ON, False)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
