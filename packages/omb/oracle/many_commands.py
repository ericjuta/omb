"""Works on the screen of a built omb beside more running commands than the host has processors: agents of a scripted model run two each.
Blood gives out only as many places to work as there are processors, and what waits must not keep one, or omb does nothing new until a command
ends. So a command of the user, an answer of the model, Escape and the end of omb must each come at once. Then with one command for each agent, which
take the last tasks of omb: the user asks, and the model looks at a picture through another request to a model.

    python3 many_commands.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, signal, sys, time
from pathlib import Path

import replay
from mcp_room import LOOKER, PLAIN, WAITS, Screen, check, ended, failed
from pictures import png
from server_redirects import Listener

AGENTS = 8
WHO = [f"Pair{chr(ord('A') + i)}" for i in range(AGENTS)]
# In seconds. The first is meant for a person who waits; the end has all commands to stop, which may take their own second.
AT_ONCE, END = 1.0, 5.0


def script(each):
    """`each`: how many commands every agent runs."""
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda word, step: {**step, "when": [word, "FIRST", *quiet]}
    # The question about the picture is a request of its own, without the conversation.
    out = [{**replay.said("It shows zebra-red."), "when": ["Which color is it", "!FIRST"]},
           top("SECOND", replay.said("The model has answered.")),
           top("THIRD", replay.tool(("read", {"path": "red.png?q=Which color is it"}))), top("THIRD", replay.said("The model has looked."))]
    out += [top("FIRST", replay.spawn(*[{"name": who, "agent": "looker", "task": f"{who}: look."} for who in WHO])), *[top("FIRST", replay.said("Noted.")) for _ in range(3 * AGENTS)]]
    for who in WHO:
        of = lambda step, *more: {**step, "when": [who + ":", "!FIRST", *quiet, *more]}
        out += [of(replay.said(f"{who} saw it."), "tool_result"),
                of(replay.tool(*[("bash", {"command": f"touch begun.{who}{i}; until [ -e go ]; do sleep 0.1; done"}) for i in range(each)]))]
    return [*out, *replay.JUDGED, *replay.JUDGED, *[{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(3 * AGENTS)], replay.said("Beside.")]


def timed(name, screen, what, limit=AT_ONCE):
    begun = time.time()
    there = screen.until(what, 30)
    took = time.time() - begun
    check(f"{name}: {took:.1f} s", there and took <= limit, screen.text()[-1500:])


def busy(work, program, scene, each=2):
    """A screen beside agents that have begun all commands that they can."""
    screen = Screen(work, program, scene, script(each), PLAIN)
    with open(screen.s.dir + "/w/red.png", "wb") as f:
        f.write(png((255, 0, 0)))
    screen.type("FIRST, please")
    wanted = (os.cpu_count() or 1) + 2 if each > 1 else AGENTS
    there = screen.until(lambda: len(screen.begun()) >= min(wanted, each * AGENTS), 30)
    seen = -1
    while seen != len(screen.begun()):
        seen = len(screen.begun())
        screen.s.pump(3)
    check(f"{scene}: {seen} commands run at once, on {os.cpu_count()} processors", there, screen.text()[-1500:])
    screen.s.settle()
    return screen


def workers(screen):
    """Shell workers that the tested omb started, including those started by its other threads."""
    found = set()
    for thread in Path(f"/proc/{screen.s.proc.pid}/task").glob("[0-9]*"):
        try:
            children = (thread / "children").read_text().split()
        except OSError:
            continue
        for pid in children:
            try:
                if Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")[1:2] == [b"__omp_worker_shell_room"]:
                    found.add(pid)
            except OSError:
                continue
    return found


def one_after_the_other(work, program):
    there, screen = Listener(only="nothing"), busy(work, program, "beside")
    try:
        screen.type("!echo $((40 + 2)) of the user")
        timed("a command of the user runs", screen, lambda: "42 of the user" in screen.text())
        screen.s.settle()
        screen.type("SECOND, please")
        timed("the model answers", screen, lambda: "The model has answered." in screen.text())
        screen.s.settle()
        # The reply text can arrive before the turn pauses. Escape still belongs to a live turn.
        check("the model turn has ended or is waiting only for background work", screen.until(
            lambda: "Waiting for background work" in screen.text() or "Working…" not in screen.text(), 10), screen.text())
        screen.type("!touch user-stop; sleep 77")
        check("the user's command starts", screen.until(lambda: Path(screen.s.dir, "w/user-stop").exists(), 5), screen.text())
        screen.s.send("\x1b")
        timed("Escape stops a command of the user", screen, lambda: "ancelled" in screen.text(), 2.0)
        screen.s.settle()
        screen.type(f"/mcp add late --scope user --url {there.origin}/late")
        if screen.until(lambda: WAITS in screen.text() or 'Added server "late"' in screen.text(), 30) and WAITS in screen.text():
            screen.s.settle()
            screen.s.send("\x1b")
            timed("Escape ends the wait of /mcp add", screen, lambda: "you ended the wait" in screen.text())
            screen.s.settle()
        screen.type("!touch user-exit; sleep 78")
        check("the user has a running command at /exit", screen.until(lambda: Path(screen.s.dir, "w/user-exit").exists(), 5), screen.text())
        started_workers = workers(screen)
        begun = time.time()
        screen.type("/exit")
        ended("/exit", screen, 0)
        check(f"/exit: {time.time() - begun:.1f} s", time.time() - begun <= END)
        left = [pid for pid in started_workers if Path(f"/proc/{pid}").exists()]
        check("/exit reaps the shell workers", not left, left)
        ended_text = "\n".join(screen.s.out)
        check("/exit restores the terminal", "line settings as before" in ended_text and "modes left on: none" in ended_text, ended_text[:1500])
    finally:
        screen.close()
        there.close()


def asked_by_a_tool(work, program):
    screen = busy(work, program, "one_each", 1)
    try:
        screen.type("SECOND, please")
        timed("beside eight agents with a command each the model answers", screen, lambda: "The model has answered." in screen.text())
        screen.s.settle()
        screen.type("THIRD, please")
        timed("and a tool asks a model about a picture", screen, lambda: "The model has looked." in screen.text(), 2 * AT_ONCE)
        told = [b for b in screen.requests() if "FIRST" in b and "zebra-red" in b]
        check("the answer about the picture reaches the conversation", told, screen.text()[-1500:])
        screen.s.settle()
        Path(screen.s.dir, "w/go").write_text("")
        check("the turn settles after the agents' last replies", screen.until(
            lambda: all(f"{who} saw it." in "\n".join(screen.requests()) for who in WHO)
            and "Working…" not in screen.text() and "Waiting for background work" not in screen.text(), 10), screen.text())
        screen.type("/exit")
        ended("one_each, /exit", screen, 0)
    finally:
        screen.close()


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
    asked_by_a_tool(work, program)
    signalled(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
