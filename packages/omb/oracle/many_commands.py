"""Works on the screen of a built omb beside more running commands than the host has processors: agents of a scripted model run two each.
Blood gives out only as many places to work as there are processors, and what waits must not keep one, or omb does nothing new until a command
ends. So a command of the user, an answer of the model, Escape and the end of omb must each come at once.

    python3 many_commands.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, signal, sys, time

import replay
from mcp_room import LOOKER, PLAIN, WAITS, Screen, check, ended, failed
from server_redirects import Listener

AGENTS = 8
WHO = [f"Pair{chr(ord('A') + i)}" for i in range(AGENTS)]
# In seconds. The first is meant for a person who waits; the end has all commands to stop, which may take their own second.
AT_ONCE, END = 1.0, 5.0


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda word, step: {**step, "when": [word, "FIRST", *quiet]}
    out = [top("SECOND", replay.said("The model has answered."))]
    out += [top("FIRST", replay.spawn(*[{"name": who, "agent": "looker", "task": f"{who}: look."} for who in WHO])), *[top("FIRST", replay.said("Noted.")) for _ in range(3 * AGENTS)]]
    for who in WHO:
        of = lambda step, *more: {**step, "when": [who + ":", "!FIRST", *quiet, *more]}
        out += [of(replay.said(f"{who} saw it."), "tool_result"),
                of(replay.tool(*[("bash", {"command": f"touch begun.{who}{i}; until [ -e go ]; do sleep 0.1; done"}) for i in (1, 2)]))]
    return [*out, *replay.JUDGED, *replay.JUDGED, *[{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(3 * AGENTS)], replay.said("Beside.")]


def timed(name, screen, what, limit=AT_ONCE):
    begun = time.time()
    there = screen.until(what, 30)
    took = time.time() - begun
    check(f"{name}: {took:.1f} s", there and took <= limit, screen.text()[-1500:])


def busy(work, program, scene):
    """A screen beside agents that have begun all commands that they can."""
    screen = Screen(work, program, scene, script(), PLAIN)
    screen.type("FIRST, please")
    wanted = (os.cpu_count() or 1) + 2
    there = screen.until(lambda: len(screen.begun()) >= min(wanted, 2 * AGENTS), 30)
    seen = -1
    while seen != len(screen.begun()):
        seen = len(screen.begun())
        screen.s.pump(3)
    check(f"{scene}: {seen} commands run at once, more than the {os.cpu_count()} processors", there, screen.text()[-1500:])
    screen.s.settle()
    return screen


def one_after_the_other(work, program):
    there, screen = Listener(only="nothing"), busy(work, program, "beside")
    try:
        screen.type("!echo $((40 + 2)) of the user")
        timed("a command of the user runs", screen, lambda: "42 of the user" in screen.text())
        screen.s.settle()
        screen.type("SECOND, please")
        timed("the model answers", screen, lambda: "The model has answered." in screen.text())
        screen.s.settle()
        screen.type("!sleep 77")
        screen.s.pump(1)
        screen.s.settle()
        screen.s.send("\x1b")
        timed("Escape stops a command of the user", screen, lambda: "ancelled" in screen.text())
        screen.s.settle()
        screen.type(f"/mcp add late --scope user --url {there.origin}/late")
        if screen.until(lambda: WAITS in screen.text() or 'Added server "late"' in screen.text(), 30) and WAITS in screen.text():
            screen.s.settle()
            screen.s.send("\x1b")
            timed("Escape ends the wait of /mcp add", screen, lambda: "you ended the wait" in screen.text())
            screen.s.settle()
        begun = time.time()
        screen.type("/exit")
        ended("/exit", screen, 0)
        check(f"/exit: {time.time() - begun:.1f} s", time.time() - begun <= END)
    finally:
        screen.close()
        there.close()


def signalled(work, program):
    screen = busy(work, program, "signalled")
    try:
        begun = time.time()
        os.kill(screen.s.proc.pid, signal.SIGTERM)
        ended("SIGTERM", screen, 143)
        check(f"SIGTERM: {time.time() - begun:.1f} s", time.time() - begun <= END)
    finally:
        screen.close()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    one_after_the_other(work, program)
    signalled(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
