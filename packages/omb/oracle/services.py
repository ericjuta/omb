"""Checks named services with a built omb: its own daemon, `bash` with a name, `omb ps`, and what stays afterwards.

    python3 services.py <empty scratch directory> <omb program>

It starts itself again with `scripts/offline`. Each check has a home of its own, and only processes with that home are
ended at the end. `replay.py` compares what the model sees with omp.
"""
import json, os, re, subprocess, sys, time

import replay

failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name)
    if not ok:
        failed.append(name)
        print("   ", repr(seen)[:1500])


def env_of(d):
    h = d + "/h"
    return {"PATH": os.environ["PATH"], "HOME": h, "XDG_CONFIG_HOME": h + "/c", "XDG_DATA_HOME": h + "/d", "XDG_STATE_HOME": h + "/s", "XDG_CACHE_HOME": h + "/x", "TMPDIR": d + "/tmp", "TERM": "dumb"}


def session(d, calls, args=(), files=None):
    """A print session whose model makes these calls, one after the other. Answers what each call said."""
    script = [replay.tool(("bash", c) if isinstance(c, dict) else c) for c in calls] + [replay.done]
    r = replay.run(d, OMB, script, ["-p", *replay.M, "--tools", "read,write,bash,wait", *args, "Go"], files)
    said = []
    last = r["requests"][-1]["body"]["messages"] if r["requests"] else []
    for m in last:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                said.append("".join(x.get("text", "") for x in b["content"]) if isinstance(b["content"], list) else b["content"])
    return said, r


def ps(d, *words):
    p = subprocess.run([OMB, "ps", *words], cwd=d + "/w", env=env_of(d), stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
    return p.returncode, p.stdout, p.stderr


def processes(d):
    """Pid and command of all that runs with this home, without ending it."""
    found = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/environ", "rb") as f:
                own = ("HOME=" + d + "/h").encode() in f.read().split(b"\0")
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                command = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
        except OSError:
            continue
        if own and command:
            found.append((int(pid), command))
    return found


def until(what, seconds=15):
    end = time.time() + seconds
    while time.time() < end:
        if what():
            return True
        time.sleep(0.2)
    return False


WEB = {"command": "echo listening; /bin/sleep 3000", "name": "web", "ready": {"log": "listening"}}


def stays_and_stops(d):
    said, r = session(d, [WEB])
    check("the session starts it", r["code"] == 0 and said and said[0].startswith("web: ready pid="), (said, r["err"]))
    code, out, err = ps(d)
    check("ps lists it after the session", code == 0 and "web" in out and "ready" in out, (code, out, err))
    code, out, err = ps(d, "logs", "web", "-n", "5")
    check("ps logs", code == 0 and "listening" in out, (code, out, err))
    code, out, err = ps(d, "info", "web", "--json")
    check("ps info --json", code == 0 and json.loads(out)["unit"]["key"] == "web", (code, out, err))
    check("ps refuses an unknown name", ps(d, "stop", "nobody")[0] == 1)
    code, out, err = ps(d, "restart", "web")
    check("ps restart", code == 0 and until(lambda: "ready" in ps(d)[1]), (code, out, err, ps(d)))
    # A service that only a session holds ends 15 seconds after it.
    time.sleep(20)
    code, out, err = ps(d, "info", "web")
    check("a print run leaves its service running", code == 0 and "hold:     persist" in out and any("/bin/sleep 3000" in c for _, c in processes(d)), (code, out, err))
    code, out, err = ps(d, "stop", "web")
    check("ps stop ends the program", code == 0 and until(lambda: not any("/bin/sleep 3000" in c for _, c in processes(d))), (code, out, err, processes(d)))
    check("the daemon ends after its last service", until(lambda: not processes(d), 20), processes(d))
    code, out, err = ps(d)
    check("a list starts no daemon", code == 0 and not processes(d), (out, err, processes(d)))


def nothing_unasked(d):
    said, _ = session(d, [("read", {"path": "proc://"}), {"command": "echo hi"}])
    check("jobs and commands start no daemon", not processes(d), (said, processes(d)))
    run = d + "/h/.omp/run"
    check("no files of a daemon", not any("omb-daemon" in name for name in (os.listdir(run) if os.path.isdir(run) else [])), os.path.isdir(run) and os.listdir(run))


def mode_and_variables(d):
    files = {**replay.config("bash:\n  gitGuard: true\n"), "w/.env": "MARKED=from-the-project\n"}
    show = "env | sort; git stash; echo stash $?; [ -t 1 ] && echo terminal || echo no terminal; echo over"
    calls = [{"command": "git init -q . && git -c user.name=a -c user.email=a@b commit -q --allow-empty -m a; env | sort"}]
    calls += [{"command": show, "name": name, "pty": pty, "ready": {"log": "over"}} for name, pty in (("with", True), ("without", False))]
    calls += [("read", {"path": "proc://with"}), ("read", {"path": "proc://without"})]
    said, r = session(d, calls, files=files)
    if len(said) != 5:
        return check("the calls are answered", False, (said, r["err"]))
    # After the two lines about the service itself.
    names = lambda text: {m.group(1) for m in re.finditer(r"^([A-Za-z_][A-Za-z0-9_]*)=", text, re.M)}
    plain = names(said[0])
    for text, terminal in ((said[3].split("\n", 2)[2], "terminal"), (said[4].split("\n", 2)[2], "no terminal")):
        extra = names(text) - plain - {"TERM", "SHLVL", "_", "PWD", "OLDPWD", "COLUMNS", "LINES"}
        check(terminal + ": no variable that bash withholds", not extra and "from-the-project" not in text and "PATH" in names(text), (extra, text))
        check(terminal + ": as asked for", ("\n" + terminal) in text.replace("\r", ""), text)
        check(terminal + ": the guard judges git", "stash 0" not in text and "over" in text, text)


def after_a_kill(d):
    said, r = session(d, [WEB])
    daemon = [p for p, c in processes(d) if "__omp_worker_daemon" in c]
    if len(daemon) != 1:
        return check("one daemon", False, processes(d))
    os.kill(daemon[0], 9)
    check("the daemon is gone", until(lambda: daemon[0] not in [p for p, _ in processes(d)]))
    code, out, err = ps(d, "--json")
    units = [u for p in json.loads(out)["reports"] for u in p["units"]] if code == 0 else []
    check("the list says so and starts nothing", len(units) == 1 and units[0]["state"] == "exited" and not any("__omp_worker_daemon" in c for _, c in processes(d)), (out, err))
    code, out, err = ps(d, "info", "web")
    check("the next daemon ends what was left", until(lambda: not any("/bin/sleep 3000" in c for _, c in processes(d))), (out, err, processes(d)))


# Counts what it is told until its cleanup is over, and writes that down. A second TERM would also cut the `sleep` short.
CLEANS = """n=0
trap 'n=$((n+1)); echo "TERM $n" >> "$1.log"' TERM
trap 'sleep 2; echo "cleaned after $n" >> "$1.log"' EXIT
/bin/sleep 3000 &
echo up
while [ $n = 0 ]; do sleep 0.05; done
"""


def cleans_up(d):
    # omb's shell runs a script for a bare `bash` itself, and starts a program for a path.
    kinds = [(f"{kind}-{way}", bash, way == "terminal") for kind, bash in (("program", "/bin/bash"), ("script", "bash")) for way in ("pipes", "terminal")]
    calls = [{"command": f"{bash} clean.sh {name}", "name": name, "pty": pty, "ready": {"log": "up"}} for name, bash, pty in kinds]
    said, r = session(d, calls, files={"w/clean.sh": CLEANS})
    check("services with an EXIT trap start", len(said) == len(kinds) and all(s.startswith(name + ": ready pid=") for s, (name, _, _) in zip(said, kinds)), (said, r["err"]))
    for name, _, _ in kinds:
        code, out, err = ps(d, "stop", name)
        # Read at once: the stop must have waited for the trap.
        path = f"{d}/w/{name}.log"
        log = open(path).read() if os.path.exists(path) else None
        check(f"{name}: ps stop sends one TERM and lets the EXIT trap finish", code == 0 and log == "TERM 1\ncleaned after 1\n", (code, out, err, log))
    left = [c for _, c in processes(d) if "__omp_worker_daemon" not in c]
    check("nothing of them is left", not left, left)


def main():
    global OMB
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, OMB = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    end_all, replay.left_of = replay.left_of, lambda home: []
    for story in (stays_and_stops, nothing_unasked, mode_and_variables, after_a_kill, cleans_up):
        d = f"{replay.WORK}/services/{story.__name__}"
        try:
            story(d)
        finally:
            end_all(d + "/h")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
