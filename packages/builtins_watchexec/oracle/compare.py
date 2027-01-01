#!/usr/bin/env python3
"""Compares this `watchexec` with omp's own: `compare.py OMP_SHELL PROGRAM SCRATCH [--seed N] [--only TEXT]`.

OMP_SHELL is a program that runs a command line in omp's shell, behind the fence of `scripts/offline`: `OMP_SHELL DIR COMMAND`.
PROGRAM is `dispatch.blood.in`, built as a program: copy it as `dispatch.blood` into a scratch copy of this package whose manifest has
`entry: "omb_builtins_watchexec.dispatch.main"`. SCRATCH is a directory to work in.

First come command lines that end at once: made at random from every option with good and bad values, and from a list. Then come live
runs: a project directory each, in which both do the same while files change. Both say how many cases there were and which differ.
"""

import argparse
import os
import pathlib
import random
import re
import shlex
import shutil
import subprocess
import sys
import time

parser = argparse.ArgumentParser()
parser.add_argument("omp_shell")
parser.add_argument("program")
parser.add_argument("scratch", type=pathlib.Path)
parser.add_argument("--seed", type=int, default=1)
parser.add_argument("--random", type=int, default=400)
parser.add_argument("--only", default="")
given = parser.parse_args()

ENV = {"PATH": "/usr/bin:/bin", "HOME": str(given.scratch / "home"), "TMPDIR": str(given.scratch / "tmp")}
for name in ("home", "tmp"):
    (given.scratch / name).mkdir(parents=True, exist_ok=True)
pick = random.Random(given.seed)

# ---- Command lines that end at once ----

SPANS = ["1ms", "0", "20ms", "1ms 2us", "5", "0.5", "1h 30min", "abc", "", "5 parsecs", "5s x", "1.2.3s", "1e400", "1e30", "-1", "inf", "NaN", ".5", "7.", "+3", "  2ms ", "3 ms", "5M", "5y 1w", "9999999999999y"]
SIGNALS = ["TERM", "sigint", "usr1", "9", "64", "65", "0", "-3", "BOGUS", "SIG", "", " hup ", "Rtmin", "+9", "SIGSIGTERM"]
VALUES = {
    "--delay-run": ["1ms", "0", "5", "x", "", "0.001"], "--env": ["A=1", "A", "", "=", "A=b=c", "=x"], "-E": ["A=1", "A", "B=ü"], "--shell": ["none", "sh", "sh -u", "", " none ", "no-such-shell"],
    "--stop-signal": SIGNALS, "--stop-timeout": SPANS, "--workdir": [".", "sub", ""], "--wrap-process": ["group", "session", "none", "x", "Group"], "-d": SPANS, "--debounce": SPANS,
    "--emit-events-to": ["environment", "stdio", "file", "json-stdio", "json-file", "none", "env", ""], "-o": ["queue", "do-nothing", "restart", "signal", "nothing"], "--on-busy-update": ["queue", "busy"],
    "-s": SIGNALS, "--signal": SIGNALS, "-e": ["rs", "rs,toml", ",", ".rs", ""], "--exts": ["c,h"], "-f": ["*.rs", "", "["], "--filter": ["a/**"], "--filter-file": ["filters", "missing", "", "sub"],
    "--fs-events": ["create", "create,modify", "access", "touch", "create,", ""], "-i": ["*.log", ""], "--ignore": ["x"], "--ignore-file": ["filters", "missing", ""], "--project-origin": [".", "missing", ""],
    "-w": [".", "sub", "missing", "file", "", "/dev/null"], "--watch": ["sub"], "-W": ["sub", "missing", "/dev/null"], "--watch-non-recursive": ["."], "-F": ["list", "badlist", "missing", "empty", "-"], "--watch-file": ["list"],
    "--color": ["auto", "always", "never", "yes"], "--completions": ["bash", "zsh", "fish", "ksh", ""],
}
OPTIONAL = {"--poll": ["", "=5s", "=x", "=", "=1", " 2s", " x"], "--force-poll": ["", "=5ms"], "--clear": ["", "=reset", "=x", " clear"], "-c": ["", "=clear", "=all", " reset"], "--log-file": ["=l.json", " l.json", ""]}
FLAGS = """-1 -n --no-shell --no-environment --no-process-group -p --postpone -r --restart --stdin-quit --ignore-nothing --no-default-ignore --no-discover-ignore --no-global-ignore --no-meta
--no-project-ignore --no-vcs-ignore --no-ignore --print-events --bell -q --quiet --timings --only-emit-events --manual -h --help -V --version --bogus --socket=1 --sto -Z --no-such --pol -x""".split()
# `$$` is the shell itself in omp's, and a program of its own here.
COMMANDS = [["true"], ["false"], ["echo", "a  b", "c"], ["echo a  b"], ["sh -c 'exit 3'"], ["--", "echo", "-c"], ["--", "true"], ["sh", "-c", "exit 4"], ["-n", "no-such-program", "x"], ["-n", "./sub"], [""], [], ["@args"], ["@args", "more"], ["@missing"], ["@wrong"], ["@"], ["exec sh -c 'kill -9 $$'"], ["echo $A$B$C"], ["cat"]]


def at_random():
    words = []
    # Most of the lines run a command, and so show more than the first error.
    rare = pick.random() < 0.35
    for _ in range(pick.choice([0, 1, 1, 2, 2, 3, 4])):
        kind = pick.random()
        if kind < 0.6:
            name = pick.choice(list(VALUES))
            value = pick.choice(VALUES[name] if rare else VALUES[name][:3])
            if name.startswith("--") and pick.random() < 0.5:
                words.append(f"{name}={value}")
            elif not name.startswith("--") and value and pick.random() < 0.4:
                words.append(name + value)
            else:
                words.append(name)
                if not (rare and pick.random() < 0.05):
                    words.append(value)
        elif kind < 0.7:
            name = pick.choice(list(OPTIONAL))
            value = pick.choice(OPTIONAL[name])
            words += [name, value[1:]] if value.startswith(" ") else [name + value]
        else:
            words.append(pick.choice(FLAGS if rare else FLAGS[:29]))
    words += pick.choice(COMMANDS if rare else COMMANDS[:9])
    # One run, and without one the end of the input ends it. It would end a run that starts at once too, now and then.
    if any(w.startswith(("-p", "--po", "--only", "--stdin")) for w in words):
        words = [w for w in ("-p", "--stdin-quit") if w not in words] + words
    return ["-1"] + words


LISTED = [["-h"], ["--help"], ["-V"], ["--version"], ["--manual"], [], ["--manual", "true"], ["--manual", "--completions", "zsh"], ["-hV"], ["-qh"], ["-1", "true", "-h"], ["--completions"], ["-e"], ["--poll"], ["-1rc", "true"], ["-1c", "reset", "true"]]
LISTED += [["--completions", shell] for shell in ("bash", "elvish", "fish", "nu", "powershell", "zsh", "Bash", "ksh")]
LISTED += [["-1", "-j", "true", "true"], ["-1", "-j", "foo(", "true"], ["-1", "-j", "@prog", "true"], ["-1", "-j", "@missing", "true"], ["--only-emit-events", "true"], ["--only-emit-events", "-p", "--stdin-quit"], ["-p", "--stdin-quit", "true"]]
LISTED += [["-p", "--stdin-quit", "--stop-timeout", span, "true"] for span in SPANS + ["1d 2h 3m 4s 5ms", "90s", "36h"]]
LISTED += [["-1", f"-v{'v' * n}", "true"] for n in range(3)] + [["-1", "--stop-signal", signal, "true"] for signal in SIGNALS]


def fill(root):
    shutil.rmtree(root, ignore_errors=True)
    (root / "sub").mkdir(parents=True)
    (root / ".git").mkdir()
    for name, text in {"filters": "# a\n*.rs\n\n", "file": "", "list": "sub\n\nfile\n", "badlist": "sub\nmissing\n", "empty": "", "args": "-1\n-q\necho\nfrom args\n", "wrong": "--bogus\n", "prog": "true\n"}.items():
        (root / name).write_text(text)


def plain(text, root):
    text = text.replace(str(root), "ROOT")
    text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z", "TIME", text)
    # What the shells themselves say: omp's runs a line in its own shell, and the program here gives it to `/bin/sh`.
    text = re.sub(r"(?m)^(?:bash: line 1|/bin/sh: 1): (.*): (?:command )?not found$", r"\1: not found", text)
    text = re.sub(r"(?m)^User defined signal 1\n", "", text)
    return re.sub(r"lasted [0-9.]+(ns|µs|ms|s)\b", "lasted TIME", text)


def run_ours(root, line, **more):
    # omp's shell has its own idea of the name of a missing command, and no message for one that a signal ended.
    shim = given.scratch / "bin"
    shim.mkdir(exist_ok=True)
    if not (shim / "watchexec").exists():
        (shim / "watchexec").symlink_to(pathlib.Path(given.program).resolve())
    return subprocess.Popen(["bash", "-c", line], cwd=root, env={**ENV, "PATH": f"{shim}:{ENV['PATH']}", "PWD": str(root)}, start_new_session=True, **more)


def run_theirs(root, line, **more):
    return subprocess.Popen([given.omp_shell, str(root), line], start_new_session=True, **more)


def compare_lines():
    seen, cases = set(), []
    for words in LISTED + [at_random() for _ in range(given.random * 2)]:
        key = tuple(words)
        if key not in seen and not any("\0" in w for w in words):
            seen.add(key)
            cases.append(words)
    cases = [c for c in cases[: len(LISTED) + given.random] if given.only in shlex.join(c)]
    results = []
    for who, run in (("theirs", run_theirs), ("ours", run_ours)):
        root = given.scratch / who / "p"
        out = given.scratch / who / "o"
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
        fill(root)
        script = [f"watchexec {shlex.join(words)} </dev/null >{out}/{i}.out 2>{out}/{i}.err; echo $? >{out}/{i}.status; rm -f l.json" for i, words in enumerate(cases)]
        (given.scratch / who / "lines").write_text("\n".join(script) + "\n")
        run(root, f". {given.scratch / who / 'lines'}", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).wait(900)
        results.append([[plain((out / f"{i}.{part}").read_text() if (out / f"{i}.{part}").exists() else "(none)", root) for part in ("status", "out", "err")] for i in range(len(cases))])
    ways = {}
    differ = 0
    for words, theirs, ours in zip(cases, *results):
        ways[theirs[0].strip()] = ways.get(theirs[0].strip(), 0) + 1
        if theirs != ours:
            differ += 1
            print(f"DIFF watchexec {shlex.join(words)}")
            for name, a, b in zip(("status", "out", "err"), theirs, ours):
                if a != b:
                    print(f"  {name}: omp {a[:300]!r}\n  {' ' * len(name)}  omb {b[:300]!r}")
    print(f"{len(cases)} command lines, {differ} differ; statuses {dict(sorted(ways.items()))}")
    return differ


# ---- Live runs ----

LOOP = "while :; do sleep 0.02; done"
GO = "while [ ! -e {go} ]; do sleep 0.02; done"


class Live:
    """One run. Its steps are methods; the end of standard input ends it unless it ends itself."""

    def __init__(self, run, base, files, args):
        self.root, self.out, self.err, self.status = base / "p", base / "out", base / "err", base / "status"
        self.go = base / "go"
        shutil.rmtree(base, ignore_errors=True)
        (self.root / ".git").mkdir(parents=True)
        for name, text in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        words = [w.replace("{go}", str(self.go)).replace("{root}", str(self.root)) for w in args]
        line = f"watchexec --stdin-quit -v {shlex.join(words)} >{self.out} 2>{self.err}; echo $? >{self.status}"
        self.process = run(self.root, line, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.said(" watching with ", 1, True)

    def said(self, text, times=1, errors=False):
        end = time.monotonic() + 20
        while time.monotonic() < end:
            file = self.err if errors else self.out
            if file.exists() and file.read_text().count(text) >= times:
                return
            if self.process.poll() is not None:
                break
            time.sleep(0.01)
        raise TimeoutError(f"{text!r} was not said {times} times; {self.out.read_text()!r} {self.err.read_text()!r}")

    def ran(self, times):
        self.said("[Command ", times, True)

    def write(self, name, text="changed"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def rest(self, seconds=0.5):
        time.sleep(seconds)

    def end(self):
        self.process.stdin.close()
        self.over()

    def over(self):
        self.process.wait(30)

    def plain(self, text, root):
        return plain(text, root).replace(str(self.go), "GO")

    def told(self):
        plain = self.plain
        return [self.status.read_text(), plain(self.out.read_text(), self.root), "\n".join(row for row in plain(self.err.read_text(), self.root).split("\n") if " INFO " not in row and " DEBUG " not in row)]


def one_change(name):
    def steps(r):
        r.write(name)
        r.ran(1)
        r.end()
    return steps


def none_then(names, last="go.trigger"):
    """Changes that must not count, and then one that does."""
    def steps(r):
        for name in names:
            r.write(name)
        r.rest()
        r.write(last)
        r.ran(1)
        r.end()
    return steps


def busy(r):
    r.said("start\n")
    r.write("a.trigger")
    r.said("[EVENT ", 1, True)
    r.write("b.trigger")
    r.rest()
    r.go.write_text("")
    r.rest(0.8)
    r.end()


def restarted(r):
    r.said("start\n")
    r.write("a.trigger")
    r.said("start\n", 2)
    r.rest()
    r.end()


def renamed(r):
    (r.root / "old.trigger").rename(r.root / "new.trigger")
    r.ran(1)
    r.end()


def removed(r):
    (r.root / "old.trigger").unlink()
    r.ran(1)
    r.end()


def moded(r):
    (r.root / "old.trigger").chmod(0o600)
    r.rest()
    r.write("go.trigger")
    r.ran(1)
    r.end()


def signalled(r):
    r.said("start\n")
    r.write("a.trigger")
    r.said("got\n")
    r.rest()
    r.end()


def at_once(r):
    r.over()


SHOW = "env | grep ^WATCHEXEC_ | sort; echo ran"
P = ["-p", "-d", "300ms"]
E = [*P, "-e", "trigger"]
OLD = {"old.trigger": "x"}
IGNORE = {".gitignore": "ignored/\n*.tmp.trigger\n!keep.tmp.trigger\n", "deep/.gitignore": "/here.trigger\n"}
TRAP = "trap 'echo got' USR1; echo start; " + LOOP
SCENES = {
    "extension": (OLD, [*E, "echo ran"], none_then(["notes.txt", "trigger"])),
    "two extensions": ({}, [*P, "-e", "a,.b", "echo ran"], none_then(["x.c", "a", ".a"], "x.b")),
    "filter": ({}, [*P, "-f", "*.trigger", "echo ran"], none_then(["notes.txt"])),
    "filter below the origin": ({}, [*P, "-f", "/docs/**", "echo ran"], none_then(["sub/docs/a", "x"], "docs/a/b")),
    "filter file": ({"filters": "# comment\n*.trigger\n"}, [*P, "--filter-file", "filters", "echo ran"], none_then(["notes.txt"])),
    "ignore": ({}, [*E, "-i", "skip*", "-i", "/top/**", "echo ran"], none_then(["skip.trigger", "sub/skipped.trigger", "top/a.trigger"])),
    "default ignores": ({}, [*P, "--fs-events", "create", "echo ran"], none_then([".git/x", ".x.swp", "a.pyc", "#x#", ".#y", "watchexec.1.log", ".DS_Store"], "go.trigger")),
    "no default ignores": ({}, [*E, "--no-default-ignore", "--no-discover-ignore", "echo ran"], one_change(".git/x.trigger")),
    ".gitignore": (IGNORE, [*E, "echo ran"], none_then(["ignored/x.trigger", "a.tmp.trigger", "deep/here.trigger"], "deep/keep.tmp.trigger")),
    ".ignore": ({".ignore": "scratch/\n"}, [*E, "echo ran"], none_then(["scratch/x.trigger"])),
    "ignore file": ({"mine": "no*\n"}, [*E, "--ignore-file", "mine", "echo ran"], none_then(["no.trigger"])),
    "--no-vcs-ignore": (IGNORE, [*E, "--no-vcs-ignore", "echo ran"], one_change("ignored/x.trigger")),
    "--no-project-ignore": (IGNORE, [*E, "--no-project-ignore", "echo ran"], one_change("a.tmp.trigger")),
    "--ignore-nothing": (IGNORE, [*E, "--ignore-nothing", "echo ran"], one_change(".git/x.trigger")),
    "git exclude file": ({".git/info/exclude": "out.trigger\n"}, [*E, "echo ran"], none_then(["out.trigger"])),
    "a watched file": ({"config": "", "other": ""}, ["-p", "-d", "300ms", "-w", "config", "-e", "trigger", "echo ran"], none_then(["other"], "config")),
    "two watched directories": ({"a/x": "", "b/x": "", "c/x": ""}, [*E, "-w", "a", "-w", "b", "echo ran"], none_then(["c/x.trigger"], "b/deep/x.trigger")),
    "not recursive": ({"a/deep/x": ""}, [*E, "-W", "a", "echo ran"], none_then(["a/deep/x.trigger"], "a/x.trigger")),
    "list of paths": ({"list": "a\n", "a/x": ""}, [*E, "-F", "list", "echo ran"], none_then(["x.trigger"], "a/x.trigger")),
    "environment": (OLD, [*E, "--emit-events-to=environment", SHOW], one_change("sub/a.trigger")),
    "environment of a rename": (OLD, [*E, "--emit-events-to=environment", SHOW], renamed),
    "stdio": (OLD, [*E, "--emit-events-to=stdio", "cat; echo ran"], one_change("old.trigger")),
    "stdio of a new file": ({}, [*E, "--emit-events-to=stdio", "cat; echo ran"], one_change("new.trigger")),
    "json-stdio": (OLD, [*E, "--emit-events-to=json-stdio", "cat; echo ran"], removed),
    "json-stdio of a rename": (OLD, [*E, "--emit-events-to=json-stdio", "cat; echo ran"], renamed),
    "file": (OLD, [*E, "--emit-events-to=file", 'cat "$WATCHEXEC_EVENTS_FILE"; echo ran'], one_change("old.trigger")),
    "json-file": (OLD, [*E, "--emit-events-to=json-file", 'cat "$WATCHEXEC_EVENTS_FILE"; echo ran'], one_change("old.trigger")),
    "none": (OLD, [*E, "--emit-events-to=none", SHOW], one_change("old.trigger")),
    "only events": (OLD, ["-d", "300ms", "-e", "trigger", "--only-emit-events"], lambda r: (r.write("old.trigger"), r.said("\n"), r.rest(), r.end())),
    "only events as text": (OLD, ["-d", "300ms", "-e", "trigger", "--only-emit-events", "--emit-events-to=stdio"], lambda r: (r.write("old.trigger"), r.said("\n"), r.rest(), r.end())),
    "--print-events": (OLD, [*E, "--print-events", "echo ran"], removed),
    "metadata": (OLD, [*E, "--print-events", "--fs-events", "metadata", "echo ran"], lambda r: ((r.root / "old.trigger").chmod(0o600), r.ran(1), r.end())),
    "--no-meta": (OLD, [*E, "--print-events", "--no-meta", "echo ran"], moded),
    "remove events only": (OLD, [*E, "--print-events", "--fs-events", "remove", "echo ran"], lambda r: (r.write("old.trigger"), r.rest(), (r.root / "old.trigger").unlink(), r.ran(1), r.end())),
    "access events": (OLD, [*E, "--print-events", "--fs-events", "access", "echo ran"], one_change("old.trigger")),
    "do nothing while busy": ({}, ["-d", "20ms", "--print-events", "--fs-events", "create", "-e", "trigger", f"echo start; {GO}; echo end"], busy),
    "queue": ({}, ["-d", "20ms", "--print-events", "--fs-events", "create", "-o", "queue", "-e", "trigger", f"echo start; {GO}; echo end"], busy),
    "restart": ({}, ["-r", "--fs-events", "create", "-e", "trigger", "echo start; exec sleep 100"], restarted),
    "restart with a stop signal": ({}, ["-r", "--stop-signal", "USR1", "--fs-events", "create", "-e", "trigger", "trap 'echo got; exit 5' USR1; echo start; " + LOOP], restarted),
    "restart of a deaf command": ({}, ["-r", "--stop-timeout", "300ms", "--fs-events", "create", "-e", "trigger", "trap '' TERM; echo start; " + LOOP], restarted),
    "restart without a timeout": ({}, ["-o", "restart", "--stop-timeout", "0s", "--fs-events", "create", "-e", "trigger", "trap '' TERM; echo start; " + LOOP], restarted),
    "signal": ({}, ["-s", "usr1", "--stop-timeout", "200ms", "--fs-events", "create", "-e", "trigger", TRAP], signalled),
    "signal as the busy mode": ({}, ["-o", "signal", "--stop-signal", "USR1", "--stop-timeout", "200ms", "--fs-events", "create", "-e", "trigger", TRAP], signalled),
    "postponed and delayed": ({}, [*E, "--delay-run", "200ms", "echo ran"], one_change("a.trigger")),
    "a delayed run": ({}, ["--delay-run", "300ms", "-1", "echo", "ran"], at_once),
    "status": ({}, ["-1", "--fs-events", "create", "exit 7"], at_once),
    "status after a change": ({}, [*E, "-1", "exit 9"], lambda r: (r.write("a.trigger"), r.over())),
    "status of a signal": ({}, [*E, "-1", "exec sh -c 'kill -INT $$'"], lambda r: (r.write("a.trigger"), r.over())),
    "no such program": ({}, ["-1", "-n", "no-such-program-here", "a"], at_once),
    "arguments": ({}, [*E, "-n", "--", "printf", "%s|", "a  b", "$HOME", "*"], one_change("a.trigger")),
    "one word without a shell": ({}, [*E, "--shell=none", "printf '%s|' 'a  b' c\\ d *"], one_change("a.trigger")),
    "another shell": ({}, [*E, "--shell", "sh -u", 'echo "${UNSET-unset}" "$0"'], one_change("a.trigger")),
    "a working directory": ({"sub/x": ""}, [*E, "--workdir", "sub", "-n", "--", "ls"], one_change("a.trigger")),
    "variables": ({}, [*E, "-E", "A=1", "-E", "B=x=y", "echo $A $B"], one_change("a.trigger")),
    "quiet with a bell": ({}, [*E, "-q", "--bell", "exit 1"], lambda r: (r.write("a.trigger"), r.said("\a"), r.end())),
    "colours": ({}, [*E, "--color=always", "exit 1"], one_change("a.trigger")),
    "polling": (OLD, ["-p", "--poll=100ms", "-d", "300ms", "--fs-events", "create", "--print-events", "-e", "trigger", "echo ran"], one_change("a.trigger")),
    "a filter program": ({}, [*E, "-j", 'any(.tags[]; .simple == "create")', "-j", 'any(.tags[]; (.absolute // "") | endswith("b.trigger"))', "--print-events", "echo ran"], lambda r: (r.write("a.trigger"), r.rest(1), r.write("b.trigger"), r.ran(1), r.end())),
    "the origin": ({"in/a/x": "", "in/.ignore": "a/no.trigger\n"}, [*E, "--project-origin", "in", "-w", "in/a", "echo ran"], none_then(["in/a/no.trigger"], "in/a/yes.trigger")),
    "an events file goes away": ({}, [*E, "--emit-events-to=file", 'echo "$WATCHEXEC_EVENTS_FILE" >{go}'], lambda r: (r.write("a.trigger"), r.ran(1), r.rest(0.2), r.out.write_text(str(os.path.exists(r.go.read_text().strip()))), r.end())),
    "a new directory": ({}, [*E, "echo ran"], lambda r: ((r.root / "n/e/w").mkdir(parents=True), r.rest(), r.write("n/e/w/x.trigger"), r.ran(1), r.end())),
    "an ignore file that changes": ({".gitignore": ""}, [*E, "echo ran"], lambda r: (r.write(".gitignore", "no.trigger\n"), r.rest(), r.write("no.trigger"), r.rest(), r.write("yes.trigger"), r.ran(1), r.end())),
}


def compare_scenes():
    differ, scenes = 0, {k: v for k, v in SCENES.items() if given.only in k}
    for name, (files, args, steps) in scenes.items():
        # A burst that the system tells in two pieces differs from run to run, for both. A true difference stays.
        for attempt in range(3):
            answers = []
            for who, run in (("theirs", run_theirs), ("ours", run_ours)):
                live = None
                try:
                    live = Live(run, given.scratch / who / "live", files, args)
                    steps(live)
                    answers.append(live.told())
                except (TimeoutError, subprocess.TimeoutExpired, OSError) as e:
                    answers.append([f"failed: {e}"])
                finally:
                    if live and live.process.poll() is None:
                        os.killpg(live.process.pid, 9)
            if answers[0] == answers[1]:
                break
        same = answers[0] == answers[1]
        if same and answers[0][0].startswith("failed"):
            same = False
        differ += not same
        print(f"{'same' if same else 'DIFF'} {name}{f' (at attempt {attempt + 1})' if same and attempt else ''}")
        if not same:
            print(f"  omp {answers[0]!r}\n  omb {answers[1]!r}")
    print(f"{len(scenes)} live runs, {differ} differ")
    return differ


sys.exit(1 if compare_lines() + compare_scenes() else 0)
