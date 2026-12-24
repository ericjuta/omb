#!/usr/bin/env python3
"""Checks the shell of a whole process (`process.blood`) as a real process, on pipes and on pseudo-terminals.

    oracle/shell_process.py omb __omp_worker_shell_process

The words are a program and the arguments that come before `-- COMMAND`. Every process and terminal is its own;
signals go only to processes that it started. The cases of upstream's `shell-process-worker.test.ts` that need
neither URL paths nor omp's own utilities are among them. Run a built omb in `scripts/offline`.
"""
import os
import pty
import re
import select
import signal
import subprocess
import sys
import tempfile
import termios
import time

SHELL = sys.argv[1:]
ENV = {"PATH": "/usr/bin:/bin", "LC_ALL": "C.UTF-8", "HOME": "/nonexistent", "TERM": "xterm-256color"}
failed = []


def check(name, got, want):
    if got != want:
        failed.append(name)
        print("FAILED %s\n  got  %r\n  want %r" % (name, got, want))
    else:
        print("ok", name)


def run(command, data=b"", more=()):
    p = subprocess.run([*SHELL, *more, "--", command], input=data, capture_output=True, timeout=60, env=ENV)
    return p.stdout.decode(), p.stderr.decode(), p.returncode


def alive(pid):
    try:
        with open("/proc/%d/stat" % pid) as f:
            return f.read().rsplit(")", 1)[1].split()[0] not in "ZX"
    except OSError:
        return False


def gone(pid, secs=5):
    end = time.time() + secs
    while alive(pid) and time.time() < end:
        time.sleep(0.02)
    return not alive(pid)


def on_signal(command, number):
    """Sends the shell process a signal after its first line."""
    p = subprocess.Popen([*SHELL, "--", command], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, env=ENV)
    first = p.stdout.readline()
    p.send_signal(number)
    rest = p.stdout.read()
    return (first + rest).decode(), p.wait(60)


class Terminal:
    """A shell process on a pseudo-terminal that it leads."""

    def __init__(self, command):
        self.out = b""
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.execvpe(SHELL[0], [*SHELL, "--", command], ENV)

    def pump(self, secs):
        ready, _, _ = select.select([self.fd], [], [], secs)
        if not ready:
            return True
        try:
            data = os.read(self.fd, 65536)
        except OSError:
            return False
        self.out += data
        return bool(data)

    def text(self):
        return self.out.decode(errors="replace").replace("\r\n", "\n")

    def seen(self, marker, secs=20):
        end = time.time() + secs
        while marker not in self.text() and time.time() < end and self.pump(0.1):
            pass
        return marker in self.text()

    def type(self, data):
        os.write(self.fd, data)

    def modes(self):
        flags = termios.tcgetattr(self.fd)[3]
        return "".join(c for c, bit in (("e", termios.ECHO), ("c", termios.ICANON)) if flags & bit)

    def settles(self, modes, secs=10):
        end = time.time() + secs
        while self.modes() != modes and time.time() < end:
            self.pump(0.05)
        return self.modes()

    def done(self, secs=20):
        end = time.time() + secs
        while time.time() < end:
            self.pump(0.05)
            pid, status = os.waitpid(self.pid, os.WNOHANG)
            if pid:
                while self.pump(0.1) and select.select([self.fd], [], [], 0)[0]:
                    pass
                os.close(self.fd)
                return os.waitstatus_to_exitcode(status)
        os.kill(self.pid, signal.SIGKILL)
        os.waitpid(self.pid, 0)
        os.close(self.fd)
        return "still ran"


def pipes(top):
    check("status and streams", run("echo before; echo wrong >&2; exit 7; echo after"), ("before\n", "wrong\n", 7))
    check("its own input", run("read a; echo \"<$a>\"; cat", b"one\ntwo\n"), ("<one>\ntwo\n", "", 0))
    check("a large output", run("seq 1 200000 | cat")[0].count("\n"), 200000)
    slow = subprocess.run(["/bin/sh", "-c", '"$@" | { sleep 0.3; wc -l; }', "sh", *SHELL, "--", "seq 1 200000"], capture_output=True, env=ENV, timeout=60)
    check("a slow reader", (slow.stdout.strip(), slow.stderr), (b"200000", b""))
    check("a reader that leaves", run("yes | head -1; echo ${PIPESTATUS[0]}")[0], "y\n141\n")
    bad = subprocess.run([*SHELL, "true"], capture_output=True, env=ENV, timeout=60)
    check("malformed arguments", (bad.returncode, bad.stderr), (2, b"omb: malformed shell process arguments\n"))
    p = subprocess.Popen([*SHELL, "--", "echo $$; ps -o pgid= -p $$; sh -c 'ps -o pgid= -p $$'"], stdout=subprocess.PIPE, env=ENV)
    words = p.stdout.read().split()
    p.wait(60)
    check("the process's number and group", words, [str(p.pid).encode(), str(os.getpgid(0)).encode(), str(os.getpgid(0)).encode()])
    path = os.path.join(top, "it's.sh")
    with open(path, "w") as f:
        f.write("greet() { echo hello $1; }\nalias hi='echo aliased'\necho not shown\n")
    check("a script before the command", run("greet you", more=("--source", path)), ("hello you\n", "", 0))
    check("a script that is gone", run("echo ran", more=("--source", path + ".gone")), ("ran\n", "", 0))
    check("a URL as directory", run("echo ran", more=("--cwd", "local://sub"))[2], 1)
    out, _, code = run("sleep 30 >/dev/null 2>&1 & echo $!")
    pid = int(out)
    check("a job outlives the shell", (code, alive(pid)), (0, True))
    os.kill(pid, signal.SIGTERM)

    printed, code = on_signal("/bin/sh -c 'echo $$; exec sleep 60'; echo after", signal.SIGTERM)
    check("TERM ends the program", (code, bool(re.fullmatch(r"\d+\n", printed)), gone(int(printed.split()[0]))), (143, True, True))
    for number, status in ((signal.SIGTERM, 143), (signal.SIGHUP, 129)):
        got = on_signal("trap 'sleep 0.3; echo trapped' TERM; echo started; sleep 60; echo after", number)
        check("the trap runs to its end on %s" % number.name, got, ("started\ntrapped\n", status))


def terminals(top):
    t = Terminal("[ -t 0 ] && [ -t 1 ] && echo stdio-tty; /bin/sh -c 'echo via-dev-tty > /dev/tty'; exit 3")
    check("the terminal's shell", (t.done(), t.text()), (3, "stdio-tty\nvia-dev-tty\n"))

    t = Terminal("echo started; sleep 60; echo after")
    t.seen("started")
    t.type(b"\x03")
    check("an interrupt that ends the program", (t.done(), "after" in t.text()), (130, False))

    gate = os.path.join(top, "gate")
    t = Terminal("/bin/sh -c 'trap \"echo caught; got=1\" INT; echo ready; while [ -z \"$got\" ]; do sleep 0.05; done; sleep 1; echo outlived; "
                 "while [ ! -e \"%s\" ]; do sleep 0.05; done'; echo after" % gate)
    t.seen("ready")
    t.type(b"\x03")
    t.seen("outlived")
    open(gate, "w").close()
    check("an interrupt that the program takes", (t.done(), "caught\noutlived\nafter\n" in t.text()), (0, True))

    t = Terminal("read -s -p 'pw: ' x; echo; echo \"<$x>\"; read -n 1 y; echo \"<$y>\"; read z; echo \"<$z>\"")
    silent = t.seen("pw: ") and t.settles("c")
    t.type(b"secret\n")
    single = t.seen("<secret>") and t.settles("e")
    t.type(b"k")
    plain = t.seen("<k>") and t.settles("ec")
    t.type(b"line\n")
    check("read and the modes", (silent, single, plain, t.done(), t.text()), ("c", "e", "ec", 0, "pw: \n<secret>\nk<k>\nline\n<line>\n"))

    t = Terminal("read -s x; echo after")
    t.settles("c")
    t.type(b"\x03")
    held = os.dup(t.fd)
    check("an interrupted read gives the modes back", (t.done(), "after" in t.text(), bool(termios.tcgetattr(held)[3] & termios.ECHO)), (130, False, True))
    os.close(held)

    # Nobody could let the shell's own group go on, so Linux passes over the stop key there, as with `bash -c`.
    t = Terminal("echo started; sleep 0.6; echo after")
    t.seen("started")
    t.type(b"\x1a")
    check("the stop key without job control", (t.done(), t.text().endswith("after\n")), (0, True))

    reader = "/bin/sh -c 'echo asks; read a; echo \"<$a>\"; exit 5'"
    t = Terminal("set -m; %s; echo $?; read b; echo \"[$b]\"" % reader)
    t.seen("asks\n")
    front = os.tcgetpgrp(t.fd) != t.pid
    t.type(b"one\n")
    t.seen("5\n")
    back = os.tcgetpgrp(t.fd) == t.pid
    t.type(b"two\n")
    check("job control lends the terminal", (front, back, t.done(), "<one>\n5\n" in t.text(), t.text().endswith("[two]\n")), (True, True, 0, True, True))

    t = Terminal("set -m; %s; echo \"st $?\"; jobs; echo stopped; fg; echo \"st $?\"" % reader)
    t.seen("asks\n")
    t.type(b"\x1a")
    t.seen("stopped\n")
    t.seen("asks; read", 5)
    time.sleep(0.3)
    t.type(b"again\n")
    code = t.done()
    check("a job stops, and goes on in front", (code, "st 148\n" in t.text(), "[1]+  Stopped" in t.text(), t.text().endswith("<again>\nst 5\n")), (0, True, True, True))

    t = Terminal("set -m; /bin/sh -c 'kill -TSTP $$; exit 3'; echo $?; bg; wait; echo $?")
    check("a program that stops itself", (t.done(), t.text().startswith("148\n[1]+ ")), (0, True))


if not SHELL:
    sys.exit(__doc__)
with tempfile.TemporaryDirectory(prefix="shell-process-") as directory:
    pipes(directory)
    terminals(directory)
print("%d failed" % len(failed))
sys.exit(1 if failed else 0)
