"""Another process holds the write lock of `history.db` while the user sends a prompt, presses Escape and leaves. No key may
wait for that lock, the end may take two seconds longer at most, and once the lock is free the prompt must be in the file.

    python3 history_locked.py <empty scratch directory> <omb program>
"""
import glob, os, shutil, sqlite3, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
PROMPT = "Remember the blue door"


def one(d, omb, held):
    """`held`: "no", "until the end" or "until Escape"."""
    import scenarios, screens
    shutil.rmtree(d, ignore_errors=True)
    scenarios.SCENARIOS["one"] = dict(args=scenarios.M, script=[scenarios.done, scenarios.slow(scenarios.done, 30000), scenarios.done], steps=[])
    s = screens.Session("omb", omb, d, "one")
    path, wrong, lock = f"{d}/omb/one/h/.omp/agent/history.db", [], None
    try:
        s.start(scenarios.M)
        s.wait(scenarios.READY)
        s.settle()
        # The first prompt makes the file.
        s.send("Say hello")
        s.pump(0.3)
        s.send("\r")
        s.wait(r"Done\.")
        s.settle()
        if held != "no":
            if not os.path.exists(path):
                return {}, ["there is no history.db to lock"]
            lock = sqlite3.connect(path, timeout=10, isolation_level=None)
            lock.execute("BEGIN IMMEDIATE")
        s.send(PROMPT)
        s.pump(0.3)
        s.send("\r")
        if not s.wait("Working", 20):
            wrong.append("the run did not begin")
        s.pump(1)
        times = {"Escape": took(s, "\x1b", "Working")}
        if held == "until Escape":
            lock.execute("ROLLBACK")
            s.pump(1)
        began = time.time()
        s.send("\x03")
        s.pump(0.2)
        s.send("\x03")
        s.pump(0.2)
        if s.proc.poll() is None:
            s.send("\x03")
        s.finish(20)
        times["the end"] = time.time() - began
        # 130: ended by Ctrl+C.
        if s.proc.returncode not in (0, 130):
            wrong.append(f"exit {s.proc.returncode}")
        if times["Escape"] > 1:
            wrong.append("Escape waits")
    finally:
        if lock:
            lock.close()
        if s.proc.poll() is None:
            s.proc.kill()
    with sqlite3.connect(path) as db:
        kept = db.execute("SELECT count(*) FROM history WHERE prompt = ?", (PROMPT,)).fetchone()[0]
    told = any("Prompts are missing" in open(f, errors="replace").read() for f in glob.glob(f"{d}/omb/one/h/.omp/logs/*"))
    if held == "until the end":
        if not kept and not told:
            wrong.append("the prompt is lost and nobody says so")
    elif kept != 1:
        wrong.append(f"the prompt is {kept} times in the history")
    return times, wrong


def took(s, key, until):
    began = time.time()
    s.send(key)
    s.wait(until, 20, gone=True)
    return time.time() - began


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, omb = map(os.path.realpath, sys.argv[1:])
    failed, free = 0, None
    for held in ("no", "until Escape", "until the end"):
        times, wrong = one(f"{work}/{held.replace(' ', '-')}", omb, held)
        free = free or times.get("the end")
        if times and times["the end"] > free + 2.5:
            wrong.append("the end takes more than two seconds longer")
        failed += bool(wrong)
        print("FAILED" if wrong else "ok", f"locked: {held}", ", ".join(f"{k} {v:.2f} s" for k, v in times.items()), *wrong, sep="; ")
    print(failed, "failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
