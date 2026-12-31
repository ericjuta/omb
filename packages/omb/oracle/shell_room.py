"""Checks the engine `embedded-process` with a built omb and a scripted model: each shell in a process of its own.

    python3 shell_room.py <empty scratch directory> <omb program>

One session in `-p` sets a variable and reads it in the next command, runs a git command, which the shell asks omb
about, and leaves a plain background child, a child detached with `setsid` and a `nohup` job. Then a command kills
the shell's process with `KILL`. The command fails and says so. The plain child ends, but the detached children go on.
A second session leaves a `setsid` child and ends well: that child also goes on. The replay helper records and kills
all surviving children after each session. A third one, with
`embedded`, runs the same three commands as one with `embedded-process`, and both times are printed, with the memory
of a shell's process. A fourth session uses no engine setting and checks that a new worker replaces a killed worker.

Two more use no engine setting either. In one, `kill` ends a subshell by `$!` and a pipeline by `%1`, which must leave
no program running, and what goes into `>(tee log)` must all be in the file. The other is on the screen, as only a
session with a user tells its model what commands left running: of a program behind `&` once, of a named service never.

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path

import replay
import envrc
from envrc import check

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")


def bash(command):
    return replay.tool(("bash", {"command": command}))


def run(work, program, name, steps, engine="embedded-process"):
    if engine is None:
        os.environ.pop("OMB_SHELL_ENGINE", None)
    else:
        os.environ["OMB_SHELL_ENGINE"] = engine
    files = {"w/a.txt": "one\n"}

    def repository(d):
        for c in (["init", "-q"], ["add", "a.txt"], ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "one"]):
            subprocess.run(["git", "-C", d + "/w", *c], check=True, capture_output=True)

    began = time.monotonic()
    r = replay.run(work + "/" + name, program, [*steps, replay.done], ["-p", *replay.M, "--tools", "bash", "START"], files, prepare=repository)
    r["seconds"] = time.monotonic() - began
    return r


def results(r):
    """The texts of the tool results that the model got, in their order: those of the request with the most of them, as
    other requests, such as a title's, have none."""
    best = []
    for request in r["requests"]:
        body = request.get("body")
        seen = []
        for m in body.get("messages", []) if isinstance(body, dict) else []:
            for block in m.get("content") if isinstance(m.get("content"), list) else []:
                if block.get("type") == "tool_result":
                    content = block.get("content")
                    seen.append(content if isinstance(content, str) else "".join(c.get("text", "") for c in content or []))
        if len(seen) > len(best):
            best = seen
    return best


# Read the selector from the command's parent. Do not signal it unless it is the shell worker.
WORKER = r'''pid=$PPID; word=$(tr "\000" "\n" </proc/$pid/cmdline | sed -n "2p"); test "$word" = __omp_worker_shell_room'''
WORKER_LOST = "it was killed by signal KILL. Shell state was lost. The next command starts a new worker."


def killed(work, program):
    r = run(work, program, "killed", [
        bash("x=1"),
        bash('echo "x is $x"'),
        bash("git status --short; git log --oneline | wc -l"),
        bash("/bin/sleep 1001 & setsid /bin/sleep 1002 & nohup /bin/sleep 1003 >/dev/null 2>&1 & echo started"),
        bash(f"sh -c '{WORKER} && kill -KILL \"$pid\"'; sleep 5"),
    ])
    said = results(r)
    check("the run ends", r["code"] == 0, r["err"])
    check("the shell keeps a variable", len(said) > 1 and "x is 1" in said[1], said)
    check("a git command runs, judged by omb", len(said) > 2 and said[2].strip().endswith("1"), said)
    check("a shell whose process is killed fails its command and says so", len(said) > 4 and "The shell is gone, because its process ended: it was killed by signal KILL" in said[4], said)
    # replay.run records survivors, then kills them through replay.left_of.
    left = r["left"]
    started = len(said) > 3 and "started" in said[3]
    check("the plain background child ends with the killed worker", started and not any("/bin/sleep 1001" in c for c in left), [said, left])
    check("the setsid child survives the worker KILL", started and any("/bin/sleep 1002" in c for c in left), [said, left])
    check("the nohup job goes on", any("/bin/sleep 1003" in c for c in left), left)


def ended_well(work, program):
    r = run(work, program, "ended_well", [bash("setsid /bin/sleep 1004 & echo started")])
    # This survivor is also recorded and killed by replay.left_of.
    check("the setsid child survives a shell that ended well", any("/bin/sleep 1004" in c for c in r["left"]), r["left"])


def measured(work, program):
    steps = [bash("x=1"), bash('echo "$x"'), bash("sh -c 'ps -o rss= -p $PPID'")]
    own = run(work, program, "time_embedded", steps, "embedded")
    far = run(work, program, "time_process", steps, "embedded-process")
    said = results(far)
    rss = said[2].strip() if len(said) > 2 else "?"
    print(f"three commands: embedded {own['seconds']:.2f} s, embedded-process {far['seconds']:.2f} s; memory of a shell's process {rss} KiB", flush=True)
    check("both engines run the commands", len(results(own)) == 3 and len(said) == 3, [results(own), said])


def restarted(work, program):
    identify = f"sh -c '{WORKER} && echo worker=$pid'"
    r = run(work, program, "default_restarts", [
        bash("x=kept; " + identify),
        bash(f"echo ran >> once; sh -c '{WORKER} && kill -KILL \"$pid\"'; sleep 5"),
        bash('printf "state=%s\n" "${x-unset}"; ' + identify),
    ], engine=None)
    said = results(r)
    before = re.search(r"\bworker=([1-9][0-9]*)\b", said[0]) if said else None
    after = re.search(r"\bworker=([1-9][0-9]*)\b", said[2]) if len(said) > 2 else None
    check("the default launches a separate shell worker", before is not None, [said, r["err"]])
    check("the failed command reports the lost state and what happens next", len(said) > 1 and WORKER_LOST in said[1], said)
    check("the next command gets a new worker with fresh state", r["code"] == 0 and before and after and before[1] != after[1] and "state=unset" in said[2], said)
    once = Path(r["dir"], "w", "once")
    check("the failed command did not run again", once.is_file() and once.read_text() == "ran\n", said)


def ended_jobs(work, program):
    # The reader begins once the shell that wrote to it is gone.
    late = "/bin/sleep 0.3; tee {0} >/dev/null; : > {0}.read"
    r = run(work, program, "ended_jobs", [
        bash("/bin/sleep 3011 | cat & /bin/sleep 0.5; kill %1 && echo asked; wait"),
        bash('( /bin/sleep 3012 ) & /bin/sleep 0.5; kill $! && echo asked; wait $!; echo "status $?"'),
        # Before the program has begun. In a new shell, as the first job of this one may still have the number 1.
        bash("bash -c '/bin/sleep 3013 | cat & kill %1 && echo asked; wait'"),
        bash("( /bin/sleep 3014 ) & kill $! && echo asked"),
        bash("echo x > >(tee plain)"),
        bash(f"( seq 300 > >({late.format('subshell')}) )"),
        bash(f"{{ seq 300 > >({late.format('job')}); }} & wait $!"),
        bash("for i in $(seq 100); do [ -s plain ] && [ -e subshell.read ] && [ -e job.read ] && break; /bin/sleep 0.05; done"),
    ], engine=None)
    said = results(r)
    check("kill finds a pipeline by %1 and a subshell by $!", r["code"] == 0 and len(said) == 8 and all("asked" in s for s in said[:4]) and "status 143" in said[1], [said, r["err"]])
    check("no program of an ended job is left", not any("/bin/sleep 301" in c for c in r["left"]), r["left"])
    kept = {name: path.read_text() if (path := Path(r["dir"], "w", name)).is_file() else None for name in ("plain", "subshell", "job")}
    lines = "".join(f"{i}\n" for i in range(1, 301))
    check("a reader behind >( .. ) gets all lines", kept == {"plain": "x\n", "subshell": lines, "job": lines}, kept)


def told_once(work, program):
    import scenarios, screens
    service = {"command": "echo listening; /bin/sleep 3022", "name": "web", "ready": {"log": "listening"}}
    scenarios.SCENARIOS["leftovers"] = dict(steps=[], size=(44, 120), script=[
        bash("/bin/sleep 3021 >/dev/null 2>&1 & echo started"), replay.tool(("bash", service)), replay.said("Both run."), replay.said("I know of it."),
        replay.said("Second answer."), replay.said("Told again."),
        *[{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(8)],
    ])
    s = screens.Session("omb", program, work, "leftovers")

    def shows(words, seconds=40):
        end = time.time() + seconds
        while words not in s.term.text() and time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
        return words in s.term.text()

    def prompt(words):
        s.settle()
        s.send(words)
        s.pump(0.5)
        s.send("\r")

    def asked():
        with open(s.dir + "/log.jsonl") as f:
            bodies = [json.loads(line)["body"] for line in f]
        return [b["messages"] for b in bodies if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]

    def told():
        """All that the last request says about programs that were left running."""
        blocks = [b for m in asked()[-1] for b in (m["content"] if isinstance(m["content"], list) else [{"text": m["content"]}])]
        return [b["text"] for b in blocks if "unregistered background process" in b.get("text", "")]

    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--yolo"])
        s.wait(scenarios.READY)
        prompt("Start both")
        check("the model hears of what a command left running, and answers", shows("I know of it."), s.term.text())
        running = [c for _, c in screens.processes("HOME=" + s.dir + "/h")]
        both = all(any(f"/bin/sleep {n}" in c for c in running) for n in (3021, 3022))
        check("of the program behind &, and not of the service", both and len(told()) == 1 and "/bin/sleep 3021" in told()[0] and "3022" not in told()[0], [running, asked()[-1]])
        prompt("Go on")
        shows("Second answer.")
        s.settle()
        s.pump(2)
        check("and only once", len(asked()) == 5 and len(told()) == 1, [len(asked()), told(), s.term.text()])
    finally:
        s.server.terminate()
        s.server.wait()
        # omb itself, its daemon, the program and the service.
        replay.left_of(s.dir + "/h")
        if hasattr(s, "proc"):
            s.proc.wait()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK = work
    killed(work, program)
    ended_well(work, program)
    measured(work, program)
    restarted(work, program)
    ended_jobs(work, program)
    told_once(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
