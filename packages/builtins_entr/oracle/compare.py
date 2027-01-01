#!/usr/bin/env python3
"""Compares this package's `entr` with upstream's own: `compare.py DISPATCH UPSTREAM SCRATCH [name]`.

DISPATCH is the program built from `dispatch.blood.in`. UPSTREAM is a script that runs `UPSTREAM DIR 'command line'` in the shell of upstream, without a
network and with a home of its own. SCRATCH is an empty directory. A name selects scenarios that have it in theirs, and leaves the command lines out.

First command lines that end by themselves: wrong ones, and all kinds of options with a command that `-z` waits for. Then watches that run while this
script changes files, and some at a terminal. Status, both outputs and what is left of the files are compared. What differs is printed, with the number of cases at the end.
Exit 1 when something differs. A watch that differs is tried again, twice at most, and named: a loaded machine can cut a burst in two.
"""
import concurrent.futures
import os
import pty
import random
import shlex
import signal
import subprocess
import sys
import termios
import time

DISPATCH, UPSTREAM, SCRATCH = sys.argv[1:4]
ONLY = sys.argv[4] if len(sys.argv) > 4 else None
SCRATCH = os.path.realpath(SCRATCH)
BIN = f"{SCRATCH}/bin"
SIDES = ["one", "two"]  # upstream, ours; equally long, because paths are shown


def quote(word):
    """As both shells read it, also for what is no text."""
    raw = os.fsencode(word)
    if all(32 <= b < 127 for b in raw):
        return shlex.quote(word)
    return "$'" + "".join(chr(b) if 32 <= b < 127 and b not in b"\\'" else f"\\x{b:02x}" for b in raw) + "'"


def start(side, directory, line, terminal=subprocess.DEVNULL):
    if side == "one":
        argv, env = [UPSTREAM, directory, line], None
    else:
        home = f"{SCRATCH}/home"
        env = {"PATH": f"{BIN}:/usr/bin:/bin", "HOME": home, "OMB_UTILITY_REPLAY": "1"}
        argv = ["/bin/bash", "--norc", "--noprofile", "-c", line]
    return subprocess.Popen(argv, cwd=directory, env=env, stdin=subprocess.DEVNULL, stdout=terminal, stderr=terminal, start_new_session=True)


def end(p):
    try:
        os.killpg(p.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    p.wait()


def read(path):
    try:
        with open(path, "rb") as f:
            return f.read()
    except FileNotFoundError:
        return b"<missing>"


def put(path, text="x\n", mode="w"):
    with open(path, mode) as f:
        f.write(text)


# ---- command lines that end by themselves

def command_lines():
    """(words, list, variables before the command)"""
    out = []

    def add(*words, names="a.txt\n", env=""):
        out.append((list(words), names, env))

    for words in [[], ["-h"], ["--help"], ["-h", "x"], ["--help", "-q"], ["--version"], ["-V"], ["--"], ["--", "--"], ["-a"], ["-a", "--"], ["-ah"], ["-a", "-h"], ["-z-"], ["---"], ["-z", "-"], ["-é", "x"],
                  ["-\udcff", "x"], ["-z", "-é"], ["-acdnprsxz"], ["-acdnpsxz"], ["-zz"], ["-rx", "echo"], ["-x", "-r", "echo"], ["-xr"], ["-rxs", "a", "b"], ["-s", "echo", "b"], ["-sz", "a", "b", "c"], ["-q", "echo"],
                  ["-zq", "echo"], ["-z", "-q", "echo"], ["-0", "echo"], ["-z1", "echo"], ["-Z", "echo"], ["--all"], ["-z", "--all", "x"]]:
        add(*words)
    # What the words after the utility mean.
    for words in [["echo", "-p", "-q", "--", "x"], ["--", "echo", "x"], ["--", "--", "x"], ["--", "-odd"], ["echo"], ["printf", "%s|", "a b", "", "*", "$HOME", "\\n"], ["echo", "/_"], ["echo", "/_", "/_"], ["echo", "x/_"],
                  ["/_"], ["sh", "-c", "echo $0 $1", "/_", "/_"], ["nosuch"], ["./a.txt"], ["./missing"], ["."], [""], ["", "x"], ["sh", "-c", "exit 0"], ["sh", "-c", "exit 1"], ["sh", "-c", "exit 77"],
                  ["sh", "-c", "exit 255"], ["sh", "-c", "exit 256"], ["sh", "-c", "kill -9 $$"], ["sh", "-c", "kill -TERM $$"], ["sh", "-c", "echo out; echo err >&2; exit 4"], ["cat"], ["wc", "-c"], ["false"], ["true"],
                  ["sh", "-c", "echo $PAGER"], ["env", "-u", "PAGER", "sh", "-c", "echo [$PAGER]"], ["printf", "é"], ["printf", "\udcff"], ["pwd"], ["ls", "a.txt", "missing"]]:
        add("-z", *words)
        add("-nz", *words)
    add("-z", "--", "-z", "x")
    for v in ["", "less", "cat -v"]:
        add("-z", "sh", "-c", "echo [$PAGER]", env=f"PAGER={quote(v)}")
    # Under a shell. `$0` is the file.
    for shell in ["", "SHELL=/bin/sh", "SHELL=/bin/dash", "SHELL=/bin/bash", "SHELL=", "SHELL=/no/such/shell", "SHELL=./a.txt"]:
        for line in ["echo $0", "exit 9", "echo a | tr a b; false", "kill -TERM $$", "", "echo 'x y'  z", "nosuch 2>/dev/null; echo $?"]:
            add("-sz", line, env=shell)
    for words in [["-szz", "echo /_"], ["-s", "-z", "--", "echo x"], ["-z", "-s", "echo $1$2"]]:
        add(*words)
    # Signals, and variables that only say something.
    for v in ["HUP", "INT", "QUIT", "TERM", "USR1", "USR2", "SIGHUP", "SIGUSR2", "KILL", "SIGKILL", "", "SIG", "term", "SIGSIGTERM", "15", "é"]:
        add("-rz", "sh", "-c", "exit 5", env=f"ENTR_RESTART_SIGNAL={quote(v)}")
    for v in ["ENTR_INOTIFY_WORKAROUND=1", "ENTR_INOTIFY_SYMLINK=", "ENTR_INOTIFY_WORKAROUND= ENTR_INOTIFY_SYMLINK=1", "EV_TRACE=1", "ENTR_FOLLOW_SYMLINK=1"]:
        add("-z", "echo", "x", env=v)
        add("-q", env=v)
    # Lists.
    for names in ["", "\n", "\n\n", "missing\n", "missing\na.txt\n", "a.txt", "a.txt\n\n\nb.txt", "./a.txt\n", "sub/../a.txt\n", "sub\n", "sub/\n", ".\n", "sub/c.txt\n", "sub/c.txt\na.txt\n", "link\n", "dangling\n", "dirlink\n",
                  "fifo\n", "fifo\na.txt\n", "/dev/null\n", "a.txt/\n", "a.txt/x\n", " a.txt\n", "a.txt \n", "a.txt\r\n", "with space\n", "\u00e9\n", "\udcff\n", "a\udcff\n", "x" * 300 + "\n", "x" * 4095 + "\n", "x" * 4096 + "\n",
                  "é" * 3000 + "\n", "~\n", "$HOME\n", "hidden/.h\n", "locked/x\n", "a.txt\na.txt\n", "/\n", "../\n", "sub//c.txt\n"]:
        for options in ["-z", "-dz", "-ddz"]:
            add(options, "echo", "/_", names=names)
        add("-z", "echo", "/_", names=names, env="ENTR_FOLLOW_SYMLINK=1")
    # `-c`, and the script of `-x`.
    for words in [["-cz", "echo", "x"], ["-ccz", "echo", "x"], ["-c", "-cc", "-z", "echo", "x"], ["-crz", "echo", "x"], ["-cz", "nosuch"]]:
        add(*words)
    for level in ["-xz", "-xxz"]:
        for words in [["sh", "-c", "exit 3"], ["/bin/sh", "-c", "kill -9 $$"], ["/usr/bin/true"], ["nosuch"], ["./"]]:
            add(level, *words, env="ENTR_STATUS_SCRIPT=s.awk")
            add(level, *words, env="ENTR_STATUS_SCRIPT=own.awk")
        add(level, "true", env="ENTR_STATUS_SCRIPT=no/such/s.awk")
        add(level, "true", env="ENTR_STATUS_SCRIPT=new/s.awk")
        # An awk that ends at once, well before the utility.
        add(level, "sleep", "0.3", env="ENTR_STATUS_SCRIPT=quit.awk")
        add(level, "true", env="ENTR_STATUS_SCRIPT= HOME=$PWD/sub")
        add(level + "s", "exit 6", env="ENTR_STATUS_SCRIPT=s.awk SHELL=/bin/dash")
        add(level + "rz", "true")
    # Random clusters: with `-z` they end, and a list without files ends the others.
    rng = random.Random(11)
    for _ in range(140):
        words = []
        for _ in range(rng.randrange(4)):
            words.append("-" + "".join(rng.choice("aacdnprsxz" + ("qhé" if rng.random() < 0.1 else "")) for _ in range(rng.randrange(1, 4))))
        if rng.random() < 0.2:
            words.append("--")
        if rng.random() < 0.9:
            words += rng.choice([["echo", "a"], ["sh", "-c", "exit 2"], ["nosuch"], ["echo /_"], ["echo", "/_"], ["-z", "echo"]])
        add(*words, names="a.txt\n" if ends(words) and rng.random() < 0.8 else rng.choice(["", "missing\n"]), env="ENTR_STATUS_SCRIPT=own.awk SHELL=/bin/dash")
    return out


def ends(words):
    """Whether a run without changes ends by itself."""
    letters = ""
    for i, word in enumerate(words):
        if word == "--" and i == 0:
            continue
        if word == "--" or not word.startswith("-"):
            break
        letters += word[1:]
    return "z" in letters and "p" not in letters


def furnish(directory):
    os.makedirs(f"{directory}/sub")
    os.makedirs(f"{directory}/hidden")
    os.makedirs(f"{directory}/locked")
    for name in ["a.txt", "b.txt", "sub/c.txt", "with space", "é", "\udcff", "hidden/.h", "locked/x"]:
        put(f"{directory}/{name}")
    put(f"{directory}/own.awk", "{ print \"[\" $0 \"]\", NF }\n")
    put(f"{directory}/quit.awk", "BEGIN { exit }\n")
    os.symlink("a.txt", f"{directory}/link")
    os.symlink("nowhere", f"{directory}/dangling")
    os.symlink("sub", f"{directory}/dirlink")
    os.mkfifo(f"{directory}/fifo")
    os.chmod(f"{directory}/locked", 0)


def left(directory):
    """What is there afterwards, but for what the script itself writes."""
    out = {}
    for base, dirs, files in os.walk(directory):
        for name in files:
            path = f"{base}/{name}"
            if os.path.isfile(path) and not path.startswith(f"{directory}/told/"):
                out[os.path.relpath(path, directory)] = read(path)
    return out


def run_lines(side, cases):
    """Every case in a directory of its own, many in one shell."""
    script = []
    for i, (words, names, env) in enumerate(cases):
        top = f"{SCRATCH}/{side}/c{i}"
        os.makedirs(top)
        furnish(top)
        os.makedirs(f"{top}/told")
        put(f"{top}/told/in", "")
        with open(f"{top}/told/in", "wb") as f:
            f.write(os.fsencode(names))
        script.append(f"cd {quote(top)}; {env} entr {' '.join(quote(w) for w in words)} < told/in > told/out 2> told/err; echo $? > told/status")
    p = start(side, f"{SCRATCH}/{side}", "\n".join(script))
    try:
        p.wait(timeout=60 + 3 * len(cases))
    except subprocess.TimeoutExpired:
        pass
    end(p)
    answers = []
    for i in range(len(cases)):
        top = f"{SCRATCH}/{side}/c{i}"
        os.chmod(f"{top}/locked", 0o700)
        told = [read(f"{top}/told/{name}").replace(top.encode(), b"DIR").replace(side.encode() + b"\n", b"SIDE\n") for name in ["status", "out", "err"]]
        answers.append((told, left(top)))
    return answers


# ---- watches

class Watch:
    """A running `entr` in a directory of its own."""

    def __init__(self, side, name, words, names, env):
        self.top = f"{SCRATCH}/{side}/w-{name}"
        subprocess.run(["rm", "-rf", self.top], check=True)
        furnish(self.top)
        os.chmod(f"{self.top}/locked", 0o700)
        os.makedirs(f"{self.top}/told")
        # `last` is on every list: that it goes away ends the watch.
        put(self.at("last"))
        put(self.at("told/in"), names + "last\n")
        self.p = start(side, self.top, f"{env} entr {' '.join(quote(w) for w in words)} < told/in > told/out 2> told/err; echo $? > told/status")
        self.trouble = ""

    def at(self, name):
        return f"{self.top}/{name}"

    def wait(self, text, count=1, where="out", patience=20):
        """Until `text` was written so often."""
        until = time.monotonic() + patience
        while read(self.at(f"told/{where}")).count(text.encode()) < count:
            if time.monotonic() > until:
                self.trouble += f"no {count}. {text!r}; "
                return
            time.sleep(0.005)

    def rest(self, seconds=0.45):
        time.sleep(seconds)

    def ran(self, count):
        """The utility ran so often, and what changes from now on counts."""
        self.wait("ran", count)
        self.rest()

    def finish(self):
        if os.path.exists(self.at("last")) and self.p.poll() is None:
            os.unlink(self.at("last"))
        try:
            self.p.wait(timeout=20)
        except subprocess.TimeoutExpired:
            self.trouble += "it did not end; "
        end(self.p)
        told = [read(self.at(f"told/{name}")).replace(self.top.encode(), b"DIR") for name in ["status", "out", "err"]]
        return told + [self.trouble.encode()]


SCENARIOS = {}


def scenario(*words, names="a.txt\nb.txt\n", env=""):
    def keep(play):
        SCENARIOS[play.__name__] = (list(words), names, env, play)
        return play
    return keep


@scenario("echo", "ran", "/_")
def writes(w):
    for i in range(4):
        w.ran(i + 1)
        put(w.at("b.txt" if i % 2 else "a.txt"), "y\n", "a")
    w.ran(5)


@scenario("echo", "ran", "/_")
def renamed_over(w):
    for i in range(4):
        w.ran(i + 1)
        put(w.at("new"))
        os.rename(w.at("new"), w.at("a.txt"))
    w.ran(5)


@scenario("echo", "ran", "/_")
def deleted_and_made_again(w):
    for i in range(3):
        w.ran(i + 1)
        os.unlink(w.at("a.txt"))
        time.sleep([0.02, 0.15, 0.4][i])
        put(w.at("a.txt"))
    w.ran(4)


@scenario("echo", "ran", "/_")
def moved_away_and_back(w):
    w.ran(1)
    os.rename(w.at("a.txt"), w.at("away"))
    time.sleep(0.12)
    os.rename(w.at("away"), w.at("a.txt"))
    w.ran(2)


@scenario("echo", "ran")
def stays_away(w):
    w.ran(1)
    os.unlink(w.at("b.txt"))
    w.rest(1.5)


@scenario("echo", "ran", "/_")
def permissions_and_times(w):
    w.ran(1)
    os.chmod(w.at("a.txt"), 0o600)
    w.ran(2)
    os.utime(w.at("b.txt"), (1, 1))
    w.ran(3)
    # The same once more says nothing new, and neither does another link.
    os.utime(w.at("b.txt"), (1, 1))
    os.chmod(w.at("a.txt"), 0o600)
    os.link(w.at("a.txt"), w.at("second"))
    w.rest()


@scenario("echo", "ran", "/_")
def others_do_not_count(w):
    w.ran(1)
    put(w.at("c.txt"))
    put(w.at("sub/c.txt"), "y\n", "a")
    read(w.at("a.txt"))
    w.rest()


@scenario("-p", "echo", "ran", "/_")
def postponed(w):
    w.rest(0.6)
    put(w.at("b.txt"), "y\n", "a")
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-p", "echo", "ran", "/_")
def postponed_and_never_changed(w):
    w.rest(0.6)


@scenario("-p", "echo", "ran", "/_", "/_", "x/_")
def first_to_change(w):
    w.rest(0.6)
    put(w.at("b.txt"), "y\n", "a")
    put(w.at("a.txt"), "y\n", "a")
    w.ran(1)


@scenario("-ps", "echo ran ${0##*/} | tr a-z A-Z; echo ran")
def shell_line(w):
    w.rest(0.6)
    put(w.at("b.txt"), "y\n", "a")
    w.ran(1)


@scenario("-d", "echo", "ran")
def new_file_in_tracked(w):
    w.ran(1)
    put(w.at(".hidden"))
    w.rest(1)
    put(w.at("new.txt"))
    w.ran(2)


@scenario("-dd", "echo", "ran")
def hidden_file_in_tracked(w):
    w.ran(1)
    put(w.at(".hidden"))
    w.ran(2)


@scenario("-d", "echo", "ran", "/_")
def save_in_tracked(w):
    w.ran(1)
    put(w.at("new"))
    os.rename(w.at("new"), w.at("a.txt"))
    w.ran(2)
    put(w.at("passing"))
    os.unlink(w.at("passing"))
    w.rest(0.8)


@scenario("echo", "ran", "/_", names="sub\n")
def listed_directory(w):
    w.ran(1)
    put(w.at("sub/c.txt"), "y\n", "a")
    w.rest()
    os.mkdir(w.at("sub/d"))
    w.ran(2)


@scenario("echo", "ran", names="sub\n")
def listed_directory_goes(w):
    w.ran(1)
    os.unlink(w.at("sub/c.txt"))
    os.rmdir(w.at("sub"))
    w.rest(1)


@scenario("echo", "ran", names="sub\n")
def listed_directory_renamed(w):
    w.ran(1)
    os.rename(w.at("sub"), w.at("sub2"))
    w.rest(1)


@scenario("-r", "sh", "-c", "exec 2>&-; trap 'echo down; exit 0' TERM; echo ran; while :; do sleep 0.02; done")
def restarted(w):
    for i in range(3):
        w.ran(i + 1)
        put(w.at("a.txt"), "y\n", "a")
    w.ran(4)


@scenario("-r", "sh", "-c", "exec 2>&-; trap 'echo bye; exit 0' INT; echo ran; while :; do sleep 0.02; done", env="ENTR_RESTART_SIGNAL=INT")
def restarted_by_another_signal(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-r", "sh", "-c", "exec 2>&-; trap 'sleep 0.4; echo slow; exit 0' TERM; echo ran; while :; do sleep 0.02; done")
def the_old_one_ends_first(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-r", "echo", "ran")
def restarted_after_it_ended(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-dr", "sh", "-c", "echo ran; exec sleep 100")
def persistent_and_altered(w):
    w.ran(1)
    put(w.at("new.txt"))
    w.rest(1.2)


@scenario("-r", "sh", "-c", "exec 2>&-; sleep 100 & echo ran; wait")
def the_whole_tree_ends(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-rz", "sh", "-c", "echo ran; sleep 0.5; exit 6")
def persistent_that_ends(w):
    w.wait("ran")
    w.rest(1.2)


@scenario("-z", "sh", "-c", "echo ran; exit 7")
def oneshot(w):
    w.wait("ran")
    w.rest()


@scenario("-pz", "sh", "-c", "echo ran $0; exit 3", "/_")
def oneshot_after_a_change(w):
    w.rest(0.6)
    put(w.at("b.txt"), "y\n", "a")
    w.wait("ran")
    w.rest()


@scenario("-z", "sh", "-c", "echo ran; until [ -e go ]; do sleep 0.02; done; echo end; exit 4")
def oneshot_beside_an_earlier_one(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)
    put(w.at("go"))
    w.wait("end", 2)


@scenario("-a", "sh", "-c", "echo ran; until [ -e go ]; do sleep 0.02; done; rm go")
def changes_while_it_runs_count(w):
    w.wait("ran")
    put(w.at("a.txt"), "y\n", "a")
    put(w.at("go"))
    w.wait("ran", 2)
    put(w.at("go"))
    w.rest(0.8)


@scenario("sh", "-c", "echo ran; until [ -e go ]; do sleep 0.02; done; rm go")
def changes_while_it_runs_do_not(w):
    w.wait("ran")
    put(w.at("a.txt"), "y\n", "a")
    put(w.at("go"))
    w.rest(0.8)
    put(w.at("a.txt"), "y\n", "a")
    w.wait("ran", 2)
    put(w.at("go"))
    w.rest(0.8)


@scenario("sh", "-c", "echo ran; echo x >> a.txt")
def it_writes_the_file_itself(w):
    w.ran(1)
    w.rest(0.6)
    put(w.at("b.txt"), "y\n", "a")
    w.ran(2)


@scenario("echo", "ran")
def burst(w):
    w.ran(1)
    for _ in range(200):
        for name in ["a.txt", "b.txt"]:
            put(w.at(name), "y\n", "a")
    w.ran(2)
    w.rest(0.8)


@scenario("echo", "ran", "/_")
def burst_of_saves(w):
    w.ran(1)
    for _ in range(50):
        for name in ["b.txt", "a.txt"]:
            put(w.at("new"))
            os.rename(w.at("new"), w.at(name))
    w.ran(2)
    w.rest(0.8)


@scenario("echo", "ran")
def burst_without_an_end(w):
    """After a second the utility runs although the files are not quiet."""
    w.ran(1)
    until = time.monotonic() + 1.5
    while time.monotonic() < until and read(w.at("told/out")).count(b"ran") < 2:
        put(w.at("a.txt"), "y\n", "a")
        time.sleep(0.01)
    w.rest(0.8)


@scenario("-c", "echo", "ran")
def cleared(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-cc", "echo", "ran")
def cleared_twice(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("echo", "ran", env="EV_TRACE=1")
def traced(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)
    os.chmod(w.at("b.txt"), 0o640)
    w.ran(3)
    put(w.at("new"))
    os.rename(w.at("new"), w.at("b.txt"))
    w.ran(4)


@scenario("echo", "ran", "/_", names="link\n")
def link(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.rest()
    os.symlink("b.txt", w.at("new"))
    os.rename(w.at("new"), w.at("link"))
    w.ran(2)


@scenario("echo", "ran", "/_", names="link\n", env="ENTR_FOLLOW_SYMLINK=1")
def link_that_is_followed(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("echo", "ran", "/_", names="a.txt\n./a.txt\nsub/../a.txt\n")
def listed_more_than_once(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("printf", "ran %s\\n", "/_", names="with space\né\n")
def names_that_are_not_plain(w):
    w.ran(1)
    put(w.at("é"), "y\n", "a")
    w.ran(2)
    put(w.at("with space"), "y\n", "a")
    w.ran(3)


@scenario("sh", "-c", "echo ran; exit 3", env="ENTR_STATUS_SCRIPT=own.awk", names="a.txt\n")
def failing_runs_go_on(w):
    w.ran(1)
    put(w.at("a.txt"), "y\n", "a")
    w.ran(2)


@scenario("-x", "sh", "-c", "echo ran >&2; exit 3", env="ENTR_STATUS_SCRIPT=own.awk", names="a.txt\n")
def every_status(w):
    w.wait("ran", 1, "err")
    w.rest()
    put(w.at("a.txt"), "y\n", "a")
    w.wait("ran", 2, "err")
    w.rest()


@scenario("-xx", "sh", "-c", "echo ran; kill -15 $$", env="ENTR_STATUS_SCRIPT=quit.awk", names="a.txt\n")
def script_that_ends(w):
    w.wait("ran")
    w.rest()


@scenario("./no such")
def cannot_start(w):
    """Upstream says so only when its output is due, so there is nothing to wait for."""
    w.rest(1)
    put(w.at("a.txt"), "y\n", "a")
    w.rest(1)


@scenario("-r", "./a.txt")
def cannot_restart(w):
    """Upstream says so only when its output is due, so there is nothing to wait for."""
    w.rest(1)
    put(w.at("a.txt"), "y\n", "a")
    w.rest(1)


@scenario("-a", "sh", "-c", "echo ran; until [ -e go ]; do sleep 0.02; done")
def many_others_while_it_runs(w):
    """More than the kernel's queue holds."""
    w.wait("ran")
    for i in range(int(read("/proc/sys/fs/inotify/max_queued_events"))):
        put(w.at("x" if i % 2 else "y"))
    put(w.at("go"))
    w.rest(0.8)


def play(side, name):
    words, names, env, steps = SCENARIOS[name]
    w = Watch(side, name, words, names, env)
    steps(w)
    return w.finish()


# ---- at a terminal

# The words, and the keys to press. The utility says `ran`, and in which modes it finds its standard input.
MODES = "echo ran; stty -a | grep -ow -e '-*icanon' -e '-*echo'; echo end"
KEYS = [(["sh", "-c", MODES], " xq"), (["-c", "sh", "-c", MODES], " q"), (["-p", "sh", "-c", MODES], "  q"), (["-r", "sh", "-c", "echo ran; stty; echo end; sleep 100"], " q"), (["-p", "true"], "q"), (["-z", "sh", "-c", MODES], "")]


def at_terminal(side, i):
    """What the terminal showed, the status, and whether it edits lines and echoes again."""
    words, keys = KEYS[i]
    top = f"{SCRATCH}/{side}/t{i}"
    os.makedirs(top)
    furnish(top)
    os.chmod(f"{top}/locked", 0o700)
    far, near = pty.openpty()
    os.set_blocking(far, False)
    p = start(side, top, f"printf 'a.txt\\n' | entr {' '.join(quote(w) for w in words)}; echo status $?", near)
    shown, runs, trouble = b"", 0 if "-p" in words else 1, ""

    def takes_keys():
        return not termios.tcgetattr(far)[3] & termios.ICANON

    def until(done, what):
        nonlocal shown, trouble
        limit = time.monotonic() + 20
        while True:
            try:
                shown += os.read(far, 65536)
            except BlockingIOError:
                pass
            if done():
                return
            if time.monotonic() > limit:
                trouble += f"no {what}; "
                return
            time.sleep(0.005)

    for key in keys:
        until(lambda: shown.count(b"end") >= runs and takes_keys(), f"wait for {key!r}")
        os.write(far, key.encode())
        runs += key == " "
    until(lambda: b"status" in shown, "end")
    until(lambda: p.poll() is not None, "end of the shell")
    modes = termios.tcgetattr(near)[3] & (termios.ICANON | termios.ECHO)
    end(p)
    os.close(far)
    os.close(near)
    return shown.replace(top.encode(), b"DIR"), modes, trouble


def main():
    os.makedirs(BIN)
    os.makedirs(f"{SCRATCH}/home")
    with open(f"{BIN}/entr", "w") as f:
        f.write(f"#!/bin/sh\nexec {shlex.quote(os.path.realpath(DISPATCH))} entr \"$@\"\n")
    os.chmod(f"{BIN}/entr", 0o755)
    for side in SIDES:
        os.makedirs(f"{SCRATCH}/{side}")
    differing = 0
    cases = [] if ONLY else command_lines()
    if cases:
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(lambda side: run_lines(side, cases), SIDES))
        for (words, names, env), one, two in zip(cases, *answers):
            if one != two:
                differing += 1
                print(f"{env} entr {' '.join(quote(w) for w in words)[:200]}  < {names[:60]!r}\n    {one[0]}\n    {two[0]}")
                if one[1] != two[1]:
                    print(f"    files: {sorted(one[1])} {sorted(two[1])}")
    names = [n for n in SCENARIOS if not ONLY or ONLY in n]
    again = []

    def compare(name):
        for tries in range(3):
            one, two = play("one", name), play("two", name)
            if one == two:
                break
            if tries == 0:
                again.append((name, one, two))
        return name, one, two

    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for name, one, two in pool.map(compare, names):
            if one != two or one[3]:
                differing += 1
                print(f"{name}: {' '.join(SCENARIOS[name][0])}\n    {one}\n    {two}")
    keys = [] if ONLY else range(len(KEYS))
    for i in keys:
        one, two = at_terminal("one", i), at_terminal("two", i)
        if one != two or one[2]:
            differing += 1
            print(f"at a terminal, {KEYS[i]}\n    {one}\n    {two}")
    print(f"{len(cases)} command lines, {len(names)} watches and {len(keys)} terminals, {differing} differ" + (f"; tried again: {', '.join(n for n, _, _ in again)}" if again else ""))
    for name, one, two in again:
        print(f"    {name} at first\n    {one}\n    {two}")
    return 1 if differing else 0


sys.exit(main())
