"""Plays the trial engine `embedded-process` with a built omb and a scripted model: each shell in a process of its own.

    python3 shell_room.py <empty scratch directory> <omb program>

One session in `-p` sets a variable and reads it in the next command, runs a git command, which the shell asks omb
about, and leaves a plain background child, a child detached with `setsid` and a `nohup` job. Then a command kills
the shell's process with `KILL`. The command fails and says so. The plain child ends, but the detached children go on.
A second session leaves a `setsid` child and ends well: that child also goes on. The replay helper records and kills
all surviving children after each session. A third one, with
`embedded`, runs the same three commands as one with `embedded-process`, and both times are printed, with the memory
of a shell's process.

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import os, subprocess, sys, time

import replay
import envrc
from envrc import check


def bash(command):
    return replay.tool(("bash", {"command": command}))


def run(work, program, name, steps, engine="embedded-process"):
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


def killed(work, program):
    r = run(work, program, "killed", [
        bash("x=1"),
        bash('echo "x is $x"'),
        bash("git status --short; git log --oneline | wc -l"),
        bash("sleep 1001 & setsid sleep 1002 & nohup sleep 1003 >/dev/null 2>&1 & echo started"),
        bash("sh -c 'kill -9 $PPID'; sleep 5"),
    ])
    said = results(r)
    check("the run ends", r["code"] == 0, r["err"])
    check("the shell keeps a variable", len(said) > 1 and "x is 1" in said[1], said)
    check("a git command runs, judged by omb", len(said) > 2 and said[2].strip().endswith("1"), said)
    check("a shell whose process is killed fails its command and says so", len(said) > 4 and "The shell is gone, because its process ended: it was killed by signal KILL" in said[4], said)
    # replay.run records survivors, then kills them through replay.left_of.
    left = r["left"]
    started = len(said) > 3 and "started" in said[3]
    check("the plain background child ends with the killed worker", started and not any("sleep 1001" in c for c in left), [said, left])
    check("the setsid child survives the worker KILL", started and any("sleep 1002" in c for c in left), [said, left])
    check("the nohup job goes on", any("sleep 1003" in c for c in left), left)


def ended_well(work, program):
    r = run(work, program, "ended_well", [bash("setsid sleep 1004 & echo started")])
    # This survivor is also recorded and killed by replay.left_of.
    check("the setsid child survives a shell that ended well", any("sleep 1004" in c for c in r["left"]), r["left"])


def measured(work, program):
    steps = [bash("x=1"), bash('echo "$x"'), bash("sh -c 'ps -o rss= -p $PPID'")]
    own = run(work, program, "time_embedded", steps, "embedded")
    far = run(work, program, "time_process", steps, "embedded-process")
    said = results(far)
    rss = said[2].strip() if len(said) > 2 else "?"
    print(f"three commands: embedded {own['seconds']:.2f} s, embedded-process {far['seconds']:.2f} s; memory of a shell's process {rss} KiB", flush=True)
    check("both engines run the commands", len(results(own)) == 3 and len(said) == 3, [results(own), said])


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK = work
    killed(work, program)
    ended_well(work, program)
    measured(work, program)
    print(f"{len(envrc.failed)} failed" if envrc.failed else "all ok")
    raise SystemExit(1 if envrc.failed else 0)


if __name__ == "__main__":
    main()
