"""Lets a command of the model end omb with SIGTERM and finish at once, so that its result is there while omb is
already ending. The result must not go to the model: nobody sees the answer, and it costs money. On the screen a program with this error fails about every fifth round. Plays it in a session
that prints and on the screen, with several times between the signal and the end of the command.

    python3 signal_in_command.py <empty scratch directory> <omb program> [<rounds>]
"""
import json, os, shlex, sys

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
# Only signal the harness's direct child. A shell worker can run the same binary as omb.
FIND = """import os, signal, sys, time
program, wait, harness = sys.argv[1], float(sys.argv[2]), int(sys.argv[3])
pid = os.getppid()
while pid > 1 and pid != harness:
    try:
        with open(f"/proc/{pid}/stat") as f:
            parent = int(f.read().rsplit(")", 1)[1].split()[1])
        if parent == harness:
            if os.path.realpath(f"/proc/{pid}/exe") == program:
                os.kill(pid, signal.SIGTERM)
                open("sent", "w").close()
            break
        pid = parent
    except OSError:
        break
time.sleep(wait)
"""
WAITS = ["0", "0.005", "0.02", "0.05"]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, "" if ok else seen, flush=True)
    if not ok:
        failed.append(name)


def went_on(requests):
    """How many requests carry the result of the command."""
    return sum(any(isinstance(m["content"], list) and any(b.get("type") == "tool_result" for b in m["content"]) for m in r["body"].get("messages", [])) for r in requests)


def script(program, wait):
    return [replay.tool(("bash", {"command": f"python3 find.py {shlex.quote(program)} {wait} {os.getpid()}"})), replay.done]


def printed(work, program, wait):
    r = replay.run(work + "/printed", program, script(program, wait), ["-p", *replay.M, "--tools", "bash", "--yolo", "Go"], {"w/find.py": FIND})
    return os.path.exists(r["dir"] + "/w/sent"), r["code"], went_on(r["requests"])


def on_screen(work, program, wait):
    import scenarios, screens
    scenarios.SCENARIOS["signal"] = dict(config="", steps=[], script=script(program, wait), files={"w/find.py": FIND})
    s = screens.Session("omb", program, work, "signal")
    try:
        s.start([*scenarios.M, "--yolo"])
        s.wait(scenarios.READY)
        s.settle()
        s.send("Go")
        s.pump(0.4)
        s.send("\r")
        s.finish(30)
        with open(s.dir + "/log.jsonl") as f:
            requests = [json.loads(line) for line in f]
        return os.path.exists(s.dir + "/w/sent"), s.proc.returncode, went_on(requests)
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    rounds = int(sys.argv[3]) if len(sys.argv) == 4 else 10
    replay.WORK = work
    for name, play in (("in a session that prints", printed), ("on the screen", on_screen)):
        for wait in WAITS:
            runs = [play(work, program, wait) for _ in range(rounds)]
            check(f"{name}, the command ends {wait} s after the signal: omb ends", all(sent and code == 143 for sent, code, _ in runs), runs)
            check(f"{name}, the command ends {wait} s after the signal: nothing more is sent", not any(more for _, _, more in runs), runs)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
