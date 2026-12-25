"""omb ends while a change from /settings is still on its way to the file. Somebody else holds the file's lock, so the
order is always the same: Enter, the end, and a second later the lock is free. The change must be in the file then.
The screen must not call the change saved while it is not.

    python3 settings_end.py <empty scratch directory> <omb program>
"""
import fcntl, os, shutil, signal, struct, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
CONFIG = "memory:\n  backend: hindsight\nhindsight:\n  bankId: kept\n"
F_OFD_SETLK = 37
WAYS = {
    "Ctrl+C twice": lambda s: (s.send("\x03"), s.pump(0.2), s.send("\x03"), s.pump(0.2), s.send("\x03")),
    "/exit": lambda s: (s.send("\x03"), s.pump(0.3), s.send("/exit"), s.pump(0.4), s.send("\r")),
    "SIGTERM": lambda s: os.kill(s.proc.pid, signal.SIGTERM),
    "SIGHUP": lambda s: os.kill(s.proc.pid, signal.SIGHUP),
    "the terminal is gone": lambda s: hang_up(s),
}


def hang_up(s):
    os.close(s.master)
    s.master = os.open("/dev/null", os.O_RDWR)
    s.hung_up = True


def lock(fd, kind):
    fcntl.fcntl(fd, F_OFD_SETLK, struct.pack("hhqqi4x", kind, 0, 0, 0, 0))


def one(d, omb, end):
    import scenarios, screens
    shutil.rmtree(d, ignore_errors=True)
    scenarios.SCENARIOS["one"] = dict(args=scenarios.M, script=[scenarios.done], config=CONFIG, steps=[])
    s = screens.Session("omb", omb, d, "one")
    path, wrong = f"{d}/omb/one/h/.omp/agent/config.yml", []

    def text():
        with open(path) as f:
            return f.read()

    fd = None
    try:
        s.start(scenarios.M)
        s.wait(scenarios.READY)
        s.settle()
        s.send("/settings")
        s.pump(0.4)
        s.send("\r")
        s.wait("Type to search")
        s.pump(0.5)
        s.send("color-blind mode")
        s.wait("1 match")
        s.pump(0.3)
        fd = os.open(path + ".lock", os.O_RDWR | os.O_CREAT, 0o600)
        lock(fd, fcntl.F_WRLCK)
        s.send("\r")
        s.pump(0.5)
        s.snap("on its way")
        shown = "\n".join(s.out)
        if "Set in ~/" in shown or "Saving" not in shown:
            wrong.append("the screen does not say that the change is being saved")
        end(s)
        until = time.time() + 1
        while time.time() < until and s.proc.poll() is None:
            time.sleep(0.02) if getattr(s, "hung_up", False) else s.pump(0.02)
        if s.proc.poll() is not None:
            wrong.append(f"it ended without waiting for the save, exit {s.proc.returncode}")
        if "colorBlindMode" in text():
            wrong.append("the test is wrong: it was saved while the file was locked")
        lock(fd, fcntl.F_UNLCK)
        until = time.time() + 10
        while time.time() < until and s.proc.poll() is None:
            time.sleep(0.02) if getattr(s, "hung_up", False) else s.pump(0.02)
        if s.proc.poll() is None:
            wrong.append("it did not end")
        if "colorBlindMode: true" not in text() or "bankId: kept" not in text():
            wrong.append(f"lost: the file is {text()!r}")
    finally:
        if fd is not None:
            os.close(fd)
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
    return wrong


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, omb = [os.path.abspath(x) for x in sys.argv[1:3]]
    if "/.omp" in os.path.realpath(work):
        raise SystemExit("refused: " + work)
    failed = 0
    for name, end in WAYS.items():
        wrong = one(f"{work}/{list(WAYS).index(name)}", omb, end)
        failed += bool(wrong)
        print("FAILED" if wrong else "ok", name, *wrong, sep="\n   " if wrong else " ", flush=True)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
