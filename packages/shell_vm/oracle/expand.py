#!/usr/bin/env python3
"""Scripts of expansions, and what bash 5.3 prints for them: fixtures/expand.txt.

    BASH53=/path/to/bash oracle/expand.py

A record is script, 0x1f, output (standard error in it, without `bash: line N: `), 0x1e. The scripts
run in a directory with the files of `TREE`, which `test_kit_tests.blood` has too.
"""
import os
import random
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
BASH = os.environ["BASH53"]
FILES = ["a", "ab", "b.c", "c d", ".h", "d1/x", "d1/y", "d1/.z", "d1/e/x"]

rnd = random.Random(20261223)
pick = rnd.choice

VALUES = ["''", "a", "'a b'", "' a  b '", "'a:b'", "':a::b:'", "'*'", "'a*'", "'[ab]'", "'a/b/c'", "'d1/x'", "'~'",
          "'é日x'", "aAbB", "5", "'1 2'", "'-'", "$'x\\ty\\n'", "'\\*'", "'a\\b'", "'it'\\''s'"]
IFSES = [None] * 6 + ["IFS=:", "IFS=", "unset IFS", "IFS=': '", "IFS=a", "IFS=$'\\n'", "IFS=é"]
WORDS = ["", "z", "'q r'", "q r", '"$y"', "$y", "*", "\\*", "?", "[ab]", "a*", '"a b"c', "${y}x", "$1", '"$@"', "~", "b"]
PATTERNS = ["a", "*", "?", "[ab]", "a*", "*b", "*/", "/*", '"*"', "$y", '"$y"', "\\*", "*[!a]", "b", ":", "' '", ""]


def variable():
    return pick(["x", "x", "x", "y", "u", "1", "2", "@", "*", "arr[@]", "arr[*]", "arr", "arr[1]", "arr[x]", "m[k]", "m[@]", "arr[-1]", "arr[9]"])


def param(quoted=False):
    v = variable()
    kind = rnd.randrange(16)
    if kind < 4:
        return "${%s}" % v if rnd.random() < 0.6 or not re.fullmatch(r"\w+|@|\*", v) else "$" + v
    if kind < 7:
        w = pick(WORDS)
        if quoted:
            w = w.replace("'", "")
        return "${%s%s%s}" % (v, pick([":-", "-", ":+", "+"]), w)
    if kind == 7:
        return "${#%s}" % v
    if kind < 10:
        return "${%s%s%s}" % (v, pick(["#", "##", "%", "%%"]), pick(PATTERNS))
    if kind < 12:
        return "${%s%s%s/%s}" % (v, pick(["/", "//", "/#", "/%"]), pick(PATTERNS[:-1]), pick(["", "X", "&&", "$y", '"&"', "\\&", "<&>"]))
    if kind == 12:
        return "${%s%s%s}" % (v, pick(["^", "^^", ",", ",,", "~", "~~"]), pick(["", "", "a", "[ab]", "?"]))
    if kind == 13:
        return "${%s:%s}" % (v, pick(["0", "1", "2", " -1", " -2", "0:1", "1:2", "1:1", "0:2"]))
    if kind == 14 and v != "2":
        return "${%s@%s}" % (v, pick("QUuLaAKkE"))
    return pick(["${!arr[@]}", "${!arr[*]}", "${!ref}", "${!m[@]}", "$#", "${ref}", "$((x1+1))", "$(echo $x)", "$(echo \"$x\")", "`echo a b`", "$((${#x}*2))", "${!r*}"])


def word():
    out = []
    for _ in range(pick([1, 1, 1, 2, 2, 3])):
        k = rnd.randrange(10)
        if k < 4:
            out.append(param())
        elif k < 7:
            inner = "".join(pick([param(True), param(True), pick(["x", " ", "a b", "*", "\\$", "~", ":"])]) for _ in range(pick([1, 1, 2])))
            out.append('"%s"' % inner)
        else:
            out.append(pick(["a", "*", "?", "[ab]", "a*", "d1/*", "{a,b}", "'s q'", "\\ ", "~", "~/z", "x=~", ":", ".*", "\\*", "=", "{1..3}", "$'\\t'", '""', "-"]))
    return "".join(out)


def generated():
    lines = ["set -- %s" % " ".join(pick(VALUES) for _ in range(rnd.randrange(4)))]
    lines.append("x=%s y=%s x1=3" % (pick(VALUES), pick(VALUES)))
    lines.append("arr=(%s) ref=%s" % (" ".join(pick(VALUES) for _ in range(rnd.randrange(4))), pick(["x", "y", "x", "arr[1]"])))
    lines.append("declare -A m=([k]=%s)" % pick(VALUES))
    for name in ("extglob", "nullglob", "dotglob", "nocasematch", "globstar"):
        if rnd.random() < 0.08:
            lines.append("shopt -s " + name)
    ifs = pick(IFSES)
    if ifs:
        lines.append(ifs)
    for _ in range(3):
        k = rnd.randrange(8)
        if k == 0:
            lines.append("v=%s; p \"$v\"" % word())
        elif k == 1:
            lines.append("w=(%s); p \"${w[@]}\"" % " ".join(word() for _ in range(2)))
        else:
            lines.append("p " + " ".join(word() for _ in range(pick([1, 1, 2]))))
    return "\n".join(lines)


def many_keys(n):
    """The order in which an associative array lists its keys."""
    keys = {"".join(pick("abkz09_é") for _ in range(rnd.randrange(1, 7))) + str(rnd.randrange(10 * n)) for _ in range(n)}
    lines = ["declare -A a", "a=(%s)" % " ".join("[%s]=1" % k for k in sorted(keys, key=lambda _: rnd.random()))]
    return "\n".join(lines + ["unset 'a[%s]'" % pick(sorted(keys)), 'echo "${!a[@]}"'])


def answer(script, cwd):
    head = "p() { local IFS=' '; printf '%s:' $#; [ $# = 0 ] || printf '<%s>' \"$@\"; printf '\\n'; }\n"
    env = {"PATH": "/usr/bin:/bin", "HOME": "/hh", "LC_ALL": "C.UTF-8"}
    # From standard input, so that a failure gives up one line and not the shell.
    r = subprocess.run(["bash", "--norc", "-s"], executable=BASH, input=(head + script + "\n").encode(),
                       cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return re.sub(rb"(?m)^bash: line \d+: (command substitution: line \d+: )?", b"", r.stdout)


def main():
    scripts = [line for line in open(os.path.join(HERE, "expand_cases.txt"), encoding="utf-8").read().split("\n---\n") if line]
    scripts += [generated() for _ in range(int(os.environ.get("CASES", "3000")))]
    scripts += [many_keys(n) for n in (3, 10, 40, 40, 300, 2500)]
    with tempfile.TemporaryDirectory() as top:
        cwd = os.path.join(top, "t")
        for f in FILES:
            os.makedirs(os.path.dirname(os.path.join(cwd, f)), exist_ok=True)
            open(os.path.join(cwd, f), "w").close()
        os.symlink("d1", os.path.join(cwd, "ld"))
        os.symlink("nowhere", os.path.join(cwd, "dang"))
        with ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(lambda s: answer(s, cwd), scripts))
    # What stands in the root directory differs from host to host. bash marks a space in `${a[@]#p}`
    # with an internal byte when IFS is empty, and forgets to take it out.
    kept = [(s, a) for s, a in zip(scripts, answers) if b"</bin" not in a and b"</etc" not in a and b"\x01" not in a]
    with open(os.path.join(HERE, "..", "fixtures", "expand.txt"), "wb") as out:
        out.write(b"\x1e".join(s.encode() + b"\x1f" + a.replace(cwd.encode(), b"/t") for s, a in kept))


main()
