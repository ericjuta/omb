#!/usr/bin/env python3
"""Records which jobs an interactive bash marks `+` and `-`, for `jobs_tests.blood`.

    python3 packages/shell_vm/oracle/jobs.py BASH [COUNT] > packages/shell_vm/fixtures/jobs.txt

BASH is a bash 5.3; it runs with job control on a pseudo-terminal through COUNT random sequences. A
line is an event, the number of its job or `-`, and the job table afterwards: `1R,2S+,3R-` are a
running, a stopped and current, and a running and previous job. A sequence ends with `end`. The
`lookup` lines at the end give a job specification and what it names in the table of `COMMANDS`.
Only the output of the program is used.
"""
import os
import pty
import random
import re
import select
import signal
import sys
import tempfile
import termios
import time

COMMANDS = ["sleep 101", "sleep 202", "SLEEP=1 sleep 303", "( sleep 404 )", "/bin/sleep 505 && Date"]
SPECS = ["", "%", "+", "-", "%x", "+x", "-1", "1", "01", "4", "0", "9", "1x", "4294967297", "99999999999999999999", "sleep",
         "sleep 1", "sleep 2", "SLEEP", "Sleep", "?202", "?SLEEP", "?sleep", "?date", "?DATE", "?1", "?", "?nosuch", "nosuch", "/bin", "(",
         "( sl", "?404 )", "?&&", "?*", "sl*", "sleep 101 &", " sleep"]


class Shell:
    def __init__(self, bash, home):
        env = {"HOME": home, "PATH": "/usr/bin:/bin", "TERM": "dumb", "HISTFILE": "", "LC_ALL": "C"}
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(home)
            os.execve(bash, ["bash", "--norc", "--noprofile", "--noediting", "-i"], env)
        attributes = termios.tcgetattr(self.fd)
        attributes[3] &= ~termios.ECHO
        termios.tcsetattr(self.fd, termios.TCSANOW, attributes)
        self.count = 0
        self.run("PS1= PS2=")

    def run(self, command, keys=None):
        self.count += 1
        os.write(self.fd, (command + "\n").encode())
        if keys is not None:
            time.sleep(0.25)
            os.write(self.fd, keys)
        os.write(self.fd, ("echo '@@'%d'@@'\n" % self.count).encode())
        mark = b"@@%d@@" % self.count
        out = b""
        end = time.time() + 10
        while mark not in out:
            if time.time() > end:
                raise SystemExit("bash does not answer")
            if select.select([self.fd], [], [], 0.2)[0]:
                out += os.read(self.fd, 65536)
        return out.decode().replace("\r", "").replace(mark.decode(), "").strip("\n")

    def jobs(self):
        self.run("jobs")
        table = {}
        for line in self.run("jobs").split("\n"):
            if line:
                number, mark, state = re.match(r"\[(\d+)\](.)\s+(Running|Stopped)", line).groups()
                table[int(number)] = state[0] + mark.strip()
        return table

    def close(self):
        self.run("kill -9 $(jobs -p) 2>/dev/null")
        os.kill(self.pid, signal.SIGKILL)
        os.close(self.fd)
        os.waitpid(self.pid, 0)


EVENTS = {
    "bg": ("bg %{}", None),
    "continue": ("kill -CONT %{}; sleep .1", None),
    "stop": ("kill -STOP %{}; sleep .1", None),
    "end": ("kill -KILL %{}; sleep .1", None),
    "disown": ("disown %{}", None),
    "fg-stop": ("fg %{}", b"\x1a"),
    "fg-end": ("fg %{}", b"\x03"),
}


def sequence(bash, home, rng):
    shell = Shell(bash, home)
    table = {}
    for _ in range(14):
        events = ["start", "start", "start-stop"] if len(table) < 5 else []
        stopped = [n for n in table if table[n][0] == "S"]
        running = [n for n in table if table[n][0] == "R"]
        events += ["bg", "bg", "continue", "end", "fg-end", "fg-stop"] if stopped else []
        events += ["stop", "stop", "end", "end", "disown", "fg-stop", "fg-end"] if running else []
        event = rng.choice(events)
        number = "-"
        if event == "start":
            shell.run("sleep 1000 &")
        elif event == "start-stop":
            shell.run("sleep 1000", b"\x1a")
        else:
            number = rng.choice({"bg": stopped, "continue": stopped, "stop": running, "disown": running}.get(event, running + stopped))
            command, keys = EVENTS[event]
            shell.run(command.format(number), keys)
        table = shell.jobs()
        print(event, number, ",".join(f"{n}{table[n]}" for n in sorted(table)) or "-")
    print("end - -")
    shell.close()


def lookups(bash, home):
    shell = Shell(bash, home)
    for command in COMMANDS:
        shell.run(command + " &")
    for spec in SPECS:
        answer = shell.run("jobs '%" + spec + "'")
        found = re.match(r"\[(\d+)\]", answer)
        print("lookup", "ambiguous" if "ambiguous" in answer else found[1] if found else "missing", spec, sep="\t")
    shell.close()


def main():
    rng = random.Random(1)
    with tempfile.TemporaryDirectory() as home:
        for _ in range(int(sys.argv[2]) if len(sys.argv) > 2 else 80):
            sequence(sys.argv[1], home, rng)
        lookups(sys.argv[1], home)


main()
