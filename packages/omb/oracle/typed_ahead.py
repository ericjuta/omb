"""Types a second message at many moments of the first turn of a fresh session, while a program of `bash` with `pty: true` opens and ends.

Each message must reach the model whole, or a line on the screen must say that keys were not taken, and stay there. The console of a program that asks
for nothing goes as soon as it has ended. Then somebody types a password for longer than the program asks for it, and one for a program that has
hidden the input only for a moment and has ended before the first key: no part of it may be on the screen, in a request or in a file of omb's home.

    python3 typed_ahead.py <empty scratch directory> <omb program> [moments, 14 if not given]

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, subprocess, sys

import envrc, folders, replay
from envrc import MODEL, check

envrc.CONFIG = "tools:\n  approvalMode: yolo\n"
SHORT = "( sleep 4321 ) & kill $!; wait 2>/dev/null; echo over"
# What each program prints stands in no command, because the screen shows that too.
ASKS = "read -rs -t 1 -p \"$(printf 'Pass%s: ' word)\" x; echo; echo over"
HIDES = r"stty -echo; printf 'PIN %s the token\n' for; sleep 0.4; stty echo; exit 1"
ENDS = "session finished"
SECOND = "BRAVO is the second message and must not vanish"
NAMED = ("Some keys were not taken", "What you typed went to the program")
# Made up. No four letters of it may stand in an ordinary word: "authors" would look like a leak.
PASSWORD = "zqx-zqx-zqx-zqx"


def session(work, program, name, command, late=300):
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    second = [{**replay.said("Second."), "delayMs": 200, "when": ["BRAVO", *quiet]} for _ in range(3)]
    first = [{**replay.tool(("bash", {"command": command, "pty": True})), "delayMs": 900, "when": ["ALPHA", *quiet]}, {**replay.said("ENDED"), "delayMs": 700, "when": ["ALPHA", *quiet]}]
    beside = [{**replay.said("A title"), "delayMs": late} for _ in range(4)]
    s = folders.Omb(work, program, name, [*second, *first, *replay.JUDGED, *replay.JUDGED, *beside], size=(44, 130))
    s.start(MODEL)
    s.wait(envrc.scenarios.READY)
    s.pump(0.6)
    s.send("ALPHA, run the command")
    s.pump(0.65)
    s.send("\r")
    return s


def message(work, program, k):
    gap = 0.7 + k * 0.12
    s = session(work, program, f"message{k}", SHORT, 300 + k * 170 % 2500)
    try:
        s.pump(gap)
        s.send(SECOND)
        s.pump(0.65)
        s.send("\r")
        told = lambda: any(t in s.words() for t in NAMED)
        s.until(lambda: SECOND in s.log() or told(), 15)
        reached = SECOND in s.log()
        if not reached:
            # The word must outlive the console.
            s.pump(1.5)
        check(f"a message after {gap:.2f} s {'reaches the model' if reached else 'is named as not taken'}", reached or told(), s.text())
        return reached
    finally:
        s.close()


def quiet(work, program):
    s = session(work, program, "quiet", "printf 'ov%s\\n' er")
    try:
        # Whatever keeps the keys from the message box keeps the console on the screen for half a second.
        check("the console of a program that asks for nothing goes at once", not s.until(lambda: ENDS in s.words(), 5) and "over" in s.words(), s.text())
    finally:
        s.close()


def password(work, program, name, command, question, wait):
    s = session(work, program, name, command)
    parts = [PASSWORD[i:i + 4] for i in range(len(PASSWORD) - 3)]
    seen = []
    try:
        check(f"{name}: the program asks", s.until(lambda: question in s.words(), 20), s.text())
        s.pump(wait)
        for c in PASSWORD:
            s.send(c)
            s.pump(0.1)
            seen += [p for p in parts if p in s.words()]
        s.send("\r")
        s.pump(2)
        check(f"{name}: the line about keys stays", NAMED[0] in s.words(), s.text())
        seen += [p for p in parts if p in s.words() or p in s.log()]
        for base, _, names in os.walk(s.dir + "/h"):
            for path in (os.path.join(base, n) for n in names):
                if os.path.isfile(path):
                    with open(path, "rb") as f:
                        data = f.read()
                    seen += [f"{p} in {path}" for p in parts if p.encode() in data]
        check(f"{name}: no part of what was typed is anywhere", not seen, seen)
    finally:
        s.close()


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:3])
    replay.WORK, replay.OMP = work, program
    moments = int(sys.argv[3]) if len(sys.argv) == 4 else 14
    # A busy host shifts the moments.
    busy = subprocess.Popen(["sh", "-c", "while :; do :; done"])
    try:
        reached = sum(message(work, program, k) for k in range(moments))
    finally:
        busy.kill()
    print(f"{reached} of {moments} messages reached the model")
    quiet(work, program)
    password(work, program, "password", ASKS, "Password:", 0)
    # The first key comes after the end.
    password(work, program, "pin", HIDES, "PIN for the token", 0.45)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
