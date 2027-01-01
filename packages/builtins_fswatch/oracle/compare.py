#!/usr/bin/env python3
"""Compares this package's `fswatch` with upstream's own: `compare.py DISPATCH UPSTREAM SCRATCH [name]`.

DISPATCH is the program built from `dispatch.blood.in`. UPSTREAM is a script that runs `UPSTREAM DIR 'command line'` in the shell of upstream, without a
network and with a home of its own. SCRATCH is an empty directory. A name selects scenarios that have it in theirs, and leaves the command lines out.

First command lines that end at once: wrong ones, `--help`, and all kinds of formats and filters on the event of an idle time. Then watches that run while
this script changes files. What differs is printed, with the number of cases at the end. Exit 1 when something differs.
"""
import concurrent.futures
import itertools
import os
import random
import re
import shlex
import signal
import subprocess
import sys
import time

DISPATCH, UPSTREAM, SCRATCH = sys.argv[1:4]
ONLY = sys.argv[4] if len(sys.argv) > 4 else None
SCRATCH = os.path.realpath(SCRATCH)
BIN = f"{SCRATCH}/bin"


def quote(word):
    """As both shells read it, also for what is no text."""
    raw = os.fsencode(word)
    if all(32 <= b < 127 for b in raw):
        return shlex.quote(word)
    return "$'" + "".join(chr(b) if 32 <= b < 127 and b not in b"\\'" else f"\\x{b:02x}" for b in raw) + "'"


# ---- command lines that end at once

def command_lines():
    """(words, variables before the command, whether digits are masked because the time is in them)"""
    out = []

    def add(*words, env="", mask=False):
        out.append((list(words), env, mask))

    for words in [[], ["-h"], ["--help"], ["--hel"], ["-M"], ["--list-monitors"], ["--version"], ["--vers"], ["--version", "x"], ["--version", "-h"], ["-hM"], ["-Mh"], ["-xh"],
                  ["--version", "-l", "0"], ["x", "--version", "-Z"], ["--"], ["-x"], ["-r", "-n"]]:
        add(*words)
    # Options that are wrong or not there, long and short.
    for words in [["-Z", "w"], ["-tZ", "w"], ["-é", "w"], ["-t\u20ac", "w"], ["-?", "w"], ["-:", "w"], ["-p", "w"], ["--bogus", "w"], ["--bogus=1", "w"], ["--Help"], ["---", "w"], ["--=", "w"],
                  ["--=x"], ["--e", "w"], ["--ev", "w"], ["--event-", "w"], ["--event-f", "w"], ["--f", "w"], ["--fi", "w"], ["--fil", "w"], ["--filter", "w"], ["--filter-", "legacy", "w"], ["--fo", "w"],
                  ["--form", "w"], ["--i", "w"], ["--in", "w"], ["--l", "w"], ["--m", "w"], ["--mon", "w"], ["--monitor-", "w"], ["--n", "w"], ["--o", "w"], ["--one", "w"], ["--one-", "w"], ["--p", "w"],
                  ["--pr", "w"], ["--ver", "w"], ["--a", "w"], ["--b", "w"], ["--d=1", "w"], ["--access=1", "w"], ["--print0=", "w"], ["--recursive=yes", "w"], ["--h=1"], ["--help=1"], ["--version=2"],
                  ["w", "-l"], ["w", "-e"], ["w", "-xi"], ["w", "-m"], ["w", "-f"], ["w", "--latency"], ["w", "--exclude"], ["w", "--event"], ["w", "--format"], ["w", "--prune"], ["w", "--filter-from"],
                  ["w", "--filter-mode"], ["w", "--monitor-property"], ["w", "--event-flag-separator"]]:
        add(*words)
    # Values that are refused.
    for v in ["0", "0.0", "-0", "", " ", "x", "nan", "NAN", "-nan", ".", "-", "+", "e5", "0x", "1e999", "-1e999", "inf", "INFINITY", "-inf", "infinit", "+Infinityx", "0e5", "\u00e9", "1e-999"]:
        add("-l", v, "w")
    for v in ["-1", "-0.5", "-3e2x"]:
        add("--latency", v, "w")
    for v in ["no_such", "", "poll", "fsevents_monitor", "kqueue_monitor", "windows_monitor", "Poll_monitor", "inotify_monitor "]:
        add("-m", v, "w")
    for v in ["Exploded", "", "created", "Created ", " Created", "Created,Updated", "-", "+", "+x", "18446744073709551616", "99999999999999999999", "x1"]:
        add("--event", v, "w")
    for v in ["both", "", "Legacy", "legacy ", "CONJUNCTIVE"]:
        add("--filter-mode", v, "w")
    for v in ["novalue", ""]:
        add("--monitor-property", v, "w")
    for v in ["%q", "%", "%p%", "%%%", "%F", "% p", "%\u00e9", "%T%p", "%0%x"]:
        add("--format", v, "w")
    for words in [["-t"], ["-x"], ["-n"], ["-o"], ["-t", "-o"], ["-u"], ["-0", "-x"]]:
        add("--format", "%p", *words)
        if words != ["-u"]:
            add("--format", "%p", *words, "w")
    for name in ["missing", "f1", "f2", "f3", ".", "\u00e9"]:
        add("--filter-from", name, "w")
    add("--filter-from", "f1", "--filter-from", "missing", "w")
    add("--filter-from", "missing", "-l", "-1", "w")
    add("-l", "-1", "-E", "-e", "(", "w")
    add("w/secret/x")
    add("-r", "w/secret")
    add("f1", "w/secret", "-r")

    # The rest prints the event of an idle time and ends.
    def idle(*words, env="", mask=False, latency="0.001"):
        add("-1", "--fire-idle-event", "-l", latency, *words, "w", env=env, mask=mask)

    for r in range(4):
        for flags in itertools.combinations("xnotu0", r):
            idle(*(["-" + "".join(flags)] if flags else []), mask="t" in flags)
    for v in ["%p", "%f", "%f%f", "a%nb%0c%%d", "%c", "%K|%P|", "", "\u00e9%f\u00e9", "[%p]%n", "%%f", "%%%f"]:
        idle("--format", v)
        idle("--format", v, "-0", "-b", "--batch-marker")
    for v in ["", ",", "xx", "\u00e9", "%f"]:
        idle("-x", "--event-flag-separator", v)
        idle("--batch-marker=" + v, "-o")
    idle("--batch-marker=A", "--batch-marker")
    # What does not tell the time of day or needs the digits masked.
    for v in ["%Z %z", "%:z", "%A %B", "%c", "%x %X", "%r", "%D %T", "%s", "%Y-%m-%dT%H:%M:%S%z", "%e|%k|%l|%P|%p", "%j %U %W %V %G %u %w", "%%|%n|%t|", "%Q", "%E", "%Oy", "%-d %_d %05d", "%h %b %C %y", "%N", "%f", "%.3f", "%",
              "text", "\u00e9", "", "x" * 127, "x" * 128, "%y" * 63 + "z", "%y" * 64, "\u00e9" * 63 + "z", "\u00e9" * 64, "%q", "%+", "%:", "%i", "%L", "%v", "%R", "%F", "%I", "%M"]:
        for zone in ["TZ=Asia/Kolkata", "TZ=UTC"]:
            idle("-t", "-f", v, env=zone, mask=True)
    for zone in ["TZ=EST5EDT", "TZ=", "TZ=:America/New_York", "TZ=XYZ-3:30", "TZ=no/such", "TZ=<+03>-3", "TZ=Europe/Paris"]:
        idle("-t", "-f", "%Z%z", env=quote(zone).replace("'TZ=", "TZ='"))
        idle("-tu", "-f", "%Z%z", env=quote(zone).replace("'TZ=", "TZ='"))
    # Expressions that compile and others that do not. The include lets the event pass in either case.
    for v in ["(", ")", "[", "[a", "*", "a**", "a{2,1}", "a{99999}", "\\", "\\1", "(?P<n", "[[:foo:]]", "a\\{2", "\\(", "\\)", "\\{1\\}", "[b-a]", "(a)\\1", "\\(a\\)\\1", "(((((a){100}){100}){100}){100}",
              "a|*", "a\\|\\(b\\)", "\\w\\+", "[[:alpha:]]", "[]a]", "a\\{1,2\\}*", "^*", "$a", "\u00e9", "(?i)x", "x{,3}", "{", "a{", "\\d"]:
        for flags in [["-E"], []]:
            for option in ["-e", "--prune"]:
                idle(*flags, option, v, "-i", "^$")
    # Filters on the event without a path.
    for words in [["-e", "x"], ["-e", "^$", "-i", ".*"], ["-i", "x"], ["-E", "-e", "a|b"], ["-e", "a+"], ["-I", "-e", "X"], ["-e", "a\\{2\\}"], ["-E", "-e", "a{2}"], ["-e", "*a"],
                  ["--filter-mode", "conjunctive", "-i", "^$"], ["--filter-mode", "conjunctive", "-e", "x", "-i", ".*"], ["--filter-from", "f4"], ["--filter-from", "f5"], ["--event", "NoOp"], ["--event", "0"],
                  ["--event", "7", "-x"], ["--event", "-1"], ["--event", "+4"], ["--event", " 12x"], ["--event", "NoOp", "--event", "Created", "-n"], ["-m", "poll_monitor", "-x"], ["-m", "inotify_monitor", "-n"],
                  ["--no-defer"], ["-v", "-x"], ["--monitor-property", "a=b"], ["--monitor-property", "="], ["--allow-overflow"], ["-rdLb"], ["--prune", "x"], ["-d", "f1"], ["missing-path"], ["f1"],
                  ["-l0.002"], ["--lat=0.002"], ["-l", "  0.002sec"], ["-l", ".002"], ["-l", "2e-3"], ["-l", "+0.002"]]:
        idle(*words)
    # Random clusters and abbreviations.
    rng = random.Random(7)
    longs = ["--rec", "--utc", "--num", "--print0", "--bubble", "--dir", "--foll", "--allow", "--verb", "--event-flags", "--one-per", "--insens", "--exten", "--no-defer", "--batch"]
    for _ in range(80):
        words = ["-" + "".join(rng.sample("0bdEILnorux", rng.randint(1, 4)))] + rng.sample(longs, rng.randint(0, 3))
        rng.shuffle(words)
        if rng.random() < 0.5:
            words.insert(rng.randint(0, len(words)), "f1")
        idle(*words)
    seen, unique = set(), []
    for words, env, mask in out:
        key = (tuple(words), env)
        if key not in seen:
            seen.add(key)
            unique.append((words, env, mask))
    return unique


def prepare(root):
    os.makedirs(f"{root}/w/secret")
    os.chmod(f"{root}/w/secret", 0)
    os.makedirs(f"{root}/o")
    for name, text in [("f1", "+ \\.txt$\r\nnot a filter\n-e (\n"), ("f2", "+e\n+ \n-  \n  x\n-e [\n"), ("f3", "-ex a\n-ie )x(\n"), ("f4", "# none\n\n+ ^$\n- .*\n"), ("f5", "-e a|b\n+i  \\ \nbad")]:
        with open(f"{root}/{name}", "w", newline="") as f:
            f.write(text)


def run_lines(cases, side):
    root = f"{SCRATCH}/{side}"
    prepare(root)
    with open(f"{root}/cases.sh", "w", encoding="utf-8", errors="surrogateescape") as f:
        for i, (words, env, _) in enumerate(cases):
            line = " ".join(["fswatch"] + [quote(w) for w in words])
            f.write(f"{env} {line} </dev/null >o/{i}.out 2>o/{i}.err; echo $? >o/{i}.st\n".lstrip())
    start(side, root, ". ./cases.sh").wait(timeout=600)
    out = []
    for i in range(len(cases)):
        out.append(tuple(open(f"{root}/o/{i}.{x}", "rb").read() if os.path.exists(f"{root}/o/{i}.{x}") else None for x in ("st", "out", "err")))
    return out


def start(side, root, line):
    if side == "ours":
        words = ["env", "-i", f"PATH={BIN}:/usr/bin:/bin", "OMB_UTILITY_REPLAY=1", "LANG=C.UTF-8", "bash", "-c", line]
    else:
        words = [UPSTREAM, root, line]
    return subprocess.Popen(words, cwd=root, stdin=subprocess.DEVNULL, start_new_session=True)


def compare_lines():
    cases = command_lines()
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        ours, theirs = pool.map(lambda side: run_lines(cases, side), ["ours", "theirs"])
    differ = 0
    for (words, env, mask), a, b in zip(cases, ours, theirs):
        def clean(got, side):
            got = tuple(x if x is None else x.replace(f"{SCRATCH}/{side}/".encode(), b"/") for x in got)
            return (got[0], re.sub(rb"[0-9]", b"9", got[1]) if mask and got[1] else got[1], got[2])
        a, b = clean(a, "ours"), clean(b, "theirs")
        # The help is in our own words. What stands before it counts, and that both print it.
        a, b = (tuple(x if x is None else re.sub(rb"(?s)\nUsage:.*", b"\nUsage:", x) for x in got) for got in (a, b))
        if a != b or a[0] is None:
            differ += 1
            print(f"DIFFERS {env} fswatch {shlex.join(words)}\n  ours   {a}\n  theirs {b}")
    print(f"command lines: {len(cases)} compared, {differ} differ")
    return differ


# ---- watches that run

class Files:
    """Changes below the watched directory. Every one is a fixed row of system calls."""

    def __init__(self, root):
        self.root = root

    def at(self, name):
        return f"{self.root}/{name}"

    def create(self, name, text="x"):
        fd = os.open(self.at(name), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
        if text:
            os.write(fd, text.encode())
        os.close(fd)

    def write(self, name, text="more"):
        fd = os.open(self.at(name), os.O_WRONLY | os.O_APPEND)
        os.write(fd, text.encode())
        os.close(fd)

    def chmod(self, name, mode=0o600):
        os.chmod(self.at(name), mode)

    def mkdir(self, name):
        os.mkdir(self.at(name))

    def rmdir(self, name):
        os.rmdir(self.at(name))

    def rename(self, a, b):
        os.rename(self.at(a), self.at(b))

    def remove(self, name):
        os.unlink(self.at(name))

    def symlink(self, target, name):
        os.symlink(target, self.at(name))

    def link(self, a, b):
        os.link(self.at(a), self.at(b))

    def utime(self, name):
        os.utime(self.at(name), (1, 1))

    def read(self, name):
        with open(self.at(name), "rb", buffering=0) as f:
            f.read(100)

    def truncate(self, name):
        os.truncate(self.at(name), 0)

    def fill(self, name, count):
        for i in range(count):
            self.create(f"{name}{i}")


FX = ["-l", "0.1", "--format", "%p|%f"]
PRE = [("create", "w/old.txt"), ("create", "w/mode.txt"), ("create", "w/gone.log"), ("mkdir", "w/sub"), ("create", "w/sub/in.txt"), ("mkdir", "other"), ("create", "other/away.txt")]
ALL = [("create", "w/new.txt"), ("write", "w/new.txt"), ("chmod", "w/mode.txt"), ("rename", "w/old.txt", "w/moved.txt"), ("rename", "other/away.txt", "w/came.txt"), ("rename", "w/came.txt", "other/back.txt"),
       ("remove", "w/gone.log"), ("mkdir", "w/dir"), ("create", "w/dir/deep.txt"), ("remove", "w/dir/deep.txt"), ("rmdir", "w/dir")]
POLL = ["-m", "poll_monitor", "-l", "1"]

# name, arguments, changes, how: `any_order`, `ends` (it stops by itself), `sum` (counts are added up), `gap` between the changes
SCENARIOS = [
    ("create and write", FX + ["w"], [("create", "w/a.txt"), ("write", "w/a.txt"), ("truncate", "w/a.txt")], {}),
    ("an empty file", FX + ["w"], [("create", "w/a.txt", "")], {}),
    ("chmod and utime", FX + ["w"], [("chmod", "w/mode.txt"), ("utime", "w/mode.txt"), ("chmod", "w/sub", 0o700)], {}),
    ("rename in", FX + ["w"], [("rename", "other/away.txt", "w/came.txt")], {}),
    ("rename out", FX + ["w"], [("rename", "w/old.txt", "other/went.txt")], {}),
    ("rename within", FX + ["w"], [("rename", "w/old.txt", "w/moved.txt")], {}),
    ("remove", FX + ["w"], [("remove", "w/gone.log"), ("remove", "w/sub/in.txt"), ("rmdir", "w/sub")], {}),
    ("links", FX + ["w"], [("symlink", "old.txt", "w/soft"), ("link", "w/old.txt", "w/hard"), ("remove", "w/hard"), ("remove", "w/soft")], {}),
    ("everything, flat", FX + ["w"], ALL, {}),
    ("everything, recursive", FX + ["-r", "w"], ALL, {}),
    ("everything, below the current directory", FX + ["-r", "."], ALL, {"cwd": "w"}),
    ("everything, with a slash behind", FX + ["-r", "w/"], ALL, {}),
    ("everything, through ..", FX + ["-r", "w/../w/./"], ALL, {}),
    ("flags as numbers", ["-l", "0.1", "-n", "-r", "w"], ALL, {}),
    ("flags as words", ["-l", "0.1", "-x", "-r", "w"], ALL, {}),
    ("only paths", ["-l", "0.1", "-r", "w"], ALL, {}),
    ("NUL behind records", ["-l", "0.1", "-0x", "-r", "w"], ALL, {}),
    ("separator", ["-l", "0.1", "-x", "--event-flag-separator=, ", "-r", "w"], ALL, {}),
    ("the ids of renames", ["-l", "0.1", "-r", "--format", "%c %p", "w"], ALL + [("rename", "w/moved.txt", "w/again.txt")], {"ids": True}),
    ("times", ["-l", "0.1", "-t", "-f", "%Y at", "-x", "w"], ALL, {}),
    ("times in UTC", ["-l", "0.1", "-tu", "-f", "%Z", "w"], ALL, {}),
    ("new directories one by one", FX + ["-r", "w"], [("mkdir", "w/p"), ("mkdir", "w/p/q"), ("create", "w/p/q/r.txt"), ("rename", "w/p", "w/s"), ("create", "w/s/q/t.txt"), ("rename", "w/s", "other/s"), ("create", "other/s/q/u.txt")], {}),
    ("a full directory moved in", FX + ["-r", "w"], [("rename", "other/tree", "w/tree"), ("write", "w/tree/a/b.txt"), ("remove", "w/tree/a/b.txt")],
     {"pre": [("mkdir", "other/tree"), ("mkdir", "other/tree/a"), ("create", "other/tree/a/b.txt")], "any_order": True}),
    ("new directories without -r", FX + ["w"], [("mkdir", "w/p"), ("mkdir", "w/p/q"), ("create", "w/p/q/r.txt")], {}),
    ("exclude", FX + ["-r", "-e", "\\.txt$", "w"], ALL, {}),
    ("exclude and include", FX + ["-r", "-e", ".*", "-i", "\\.txt$", "w"], ALL, {}),
    ("include alone", FX + ["-r", "-i", "dir", "w"], ALL, {}),
    ("extended, any case", FX + ["-r", "-E", "-I", "-e", "(NEW|MOVED)\\.txt$", "w"], ALL, {}),
    ("conjunctive", FX + ["-r", "--filter-mode", "conjunctive", "-i", "\\.txt$", "-e", "/dir/", "w"], ALL, {}),
    ("filters from a file", FX + ["-r", "--filter-from", "filters", "w"], ALL, {"pre": [("create", "filters", "# mine\n-e \\.(txt|log)$\n+ moved\nbad line\n")]}),
    ("prune", FX + ["-r", "--prune", "/sub$", "w"], ALL + [("create", "w/sub/x.txt"), ("create", "w/x.txt")], {}),
    ("prune a new one", FX + ["-r", "--prune", "/skip", "w"], [("mkdir", "w/skip"), ("create", "w/skip/x.txt"), ("mkdir", "w/keep"), ("create", "w/keep/x.txt")], {}),
    ("event by name", ["-l", "0.1", "-x", "--event", "Removed", "--event", "Created", "-r", "w"], ALL, {}),
    ("event by number", ["-l", "0.1", "-x", "--event", "12", "-r", "w"], ALL, {}),
    ("event IsDir", ["-l", "0.1", "-n", "--event", "IsDir", "-r", "w"], ALL, {}),
    ("batch marker", ["-l", "0.1", "--batch-marker", "w"], [("mkdir", "w/a"), ("rmdir", "w/a"), ("chmod", "w/mode.txt")], {}),
    ("batch marker of one's own", ["-l", "0.1", "--batch-marker=END", "-x", "-e", "/a$", "w"], [("mkdir", "w/a"), ("rmdir", "w/a"), ("chmod", "w/mode.txt")], {}),
    ("counts", ["-l", "0.1", "-o", "w"], [("mkdir", "w/a"), ("rmdir", "w/a"), ("chmod", "w/mode.txt")], {}),
    ("counts of everything", ["-l", "0.1", "-o", "-r", "w"], ALL, {"sum": True}),
    ("bubble", ["-l", "0.1", "-b", "-x", "w"], [("mkdir", "w/a"), ("rmdir", "w/a"), ("chmod", "w/mode.txt")], {}),
    ("bubble a row of writes", ["-l", "3", "-bx", "w"], [("mkdir", "w/first"), ("create", "w/z.txt"), ("write", "w/z.txt"), ("create", "w/a.txt"), ("chmod", "w/z.txt")], {"gap": 0.3, "last": 4}),
    ("one event", ["-l", "0.1", "-1", "-x", "w"], [("mkdir", "w/a"), ("mkdir", "w/b")], {"ends": True}),
    ("one event, counted", ["-l", "0.1", "-1o", "--batch-marker", "w"], [("mkdir", "w/a"), ("mkdir", "w/b")], {"ends": True}),
    ("one event that passes the filters", ["-l", "0.1", "-1", "-x", "-e", "/a$", "w"], [("mkdir", "w/a"), ("mkdir", "w/b"), ("mkdir", "w/c")], {"ends": True}),
    ("a watched file", FX + ["w/old.txt"], [("write", "w/old.txt"), ("chmod", "w/old.txt"), ("create", "w/tmp"), ("rename", "w/tmp", "w/old.txt"), ("remove", "w/old.txt"), ("create", "w/old.txt")], {}),
    ("a file that is not there yet", FX + ["w/late.txt"], [("create", "w/late.txt"), ("write", "w/late.txt")], {}),
    ("a file and its directory", FX + ["w", "w/old.txt"], [("write", "w/old.txt"), ("create", "w/x")], {}),
    ("a path below a directory that comes later", FX + ["-r", "n/m"], [("mkdir", "n"), ("mkdir", "n/m"), ("create", "n/m/x.txt")], {"gap": 0.9, "wait": 1.0}),
    ("two directories", FX + ["w/sub", "other"], [("create", "w/sub/x"), ("create", "other/y"), ("rename", "w/sub/x", "other/x"), ("create", "w/z")], {}),
    ("nested roots", FX + ["-r", "w", "w/sub"], [("create", "w/sub/x"), ("create", "w/y")], {}),
    ("the watched directory goes away", FX + ["w/sub"], [("remove", "w/sub/in.txt"), ("rmdir", "w/sub"), ("mkdir", "w/sub"), ("create", "w/sub/again.txt")], {"gap": 0.9}),
    ("the watched directory is renamed", FX + ["-r", "w/sub"], [("rename", "w/sub", "w/sub9"), ("create", "w/sub9/x"), ("mkdir", "w/sub"), ("create", "w/sub/y")], {"gap": 0.9}),
    ("-d leaves files out", FX + ["-d", "w/old.txt", "w/sub"], [("write", "w/old.txt"), ("write", "w/sub/in.txt")], {}),
    ("links are not followed", FX + ["-r", "w"], [("create", "other/x"), ("create", "w/y")], {"pre": [("symlink", "../other", "w/link")]}),
    ("links are followed", FX + ["-r", "-L", "w"], [("create", "other/x"), ("create", "w/y")], {"pre": [("symlink", "../other", "w/link")]}),
    ("a link as the path", FX + ["link"], [("create", "w/x"), ("chmod", "w/x")], {"pre": [("symlink", "w", "link")]}),
    ("accesses", FX + ["-a", "w/sub"], [("read", "w/sub/in.txt"), ("write", "w/sub/in.txt")], {}),
    ("names with blanks and more", FX + ["-r", "w"], [("create", "w/a b"), ("create", "w/\u00e9|x"), ("create", "w/nl\nx"), ("create", "w/\udcff")], {}),
    ("many files at once", FX + ["-r", "w"], [("fill", "w/many", 400)], {}),
    ("poll: everything", POLL + ["--format", "%p|%f", "-r", "w"], ALL, {"any_order": True, "gap": 2.5}),
    ("poll: a file", POLL + ["-x", "w/old.txt"], [("write", "w/old.txt"), ("chmod", "w/old.txt"), ("remove", "w/old.txt"), ("create", "w/old.txt")], {"gap": 2.5}),
    ("poll: links and types", POLL + ["-x", "w"], [("symlink", "old.txt", "w/soft"), ("link", "w/old.txt", "w/hard"), ("remove", "w/gone.log"), ("mkdir", "w/gone.log")], {"any_order": True, "gap": 2.5}),
    ("poll: prune is not asked", POLL + ["-x", "-r", "--prune", "/sub$", "w"], [("create", "w/sub/x.txt")], {"any_order": True, "gap": 2.5}),
    ("poll: one event", POLL + ["-1", "-x", "w"], [("mkdir", "w/a")], {"ends": True, "gap": 2.5}),
    ("poll: counts", POLL + ["-o", "w"], [("mkdir", "w/a"), ("mkdir", "w/b"), ("rmdir", "w/a")], {"sum": True, "gap": 2.5}),
]


def watches(ino):
    """Whether some inotify instance of ours watches the inode."""
    needle = f" ino:{ino:x} "
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            for fd in os.listdir(f"/proc/{pid}/fdinfo"):
                with open(f"/proc/{pid}/fdinfo/{fd}") as f:
                    if needle in f.read():
                        return True
        except OSError:
            pass
    return False


def size(path):
    try:
        return os.stat(path).st_size
    except OSError:
        return -1


def run_scenario(number, scenario, side):
    name, args, changes, how = scenario
    root = f"{SCRATCH}/live-{number}-{side}"
    os.mkdir(root)
    files = Files(root)
    os.mkdir(f"{root}/w")
    for verb, *rest in PRE + how.get("pre", []):
        getattr(files, verb)(*rest)
    os.mkdir(f"{root}/o")
    line = " ".join(["fswatch"] + [quote(a) for a in args])
    out, err, status = f"{root}/o/out", f"{root}/o/err", f"{root}/o/st"
    move = f"cd {how['cwd']}; " if "cwd" in how else ""
    p = start(side, root, f"{move}{line} >{out} 2>{err}; echo $? >{status}")
    try:
        polls = "poll_monitor" in args
        end = time.time() + 60
        while size(out) < 0 and time.time() < end:
            time.sleep(0.02)
        if polls:
            time.sleep(2)
        else:
            # The path itself, or the directory of a file or of what is not there yet.
            watched = [a for a in args if os.path.exists(f"{root}/{how.get('cwd', '.')}/{a}") and not a.startswith("-") and a != "filters"] or ["."]
            spots = [f"{root}/{how.get('cwd', '.')}/{a}" for a in watched]
            if "-d" in args:
                spots = [s for s in spots if os.path.isdir(s)]
            if not all(os.path.exists(f"{root}/{a}") for a in args if a.startswith(("w/", "n/"))):
                spots = [f"{root}/w"] if "w/late.txt" in args else []
            for spot in spots:
                spot = spot if os.path.isdir(spot) else os.path.dirname(spot)
                while not watches(os.stat(spot).st_ino) and time.time() < end:
                    time.sleep(0.05)
            time.sleep(how.get("wait", 0.3))
        for verb, *rest in changes:
            getattr(files, verb)(*rest)
            time.sleep(how.get("gap", 0.35))
        time.sleep(how.get("last", 0))
        if how.get("ends"):
            while size(status) <= 0 and time.time() < end:
                time.sleep(0.05)
        last = -1
        while size(out) != last:
            last = size(out)
            time.sleep(1.5 if polls else 0.7)
    finally:
        os.killpg(p.pid, signal.SIGKILL)
        p.wait()

    def read(path):
        return open(path, "rb").read().replace(root.encode(), b"") if os.path.exists(path) else b""
    got = read(out)
    if how.get("sum"):
        got = str(sum(int(n) for n in got.split())).encode()
    if how.get("ids"):
        seen = {b"0": b"0"}
        got = b"\n".join(seen.setdefault(line.split(b" ")[0], b"#%d" % len(seen)) + line[line.index(b" "):] if b" " in line else line for line in got.split(b"\n"))
    if how.get("any_order"):
        got = b"\n".join(sorted(got.split(b"\n")))
    return got, read(err), read(status)


def compare_live():
    picked = [(i, s) for i, s in enumerate(SCENARIOS) if ONLY is None or ONLY in s[0]]
    differ = 0
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        runs = [(s, pool.submit(run_scenario, i, s, "ours"), pool.submit(run_scenario, i, s, "theirs")) for i, s in picked]
        for s, a, b in runs:
            a, b = a.result(), b.result()
            quiet = not a[0]
            if a != b or quiet:
                differ += a != b
                print(f"{'DIFFERS' if a != b else 'SAID NOTHING'} {s[0]}: fswatch {shlex.join(s[1])}")
                if a != b:
                    print("  ours   " + a[0].decode(errors="replace").replace("\n", "\n         "), a[1:], "\n  theirs " + b[0].decode(errors="replace").replace("\n", "\n         "), b[1:])
    print(f"watches: {len(picked)} compared, {differ} differ")
    return differ


if __name__ == "__main__":
    os.makedirs(BIN)
    with open(f"{BIN}/fswatch", "w") as f:
        f.write(f"#!/bin/sh\nexec {shlex.quote(os.path.realpath(DISPATCH))} fswatch \"$@\"\n")
    os.chmod(f"{BIN}/fswatch", 0o755)
    wrong = 0 if ONLY else compare_lines()
    wrong += compare_live()
    sys.exit(1 if wrong else 0)
