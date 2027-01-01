#!/usr/bin/env python3
"""Scripts, and what bash 5.3 does with them: fixtures/run.txt and fixtures/run_signals.txt, or with
`--builtins` fixtures/builtins.txt, with `--jobs` fixtures/job_control.txt, with `--replays` fixtures/replays.txt.

    BASH53=/path/to/bash oracle/run.py [--times N] [--only REGEX] [--show] [--builtins | --jobs | --replays]

A record is script, 0x1f, output, 0x1f, exit status, 0x1f, option words, 0x1f, lines, 0x1e; no 0x1e
after the last one. The shell was started as `bash OPTIONS -c SCRIPT` in an empty directory, with
nothing on standard input. The output has standard error in it. `bash: line N: ` is taken out of it
wherever it stands, and `lines` lists the N, with a comma between them; `bash: -c: line N: ` gives `cN`.
The process id in a report of a killed job, in what `jobs -l` prints, in some messages about jobs, and of a job that
`wait` does not know, reads `PID`, the directory of the script `/t`,
and HOME, an empty directory too, `/hh`. A shell that
a signal ended has 128 and the signal as its status.

The scripts are the ones of run_cases.txt and run_signals_cases.txt (`=== name` starts a group, `---`
separates scripts, a first line `%% -e -u` holds options), then `GENERATED` ones from the seed. Each
runs N times, 5 unless told otherwise, in turn free and tied to one processor; when an answer changes,
nothing is written and the exit status is 1. `--only` runs the scripts that match and writes nothing.

The scripts of builtin_cases.txt find the files of `TREE` in their directory, and those of job_cases.txt the
programs of `KILLERS` too, which stop or end themselves. The umask is 022.

`--replays` makes texts that mix expressions and assignments with command substitutions. The engine expands such a
text anew after each substitution, and must neither do a thing twice nor take the value of another one.
"""
import argparse
import collections
import os
import random
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
BASH = os.environ["BASH53"]
SEED = 20261223
GENERATED = 3000
TIMEOUT = 60
# The engine does not have these commands yet; and `kill` must not reach other process groups.
FORBIDDEN = re.compile(r"(?m)(?:^|[;&|({]|\bdo|\bthen|\belse)\s*(?:set|shopt|local|declare|typeset|read|printf|test|\[|unset|export|readonly|cd|shift|let|type|enable|rm|seq|bash|sh|env)\s"
                       r"|kill (?!-l)[^;\n]*(?:\s0\b|\s-1\b|\s--\s)")

# The same for builtin_cases.txt.
MISSING = re.compile(re.sub(r"\|(shopt|local|declare|typeset|read|printf|test|\\\[|unset|export|readonly|cd|shift|let|type|enable)(?=\|)", "", FORBIDDEN.pattern).replace("(?:set|", "(?:"))
# Directories, links and files of the scripts about builtins; run_tests.blood makes the same.
TREE = {"p/q": None, "d/e": None, "d/x": None, "l": "d/e", "loop": "loop", "b1": None, "b2": None}
# Programs of theirs; b1/nx is a file that nobody may run.
SCRIPTS = {"b1/pr": 0o755, "b2/pr": 0o755, "b1/nx": 0o644}

# For job_cases.txt: programs that send themselves these signals, and then exit with a status.
KILLERS = {"k/stop2": ("STOP", 2), "k/tstp3": ("TSTP", 3), "k/twice3": ("STOP STOP", 3), "k/stopkill": ("STOP KILL", 0), "k/kill": ("KILL", 0),
           "k/term": ("TERM", 0), "k/pipe": ("PIPE", 0), "k/hup": ("HUP", 0), "k/usr1": ("USR1", 0), "k/segv": ("SEGV", 0)}
STATES = r"(?:Hangup|Illegal|Trace|Aborted|Killed|Terminated|Segmentation|Bus|User defined|Alarm|Quit|Broken pipe|Done|Exit)\b"

Case = collections.namedtuple("Case", "group options script signals")
Answer = collections.namedtuple("Answer", "output status lines")


class Generator:
    """One random script. What runs beside something else writes only to a pipe or to files of its own,
    and sends no signal to the main shell; else bash would not fix the answer."""

    def __init__(self, index):
        self.rnd = random.Random("%d/%d" % (SEED, index))
        self.pick = self.rnd.choice
        self.count = 0
        self.functions = []
        self.signals = False
        self.jobs = index % 5 == 0
        self.trapped = False
        self.budget = self.rnd.randrange(8, 26)

    def chance(self, p):
        return self.rnd.random() < p

    def name(self, prefix):
        self.count += 1
        return "%s%d" % (prefix, self.count)

    # `at` is (loops, function, subshell, space, files): the depth of loops, whether `return` has a
    # function, whether this is a subshell, the prefix of file names, and whether files may be used.
    def word(self):
        return self.pick(["a", "b", "$x", "$y", '"$x$y"', "$?", '"$1"', "$#", "${x:-d}", "${y:+s}", "$((n+1))", "$BASH_SUBSHELL",
                          "$(echo s)", "$(exit 3)", "`echo t`", "${ echo u; }", '"$(echo v; false)"', "${FUNCNAME[0]}", "$n", "'q r'", "{1,2}", "${#x}",
                          "${x#a}", '"$*"', "$_"])

    def words(self, most=3):
        return " ".join(self.word() for _ in range(self.rnd.randrange(1, most + 1)))

    def status(self):
        return self.pick(["true", "false", ":", "(exit %d)" % self.rnd.randrange(1, 9), "(( n > %d ))" % self.rnd.randrange(3), "[[ $x = a ]]",
                          "[[ -n $y ]]", "! true", "! false", "(( ++n % 2 ))", "[[ $x < $y ]]", "false || true", "true && false", "x=$(exit 2)",
                          "{ false; }", "eval false", "command false", "nosuch"])

    def simple(self, at):
        loops, function, subshell, space, files = at
        k = self.rnd.randrange(34)
        if k < 9:
            return "echo " + self.words()
        if k < 12:
            return self.status()
        if k < 15:
            return self.pick(["x=%s", "y=%s", "x=%s y=$x", "x+=%s", "y=$x x=%s"]) % self.pick(["a", "b", "", "$y", "$(echo c)", "$(echo d; exit 4)", '"${x:0:9}$x"', "$?", "${ echo e; }"])
        if k == 15:
            return self.pick(["(( n++ ))", "(( n = n * 2 % 7 ))", "(( n += 2, n > 4 ))", "n=$((n-1))"])
        if k < 18 and self.functions:
            call = self.pick(["%s", "%s a", "x=in %s b c", "%s \"$@\"", "%s $n"]) % self.pick(self.functions)
            return call + self.pick(["", "", "", " 2>&1", " >/dev/null", " 2>/dev/null"])
        if k < 21 and loops:
            jump = self.pick(["break", "continue"]) + self.pick(["", "", "", " 2", " 1", " 3"])
            return self.pick(["%s && ", "%s || "]) % self.status() + jump if self.chance(0.7) else jump
        if k == 21 and function:
            jump = "return" + self.pick(["", " 0", " 3", " $n"])
            return self.pick(["%s && ", "%s || "]) % self.status() + jump if self.chance(0.7) else jump
        if k == 22 and (subshell or self.chance(0.3)):
            jump = "exit" + self.pick(["", " 0", " 5", " $?"])
            return self.pick(["%s && ", "%s || "]) % self.status() + jump if self.chance(0.7) else jump
        if k == 23:
            return self.pick(["eval 'echo e$n; %s'", "eval \"echo $x\"; %s", "eval '%s'"]) % self.status()
        if k == 24:
            return self.pick(["command echo ", "builtin echo ", "x=p command echo "]) + self.words(2)
        if k == 25:
            return self.pick(["nosuch %s", "nosuch %s 2>/dev/null", "echo %s >nodir/f", "cat <nofile%s", ": ${u?gone}%s", "echo $u%s", "x=1 >nodir/f%s"]) % self.pick(["", " "])
        if k < 28 and files:
            f = space + self.pick("fg")
            return self.pick(["echo %s >%s; cat %s", "echo %s >>%s; cat <%s", "{ echo %s; echo e >&2; } >%s 2>&1; cat %s", "echo %s >|%s; cat %s"]) % (self.words(2), f, f)
        if k == 28:
            return self.pick(["cat <<< %s", "cat <<< %s | cat", "x=$(cat <<< %s)"]) % self.word()
        if k == 29:
            return "echo $LINENO"
        if k == 30:
            return self.trap(at)
        if k == 31 and self.jobs and not subshell and files:
            self.signals = True
            return self.pick(["kill -USR1 $$", "( kill -USR1 $$ )", "kill -USR1 $$; echo $?"]) if self.trapped else "true & wait $!; echo $?"
        if k == 32:
            return "cat <(echo %s)" % self.words(2)
        return "echo %s >&2" % self.words(2)

    def trap(self, at):
        name = self.pick(["EXIT", "ERR", "ERR", "RETURN", "DEBUG", "EXIT"])
        if self.chance(0.15):
            return "trap - " + name
        body = self.pick(["echo %s $?", "echo %s $n; false", "x=%s; echo $x", "echo %s ${FUNCNAME[0]}", "echo %s; (exit 6)"]) % name.lower()
        if name == "EXIT" and self.chance(0.3):
            body += "; exit" + self.pick(["", " 7"])
        return "trap '%s' %s" % (body, name)

    def drain(self, at):
        """Reads all of its input before it does anything else, so that no writer ends by a signal."""
        inner = self.body((at[0], at[1], True, self.name(at[3] + "p"), at[4]), 1)
        first = self.pick(["cat", "cat", "x=$(cat); echo \"<$x>\"", "{ head -n 1; cat >/dev/null; }", "cat >/dev/null"])
        return self.pick(["cat", "{ %s\n%s\n}" % (first, inner), "( %s\n%s\n)" % (first, inner), "if cat; then\n%s\nfi" % inner,
                          "for i in $(cat); do\necho \"[$i]\"\ndone", "while cat; false; do :; done"])

    def pipeline(self, at, depth):
        # Only the last part may write to the terminal of the script: two that did would race.
        inside = (at[0], at[1], True, self.name(at[3] + "p"), at[4])
        parts = [self.pick(["echo " + self.words(), "{ %s\n}" % self.body(inside, depth), "( %s\n)" % self.body(inside, depth), self.compound(inside, depth)])]
        for _ in range(self.pick([0, 0, 0, 1, 2])):
            parts.append("{ cat; %s; }" % self.pick(["false", "true", "echo m", "exit 3", "echo $x"]))
        text = "".join(p + self.pick([" 2>&1 | ", " |& "]) for p in parts) + self.drain(at)
        if self.chance(0.2):
            text = "! " + text
        if self.chance(0.3):
            text += "\necho ${PIPESTATUS[@]} $?"
        return text

    def job(self, at):
        self.signals = True
        f = self.name(at[3] + "j")
        inside = (0, at[1], True, f, True)
        k = self.rnd.randrange(6)
        if k == 0:
            s = self.pick(["TERM", "KILL", "HUP", "USR2"])
            return "{ kill -%s $BASHPID; echo no; } &\nwait $! && echo ok || echo k$?" % s
        text = self.pick(["{ %s\n}", "( %s\n)"]) % self.body(inside, 1) + " >|%s 2>&1 &\n" % f
        if k == 1:
            return text + "wait\necho w$?\ncat " + f
        if k == 2:
            return text + "wait -n\necho n$?\ncat " + f
        between = self.pick(["", "echo beside\n", "x=j\n", "true | false\n", "p=$!; "])
        return "%s%swait %s && echo ok || echo w$?\ncat %s" % (text, between, "$p" if between == "p=$!; " else "$!", f)

    def redirect(self, at):
        out = [" 2>&1", " 2>/dev/null", " 3>&1 1>&2 2>&3", " <nofile", " >&2", " 3>&1 >&3", " <<< here", " >/dev/null", " 2>&1 >nodir/f"]
        if at[4]:
            f = at[3] + self.pick("fg")
            out += [" >%s; cat %s" % (f, f), " >>%s 2>&1\ncat %s" % (f, f), " &>%s\ncat <%s" % (f, f)] * 2
        return self.pick(out)

    def compound(self, at, depth):
        loops, function, subshell, space, files = at
        inner = lambda **kw: self.body((kw.get("loops", loops), function, kw.get("subshell", subshell), space, files), depth)
        looped = lambda: inner(loops=loops + 1)
        k = self.rnd.randrange(12)
        if k < 2:
            text = "if %s; then\n%s\n" % (self.condition(at), inner())
            if self.chance(0.3):
                text += "elif %s; then\n%s\n" % (self.condition(at), inner())
            if self.chance(0.5):
                text += "else\n%s\n" % inner()
            return text + "fi"
        if k == 2:
            c = self.name("c")
            return "%s=0; while (( %s++ < %d ))%s; do\n%s\ndone" % (c, c, self.rnd.randrange(4), self.pick(["", " && { %s; }" % self.status()]), looped())
        if k == 3:
            c = self.name("c")
            return "%s=0; until (( ++%s > %d ))%s; do\n%s\ndone" % (c, c, self.rnd.randrange(1, 4), self.pick(["", " || ! { %s; }" % self.status()]), looped())
        if k < 6:
            return "for %s in %s; do\n%s\ndone" % (self.pick(["i", "j", "x"]), self.pick(["1 2", "1 2 3", "", "$x $y", "a", "{1..3}", "$(echo p; echo q)", '"$@"']), looped())
        if k == 6:
            c = self.name("c")
            return "for ((%s=0; %s<%d; %s++)); do\n%s\ndone" % (c, c, self.rnd.randrange(1, 4), c, looped())
        if k == 7:
            arms = ""
            for _ in range(self.rnd.randrange(1, 4)):
                arms += "%s)\n%s\n%s\n" % (self.pick(["a", "b", "a|b", "*", "$y", "[ab]*", "''", "?"]), inner(), self.pick([";;", ";;", ";;", ";&", ";;&"]))
            return "case %s in\n%sesac" % (self.pick(["a", "$x", "$y", "$n", "ab"]), arms)
        if k < 10:
            return "{ %s\n}" % inner()
        return "( %s\n)" % inner(subshell=True)

    def condition(self, at):
        return self.status() if self.chance(0.75) else self.pick(["{ %s\n}", "! { %s\n}", "( %s\n)"]) % self.body((at[0], at[1], True, at[3], False), 0)

    def statement(self, at, depth):
        self.budget -= 1
        if depth <= 0 or self.budget < 0:
            return self.simple(at)
        k = self.rnd.randrange(20)
        if k < 9:
            return self.simple(at)
        if k < 14:
            return self.compound(at, depth - 1) + (self.redirect(at) if self.chance(0.25) else "")
        if k < 16:
            return self.pipeline(at, depth - 1)
        if k == 16:
            left = self.pick([self.status(), self.compound(at, depth - 1)])
            return left + self.pick([" && ", " || "]) + self.pick([self.status(), "echo l$?", self.compound(at, depth - 1)]) + self.pick(["", "", " || echo r$?", " && echo r"])
        if k == 17:
            return "%s=%s\n)\necho \"$?[$x]\"" % (self.pick("xy"), self.pick(["$( %s", "$( { false; }; %s"]) % self.body((at[0], at[1], True, at[3], at[4]), depth - 1))
        if k == 18 or not (self.jobs and at[4]):
            return "cat <<E%s\n%s $(%s) $((n+%d))\nE" % (self.pick(["", "", " | cat", " >&2"]), self.words(2).replace("'", ""), self.pick(["echo h", "exit 2", "false; echo i"]), self.rnd.randrange(3))
        return self.job(at)

    def body(self, at, depth):
        return "\n".join(self.statement(at, depth) for _ in range(self.pick([1, 1, 2, 2, 3])))

    def function(self):
        name = "f%d" % (len(self.functions) + 1)
        # No files: a function may run at several places at the same time.
        at = (0, True, False, "", False)
        if self.chance(0.15):
            text = "%s() {\n(( ${1:-0} > 0 )) || return %d\necho d$1\n%s\n%s $(( $1 - 1 ))\necho u$1 $?\n}" % (name, self.rnd.randrange(4), self.status(), name)
            call = name + " " + self.pick("123")
        else:
            text = "%s() %s" % (name, self.pick(["{\n%s\n}", "{\n%s\n}", "{\n%s\n}", "(\n%s\n)"]) % self.body(at, 2))
            text += self.pick(["", "", "", "", " 2>&1", " <<< in", " >&2"])
            call = name
        self.functions.append(call)
        return text

    def script(self):
        options = [o for o, p in (("-e", 0.2), ("-u", 0.12), ("-f", 0.04), ("-C", 0.08), ("-o pipefail", 0.15), ("-o posix", 0.1),
                                  ("-O lastpipe", 0.12), ("-O extglob", 0.04)) if self.chance(p)]
        lines = [self.pick(["x=a y= n=0", "x=b y=a n=2", "x= y='a b' n=1"])]
        if self.jobs and self.chance(0.6):
            self.trapped = self.signals = True
            lines.append("trap 'echo usr1 $?%s' USR1" % self.pick(["", "", "; false", "; x=t"]))
        if self.chance(0.3):
            lines.append(self.trap(None))
        lines += [self.function() for _ in range(self.pick([0, 0, 1, 1, 2]))]
        top = (0, False, False, "", True)
        lines += [self.statement(top, 3) for _ in range(self.pick([2, 3, 3, 4]))]
        if self.trapped:
            lines.append("kill -USR1 $$")
        lines.append(self.pick(["echo end $? $x $n", "echo end $?", "echo $x $y"]))
        return " ".join(options), "\n".join(lines)


class Replay:
    """One script whose here-documents, lists and words are expanded in several goes. Those of a program are expanded
    in its process, where assignments are lost, so here `read` takes them."""

    REPORTED = ["i=1; cat <<EOF\n$((i+1)) $((60*60)) $((i+1)) $(echo x)\nEOF",
                "i=1; a=($((i+1)) $((60*60)) $((i+1)) $(echo x)); echo ${a[@]}",
                "x='a[$(echo 1)]'; a=(1 2); i=0; declare -i n; n='i++ + x'; echo $i $n",
                "a=(1 2); declare -n r='a[$(echo x >>log; echo 1)]'; r=5; echo ${a[@]} $(cat log)",
                "b=(1 2); x='b[$(echo x >>log; echo 1)]'; b[x]=5; echo ${b[@]} $(cat log)",
                "x='a[$(echo 1)]'; a=(1 2); i=0; let 'i++ + x'; echo $i $?",
                "x='a[$(echo 1)]'; a=(1 2); i=0; [[ 2 -eq 'i++ + x' ]]; echo $i $?",
                "x='a[$(echo 1)]'; a=(1 2); i=0; [[ 'i++ + x' -eq 'i++ + x' ]]; echo $i $?",
                "x='a[$(echo 1)]'; a=(1 2); declare -i n; for n in x 3 x+1; do echo $n; done",
                "x='a[$(echo 1)]'; a=(1 2); [[ -v a[x] ]]; echo $?; test -v 'a[x+7]'; echo $?",
                "x='a[$(echo 1)]'; a=(1 2); i=0; declare -ai b; read -a b <<< 'i++ x i++'; echo ${b[@]} $i",
                "x='a[$(echo 1)]'; a=(1 2); i=0; declare -ai b='($(echo i++ >>log; echo 4) i++ x)'; echo ${b[@]} $i $(cat log)",
                "i=0; sleep 0 & declare -a \"p=(\\$((i++)) \\${!:+p} z)\"; echo $i ${p[@]}",
                "x='a[$(echo 1)]'; a=(1 2); declare -i n=1; n+='n++ + x'; echo $n",
                "x='a[$(echo 1)]'; a=(1 2); declare -ai c=(4 5); c[0]+='c[0]++ + x'; echo ${c[@]}; c+=('i++' x 'i++ + x'); echo ${c[@]} $i",
                "x='a[$(echo 1)]'; a=(1 2); declare -ai c=(1 2); c+=([0]+='c[0]++ + x'); echo ${c[@]}",
                "x='a[$(echo 1)]'; a=(1 2); declare -Ai m=([k]=1); m+=([k]+='m[k]++ + x' [l]+=x); echo ${m[k]} ${m[l]}",
                "a=(5 6); declare -n r='a[r]'; echo $((r)); echo after",
                "a=(5 6); declare -n r='a[r]'; echo $r; echo after",
                "a=(5 6); i=r; declare -n r='a[i]'; echo $r; echo after",
                "e=; c=(4 5); c[$e]=8; c[$(:)]+=1; c[]=3; echo ${c[@]}",
                "a=(5 6); declare -n r='a[@]'; echo $((r)) $((r+1)) $(echo x); echo after",
                "a=(5 6); declare -n r='a[*]'; echo $((r)) $((r+1)) $(echo x); echo after",
                "declare -A a=([@]=7 [k]=8); declare -n r='a[@]'; echo $((r)); echo after",
                "for h in 1 2 3; do cat <<EOF\n$(($h*60)) $((h+1)) $(echo x >>log; echo 7) $(($h*60)) $((h+1))\nEOF\ndone; cat log"]

    def __init__(self, index):
        self.rnd = random.Random("replay %d/%d" % (SEED, index))
        self.pick = self.rnd.choice
        # From few expressions, since the second time one takes another way.
        self.plain = [self.expression() for _ in range(4)]

    def expression(self):
        return self.pick(["i+1", "i*j", "60*60", "7", "07", "$h*60", "i++", "++j", "j+=2", "i>1?j:s", "s", "a[1]", "a[i-1]", "a[$i-1]", "a[1]++", "m[k]+1",
                          "m[$k]", "i=j*2", "r", "r+1", "r=i+5", "r++", "q", "q=q+1", "${s}0+1", "${#s}+i", "2**3", "(i,j)", "d", "d=i+1", "u+1", "i==1&&j", "-i",
                          "x1", "i++ + x1", "a[x1]", "a[x1]++", "t1", "t1=i", "a[i++]", "w1", "a[a[0]-5]"])

    def command(self):
        return self.pick(["$(echo x >>log; echo %d)", "$(echo x >>log; echo %d)", "`echo y >>log; echo %d`", "$(echo $((i+%d)))", "$(i=9; echo z >>log; echo $i%d)"]) % self.rnd.randrange(1, 9)

    def piece(self):
        k = self.rnd.randrange(20)
        if k < 9:
            return "$((%s))" % self.pick(self.plain)
        if k < 13:
            return self.command()
        if k == 13:
            return "$(($(echo x >>log; echo 4)+%s))" % self.pick(self.plain)
        return self.pick(["${n:=1+2}", "${v:=w}", "${n:=i+1}", "${a[i-1]}", "${a[1+1]}", "${s:1:1+1}", "${s:i-1:2}", "${#a[@]}", "${t:-$((i+1))}", "${t:-$(echo x >>log; echo 5)}",
                          "$i", "$j", "$r", "${m[k]}", "${a[$(echo x >>log; echo 1)]}", "${s:$(echo 1):2}"])

    def pieces(self, between):
        return between.join(self.piece() for _ in range(self.rnd.randrange(2, 7)))

    def statement(self):
        return self.pick([
            lambda: "read -rd '' x <<EOF\n%s\n%s\nEOF\necho \"$x\"" % (self.pieces(" "), self.pieces(":")),
            lambda: "read -r x <<EOF\n%s\nEOF\necho $x" % self.pieces(" "),
            lambda: "b=(%s); echo \"${b[@]}\"" % self.pieces(" "),
            lambda: "b=([i]=%s [$((%s+20))]=%s); echo \"${!b[@]} ${b[@]}\"" % (self.piece(), self.pick(["i", "j", "3"]), self.piece()),
            lambda: "echo \"%s\" %s" % (self.pieces(" "), self.pieces("_")),
            lambda: "read -r x <<< \"%s\"; echo $x" % self.pieces(" "),
            lambda: "x=%s; echo $x" % self.pieces("."),
            lambda: "[[ %s == %s ]]; echo $?" % (self.pieces("-"), self.pieces("-")),
            lambda: "a[%s]=%s; echo ${a[@]}" % (self.pick(["i++", "x1", "i", "1+1", "t1-8"]), self.pieces("")),
            lambda: "c[%s]=%s; echo ${c[@]}" % (self.pick(["i++", "x1", "i", "$((i+1))", self.command()]), self.pick(["i++", "x1+1", "i++ + x1", self.command()])),
            lambda: "d='%s'; echo $d" % self.pick(["i++", "x1", "i++ + x1", "x1 + i++", "t1", "r"]),
            lambda: "d+='%s'; echo $d" % self.pick(["i++", "x1", "i++ + x1"]),
            lambda: "t1=%s; echo $t1" % self.piece(),
            lambda: "let '%s' '%s'; echo $?" % (self.pick(["i++ + x1", "x1", "y1=x1+i", "a[x1]=i++"]), self.pick(["i++ + x1", "i", "t1", "y1=i++"])),
            lambda: "[[ %s -%s %s ]]; echo $?" % (self.pick(["'i++ + x1'", "x1", self.command(), "a[x1]"]), self.pick(["eq", "lt", "ge"]), self.pick(["'x1 + i++'", "i", "t1", self.command()])),
            lambda: "sleep 0 & b=(%s ${!:+p} %s); echo ${b[@]}" % (self.pieces(" "), self.piece()),
            lambda: "sleep 0 & x=%s${!:+p}%s; echo $x" % (self.piece(), self.piece()),
            lambda: "sleep 0 & declare -a \"b=(\\$((i++)) \\${!:+p} \\$((%s)))\"; echo ${b[@]}" % self.pick(["i++", "x1", "j"]),
            lambda: "d+='%s'; c[1]+='%s'; echo $d ${c[@]}" % (self.pick(["d++ + x1", "x1 + d++"]), self.pick(["c[1]++ + x1", "x1", "i++"])),
            lambda: "declare -i e='%s'; echo $e" % self.pick(["i++ + x1", "x1", "t1+i"]),
            lambda: "declare -ai c='(%s)'; echo ${c[@]}" % " ".join(self.pick(["i++", "x1", "$(echo x >>log; echo 2)", "[x1]=4", "t1"]) for _ in range(3)),
            lambda: "read a[i] a[x1] <<< '%s'; echo ${a[@]}" % self.pick(["8 9", "7 i"]),
            lambda: "printf -v 'a[x1]' %%s %s; echo ${a[@]}" % self.piece(),
            lambda: "unset 'c[x1]' 'c[%s]'; echo ${c[@]}" % self.pick(["i", "x1+1"]),
            lambda: "for d in 'i++ + x1' %s; do echo $d; done" % self.piece(),
            lambda: "[[ -v a[x1] ]]; echo $?",
            lambda: "(( x = %s + %s )); echo $x" % (self.pick(self.plain).replace("i==1&&j", "i").replace("a[a[0]-5]", "a[0]"), self.command()),
            lambda: "for x in %s; do echo $x; done" % self.pieces(" "),
        ])()

    def script(self):
        body = "\n".join(self.statement() for _ in range(self.rnd.randrange(1, 4)))
        if self.rnd.random() < 0.6:
            body = "for h in 1 2; do\n%s\ndone" % body
        return ("h=3 i=1 j=2 s=4567 k=k; a=(5 6 7); declare -A m=([k]=8); declare -n r='a[1]' q=i; declare -i d=3 n; : >log\n"
                "x1='a[$(echo v >>log; echo 1)]' w1='a[i++]'; declare -n t1='a[$(echo w >>log; echo 2)]'; c=(4 5); declare -i c\n" + body
                + "\necho \"$i $j $s $d $n $v\" \"${a[@]}\" $e $(cat log)")


def replays(count):
    for i, script in enumerate(Replay.REPORTED):
        yield Case("reported %d" % i, "", script, False)
    for i in range(count):
        yield Case("replays", "", Replay(i).script(), False)


def written(name, signals):
    group = None
    for block in re.split(r"(?m)^(?:---$|(?==== ))\n?", open(os.path.join(HERE, name), encoding="utf-8").read()):
        head = re.match(r"=== (.*)\n", block)
        if head:
            group, block = head[1], block[head.end():]
        elif group is None:
            continue
        options, script = "", block.removesuffix("\n")
        if script.startswith("%% "):
            options, script = script[3:].split("\n", 1)
        yield Case(group, options, script, signals)


def generated():
    index = 0
    while True:
        g = Generator(index)
        options, script = g.script()
        if len(script) < 900:
            yield Case("generated %d" % index, options, script, g.signals)
        index += 1


def end_group(pid):
    """Kills what is left of the script; tells whether anything was."""
    assert pid > 1
    for _ in range(100):
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return False
        time.sleep(0.01)
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    return True


def plant(cwd, kind):
    for path, target in TREE.items():
        if target is None:
            os.makedirs(os.path.join(cwd, path))
        else:
            os.symlink(target, os.path.join(cwd, path))
    with open(os.path.join(cwd, "f"), "w") as out:
        out.write("file\n")
    for path, mode in SCRIPTS.items():
        with open(os.path.join(cwd, path), "w") as out:
            out.write("#!/bin/cat\n")
        os.chmod(os.path.join(cwd, path), mode)
    if kind == "jobs":
        os.mkdir(os.path.join(cwd, "k"))
        for path, (signals, status) in KILLERS.items():
            with open(os.path.join(cwd, path), "w") as out:
                out.write("#!/bin/sh\n" + "".join("kill -%s $$\n" % s for s in signals.split()) + "exit %d\n" % status)
            os.chmod(os.path.join(cwd, path), 0o755)


def run(case, top, round_, kind=""):
    free = os.sched_getaffinity(0)
    if round_ % 2:
        # This thread and what it starts; one processor orders processes in another way.
        os.sched_setaffinity(0, {sorted(free)[round_ // 2 % len(free)]})
    cwd = tempfile.mkdtemp(dir=top)
    if kind in ("builtins", "jobs"):
        plant(cwd, kind)
    env = {"PATH": "/usr/bin:/bin", "HOME": os.path.join(top, "home"), "LC_ALL": "C.UTF-8"}
    try:
        p = subprocess.Popen(["bash", "--norc", "--noprofile", *case.options.split(), "-c", case.script], executable=BASH, cwd=cwd, env=env,
                             stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            output = p.communicate(timeout=TIMEOUT)[0]
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
            p.communicate()
            return Answer(b"timeout", -1, "")
        left = end_group(p.pid)
    finally:
        os.sched_setaffinity(0, free)
        shutil.rmtree(cwd, ignore_errors=True)
    lines = []

    def line(m):
        lines.append(("c" if m[1] else "") + m[2].decode())
        return b""

    output = re.sub(rb"bash: (-c: )?line (\d+): ", line, output)
    output = re.sub(rb"(?m)^ *\d+ (?=" + STATES.encode() + rb")", b"PID ", output)
    if kind == "jobs":
        output = re.sub(rb"(?m)^ *\d+( +\| )", rb"PID\1", output)
        output = re.sub(rb"(?m)^(\[\d+\][-+ ]) +\d+ (?=(?:Running|Stopped|" + STATES.encode() + rb"))", rb"\1 PID ", output)
        output = re.sub(rb"(?m)( job \d+\[)\d+(\] stopped$)", rb"\1PID\2", output)
        output = re.sub(rb"(?m)( with process group )\d+$", rb"\1PID", output)
        output = re.sub(rb"(?m)\(\d+\)( - No such process$)", rb"(PID)\1", output)
    output = re.sub(rb"\bpid (?!999999999\b)\d+ is not", b"pid PID is not", output)
    output = output.replace(cwd.encode(), b"/t").replace(env["HOME"].encode(), b"/hh")
    if left:
        output += b"\n(processes left)"
    return Answer(output, 128 - p.returncode if p.returncode < 0 else p.returncode, ",".join(lines))


def settled(case, top, times, kind):
    return collections.Counter(run(case, top, i, kind) for i in range(times))


def usable(case, answers):
    """Drops what no fixture should hold: long output, and the name of the recording bash."""
    a = next(iter(answers))
    return len(a.output) < 1500 and b"linuxbrew" not in a.output and b"timeout" not in a.output


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--times", type=int, default=5)
    options.add_argument("--workers", type=int, default=6)
    options.add_argument("--only")
    options.add_argument("--show", action="store_true")
    options.add_argument("--builtins", action="store_true")
    options.add_argument("--jobs", action="store_true")
    options.add_argument("--replays", action="store_true")
    options.add_argument("--count", type=int, default=GENERATED)
    options = options.parse_args()
    os.umask(0o022)
    kind = "jobs" if options.jobs else "builtins" if options.builtins else "replays" if options.replays else ""
    cases = [*replays(800)] if options.replays else [*written("job_cases.txt", False)] if options.jobs else [*written("builtin_cases.txt", False)] if options.builtins else [*written("run_cases.txt", False), *written("run_signals_cases.txt", True)]
    for c in cases:
        if kind in ("", "builtins") and (MISSING if options.builtins else FORBIDDEN).search(c.script):
            sys.exit("not allowed in a script: " + c.script)
    want = lambda c: not options.only or re.search(options.only, c.group + "\n" + c.script)
    records, unstable, table, skipped = {False: [], True: []}, 0, collections.Counter(), collections.Counter()
    seen = set()
    with tempfile.TemporaryDirectory(prefix="run", ignore_cleanup_errors=True) as top, ThreadPoolExecutor(options.workers) as pool:
        os.mkdir(os.path.join(top, "home"))

        def take(batch):
            nonlocal unstable
            batch = [c for c in batch if want(c)]
            kept = 0
            for c, answers in zip(batch, pool.map(lambda c: settled(c, top, options.times, kind), batch)):
                a = next(iter(answers))
                random_part = c.group.startswith("generated")
                if len(answers) > 1 or b"(processes left)" in a.output or a.status == -1:
                    unstable += 1
                    print("UNSTABLE [%s] %s\n%s" % (c.group, c.options, c.script))
                    for a, n in answers.items():
                        print("  %d times: %s" % (n, (a.output[:1200], a.status, a.lines)))
                    kept += 1
                    continue
                if random_part and (not usable(c, answers) or (c.script, c.options) in seen):
                    skipped["generated"] += 1
                    continue
                if b"linuxbrew" in a.output:
                    print("NAMES THE BASH [%s]\n%s" % (c.group, c.script))
                if options.show:
                    print("[%s] %s\n%s\n-> %d (%s)\n%s" % (c.group, c.options, c.script, a.status, a.lines, a.output.decode("utf-8", "replace")))
                seen.add((c.script, c.options))
                table["generated, with signals or jobs" if random_part and c.signals else "generated" if random_part else c.group] += 1
                records[c.signals].append(b"\x1f".join([c.script.encode(), a.output, str(a.status).encode(), c.options.encode(), a.lines.encode()]))
                kept += 1
            return kept

        take(cases)
        source, total = generated(), 0
        while total < options.count and not options.only and not kind:
            total += take([next(source) for _ in range(min(200, options.count - total))])
    for group, n in table.items():
        print("%5d  %s" % (n, group))
    print("%5d  in all; %d unstable, %d generated ones too long or equal" % (sum(table.values()), unstable, skipped["generated"]))
    if unstable:
        sys.exit(1)
    if options.only or options.count != GENERATED:
        return
    for signals, name in ((False, {"jobs": "job_control.txt"}.get(kind, kind + ".txt")),) if kind else ((False, "run.txt"), (True, "run_signals.txt")):
        with open(os.path.join(HERE, "..", "fixtures", name), "wb") as out:
            out.write(b"\x1e".join(records[signals]))


main()
