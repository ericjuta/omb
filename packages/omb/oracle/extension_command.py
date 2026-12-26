"""Runs a command of an extension on the screen of a built omb, while the agent rests and while it works, and looks when
what it does and says arrives. While nobody types and no turn runs, nothing else wakes the task that talks to the
extensions, so an order that does not wake it lies there until the next turn.

    python3 extension_command.py <empty scratch directory> <omb program>
"""
import os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
# `ran` is written by the command itself, `later` by a timer that it leaves behind.
EXTENSION = """import { appendFileSync } from 'node:fs';
export default pi => {
  pi.registerCommand('hello', { description: 'Says hello', handler: async (args, ctx) => {
    appendFileSync(ctx.cwd + '/ran', args + ';');
    ctx.ui.notify('Hello ' + args);
    ctx.ui.setStatus('hello', 'Status ' + args);
    setTimeout(() => ctx.ui.notify('Later ' + args), 2000);
  } });
};
"""
# Everything must be there within this time of the moment at which it can be. A turn would come much later.
SOON = 1.5
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, "" if ok else seen, flush=True)
    if not ok:
        failed.append(name)


def run(s, word, seconds):
    """Types the command and says after how many seconds each of its effects was seen."""
    s.send("/hello " + word)
    s.pump(0.5)
    s.send("\r")
    began, seen = time.time(), {}
    while time.time() - began < seconds and len(seen) < 4:
        s.pump(0.05)
        text = "\n".join(s.term.past()) + "\n" + s.term.text()
        try:
            with open(s.dir + "/w/ran") as f:
                ran = f.read()
        except FileNotFoundError:
            ran = ""
        for name, there in (("runs", word + ";" in ran), ("notify", "Hello " + word in text), ("setStatus", "Status " + word in text), ("a line two seconds later", "Later " + word in text)):
            if there and name not in seen:
                seen[name] = round(time.time() - began, 2)
    return seen


def look(when, seen):
    for name in ("runs", "notify", "setStatus"):
        check(f"{when}: {name}", seen.get(name, 99) <= SOON, seen)
    check(f"{when}: a line two seconds later", seen.get("a line two seconds later", 99) <= 2 + SOON, seen)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    import scenarios, screens
    work, program = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    scenarios.SCENARIOS["extension_command"] = dict(config="", steps=[], script=[replay.tool(("bash", {"command": "sleep 8; touch slept"})), replay.done], files={"h/.omp/agent/extensions/hello.ts": EXTENSION})
    s = screens.Session("omb", program, work, "extension_command")
    try:
        s.start([*scenarios.M, "--yolo"])
        s.wait(scenarios.READY)
        s.settle()
        look("while the agent rests", run(s, "one", 6))
        look("a second time", run(s, "two", 6))
        s.send("Go")
        s.pump(0.5)
        s.send("\r")
        s.pump(2)
        seen = run(s, "three", 5)
        look("while the agent works", seen)
        check("the agent was still at work", not os.path.exists(s.dir + "/w/slept"))
        for _ in range(200):
            if os.path.exists(s.dir + "/w/slept"):
                break
            s.pump(0.1)
        s.settle()
        look("after a turn", run(s, "four", 6))
        s.send("/quit")
        s.pump(0.5)
        began = time.time()
        s.send("\r")
        while s.proc.poll() is None and time.time() - began < 15:
            s.pump(0.05)
        check("omb ends, and at once", s.proc.returncode == 0 and time.time() - began < 5, (s.proc.returncode, round(time.time() - began, 1)))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
