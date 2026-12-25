"""Two omb that start at the same moment in a home that no omb has used yet, and two that save different settings at the
same moment. Neither may fail, find a database locked, or lose what the other has written.

    python3 two_at_once.py <empty scratch directory> <omb program> [rounds, 20 if not given]

How long a change takes to reach the file is only told: that is up to the disk. What is not there after both omb have ended is LOST.
The folder of a round that fails stays, the others are deleted.
"""
import glob, json, os, re, shutil, sqlite3, subprocess, sys, threading, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
LOCKED = re.compile(r"database is locked|SQLITE_BUSY|database is busy|malformed|not a database|Prompts are missing in the history|Prompt history (read|write) failed", re.I)
FAILED = []
CHANGES = ("colorBlindMode: true", "cacheMissMarker: true")
# How long each change took to reach the file. A busy disk alone can make it seconds.
TIMES = []
CONFIG = "memory:\n  backend: hindsight\nhindsight:\n  bankId: kept\n"


def databases(home):
    """What is wrong with the databases and in the logs of this home."""
    wrong = []
    for path in glob.glob(home + "/**/*", recursive=True, include_hidden=True):
        if path.endswith(".db"):
            try:
                with sqlite3.connect(path, timeout=10) as db:
                    found = db.execute("PRAGMA integrity_check").fetchall()
                if found != [("ok",)]:
                    wrong.append(f"{os.path.basename(path)}: {found[:2]}")
            except sqlite3.Error as e:
                wrong.append(f"{os.path.basename(path)}: {e}")
        elif ".log" in os.path.basename(path) and os.path.isfile(path):
            with open(path, errors="replace") as f:
                wrong += [f"{os.path.basename(path)}: {line.strip()[:300]}" for line in f if LOCKED.search(line)][:3]
        elif re.search(r"\.(corrupt|damaged|broken)|recovered", os.path.basename(path)):
            wrong.append("set aside: " + os.path.relpath(path, home))
    return wrong


def prints(d, omb):
    """Two print runs. Each has a model of its own, so that nothing but the home is shared."""
    replay.fresh(d, {})
    home, runs, wrong = d + "/h", [], []
    shutil.rmtree(home + "/.omp")
    for name in "ab":
        with open(f"{d}/script-{name}.json", "w") as f:
            json.dump([replay.done], f)
        open(f"{d}/log-{name}.jsonl", "w").close()
        model = subprocess.Popen(["bun", "--no-install", replay.HERE + "/server.ts", f"{d}/script-{name}.json", f"{d}/log-{name}.jsonl"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        runs.append([name, model, model.stdout.readline().strip(), None])
    gate = threading.Barrier(2)

    def go(r):
        env = {
            "PATH": os.environ["PATH"], "HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x", "TMPDIR": d + "/tmp",
            "ANTHROPIC_BASE_URL": "http://127.0.0.1:" + r[2], "ANTHROPIC_API_KEY": "test-key", "HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "NO_PROXY": "127.0.0.1",
            "AWS_EC2_METADATA_DISABLED": "true", "LANG": "C.UTF-8", "TZ": "UTC",
        }
        gate.wait()
        try:
            r[3] = subprocess.run([omb, "-p", "--model", "anthropic/claude-sonnet-4-5", "Hello from " + r[0]], cwd=d + "/w", env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=90)
        except subprocess.TimeoutExpired:
            r[3] = subprocess.CompletedProcess([], -1, "", "did not end in 90 seconds")

    try:
        threads = [threading.Thread(target=go, args=(r,)) for r in runs]
        [t.start() for t in threads]
        [t.join() for t in threads]
    finally:
        for r in runs:
            r[1].terminate()
            r[1].wait()
    for name, _, _, p in runs:
        if p.returncode != 0 or p.stdout.strip() != "Done." or LOCKED.search(p.stderr):
            wrong.append(f"{name}: exit {p.returncode}, said {p.stdout.strip()[:80]!r}, {p.stderr.strip()[:400]!r}")
    said = ""
    for path in glob.glob(home + "/**/sessions/**/*.jsonl", recursive=True, include_hidden=True):
        with open(path) as f:
            said += f.read()
    wrong += [f"no session of {name}" for name in "ab" if "Hello from " + name not in said]
    replay.left_of(home)
    return wrong + databases(home)


def saved(home):
    with open(home + "/.omp/agent/config.yml") as f:
        return f.read()


def settings(d, omb):
    """Two screens. Each turns on another setting, with an Enter at the same moment."""
    import scenarios, screens
    shutil.rmtree(d, ignore_errors=True)
    base = dict(args=scenarios.M, script=[scenarios.done], config=CONFIG, steps=[])
    scenarios.SCENARIOS["one"] = base
    home = f"{d}/omb/one/h"
    scenarios.SCENARIOS["two"] = {**base, "env": {"HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x"}}
    one, two = [screens.Session("omb", omb, d, name) for name in ("one", "two")]
    both = (one, two)
    wrong = []
    try:
        for s in both:
            s.start(scenarios.M)

        def each(do):
            threads = [threading.Thread(target=do, args=(s,)) for s in both]
            [t.start() for t in threads]
            [t.join() for t in threads]

        def prepare(s):
            s.wait(scenarios.READY)
            s.settle()
            s.send("/settings")
            s.pump(0.4)
            s.send("\r")
            s.wait("Type to search")
            s.pump(0.5)
            s.send("color-blind mode" if s is one else "cache miss marker")
            s.wait("1 match")
            s.snap("before Enter")

        each(prepare)
        for s in both:
            s.send("\r")
        began, times = time.time(), {}
        while len(times) < len(CHANGES) and time.time() - began < 15:
            for s in both:
                s.pump(0.01)
            text = saved(home)
            for what in CHANGES:
                if what in text:
                    times.setdefault(what, time.time() - began)
        for s in both:
            s.settle()
            s.snap("after Enter")
            wrong += [f"{s.name}: {line}" for line in s.out if line.startswith("!!")]
        TIMES.extend(times.values())
        for s in both:
            s.send("\x03")
            time.sleep(0.2)
            s.send("\x03")
            s.finish()
            wrong += [f"{s.name}: {line}" for line in s.out if line.startswith("!! did not end")]
        text = saved(home)
        wrong += [f"LOST: {what}; the file is {text!r}" for what in (*CHANGES, "bankId: kept", "backend: hindsight") if what not in text]
    finally:
        for s in both:
            s.server.terminate()
            s.server.wait()
            if getattr(s, "proc", None) and s.proc.poll() is None:
                s.proc.kill()
        with open(d + "/screens.txt", "w") as f:
            f.write("\n".join(line for s in both for line in [f"##### {s.name}", *s.out]))
        replay.left_of(home)
    return wrong + databases(home)


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb = [os.path.abspath(x) for x in sys.argv[1:3]]
    if "/.omp" in os.path.realpath(replay.WORK):
        raise SystemExit("refused: " + replay.WORK)
    rounds = int(sys.argv[3]) if len(sys.argv) == 4 else 20
    for what, case in (("two print runs in a new home", prints), ("two screens that save a setting", settings)):
        bad = 0
        for n in range(rounds):
            d = f"{replay.WORK}/{case.__name__}-{n}"
            wrong = case(d, omb)
            if wrong:
                bad += 1
                print(f"   round {n}, {d}:", *wrong, sep="\n      ")
            else:
                shutil.rmtree(d)
        print("FAILED" if bad else "ok", f"{what}: {rounds - bad} of {rounds} rounds")
        if bad:
            FAILED.append(what)
    if TIMES:
        TIMES.sort()
        print(f"   from Enter to the file: median {TIMES[len(TIMES) // 2]:.2f} s, longest {TIMES[-1]:.2f} s, {len(TIMES)} changes")
    print(len(FAILED), "failed")
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
