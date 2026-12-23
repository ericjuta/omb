#!/usr/bin/env python3
"""Records how bash and zsh read their command lines, for `invocation_tests.blood`.

    python3 packages/shell_vm/oracle/invocation.py BASH ZSH > packages/shell_vm/fixtures/invocation.txt

BASH is a bash 5.3, ZSH a zsh 5.9; `strace` must be installed. Every line is a JSON object. `kind` is
`bash` or `zsh` (what the command line does), `list` (`-o` and `-O` without a name), `expand` (the file
that `BASH_ENV` names), `files` (the startup files in the home directory that are read) or `help`
(zsh's). Only the output of the programs is used.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

BASH, ZSH = sys.argv[1:3]
SHOW = r'printf "%s\n" "$SHELLOPTS" "$BASHOPTS" "$0" "$@"'
ZSHOW = r'printf "%s\n" "$(emulate)" "$0" "$@"'
HOME_FILES = [".bash_profile", ".bash_login", ".profile", ".bashrc", "env", "rc", ".zshenv", ".zprofile", ".zshrc", ".zlogin"]


def run(exe, argv, env, stdin=""):
    env = {"PATH": "/usr/bin:/bin", "HOME": home, "LC_ALL": "C.UTF-8", **env}
    p = subprocess.run(argv, executable=exe, env=env, input=stdin, capture_output=True, text=True, cwd=home, timeout=30)
    # What an interactive shell without a terminal says about job control.
    err = "".join(line for line in p.stderr.splitlines(True) if "job control" not in line and "terminal process group" not in line)
    return p.returncode, p.stdout, err


def row(kind, argv, env, status=0, out="", err=""):
    print(json.dumps({"kind": kind, "argv": argv, "env": [f"{n}={v}" for n, v in env.items()], "status": status, "out": out, "err": err}))


def bash(line, argv0="/x/bash", **env):
    argv = [argv0, *(SHOW if w == "SHOW" else w for w in line)]
    status, out, err = run(BASH, argv, env, SHOW)
    row("bash", argv, env, status, out, err)


def zsh(line, argv0="zsh", **env):
    argv = [argv0, *(ZSHOW if w == "SHOW" else w for w in line)]
    status, out, err = run(ZSH, argv, env, ZSHOW)
    row("zsh", argv, env, status, out, "" if "can't open input file" in err else err)


def words(text):
    return [["" if w == "''" else w for w in line.split()] for line in text.strip().split("\n")]


BASH_LINES = """
-c SHOW
-c SHOW n a b
-c SHOW ''
-ex -c SHOW n a
-c -e SHOW n -x
-c -e -- SHOW n -x
-c - SHOW n
-cu SHOW
-c -s SHOW a b
-s a b
-s -- a b
-s - a
-
--
--norc -c SHOW
-norc -c SHOW
--posix -c SHOW
-posix -c SHOW
--login -c SHOW
-l -c SHOW
+l -c SHOW
--noediting -i --norc
--noediting --norc -i -c SHOW
--norc -i -c SHOW
--norc -i +H -c SHOW
--norc -i +o history -c SHOW
--norc -i +o emacs -c SHOW
--norc -i -o vi -c SHOW
--norc -i -o vi -o emacs -c SHOW
--norc -i -o emacs -o vi -c SHOW
--norc -i -o vi +o vi -c SHOW
--norc -i +O expand_aliases -c SHOW
--norc -i +m -c SHOW
--norc -i +i -c SHOW
--norc +i -i -c SHOW
-o vi -c SHOW
-o emacs -c SHOW
-o ignoreeof -c SHOW
-Hkh -c SHOW
+hB -c SHOW
-CEPTaptuv -c SHOW
-oe errexit -c SHOW
-oo errexit nounset -c SHOW
-oc errexit SHOW
-co errexit SHOW
+oo braceexpand hashall -c SHOW
-Oo extglob errexit -c SHOW
-oO errexit extglob -c SHOW
-OO extglob nullglob -c SHOW
-O extglob +O extglob -c SHOW
+O extquote -c SHOW
-O login_shell -c SHOW
-O restricted_shell -c SHOW
-O compat31 -O compat44 -c SHOW
-O compat31 +O compat44 -c SHOW
-O compat44 +O compat44 -c SHOW
+O interactive_comments -c SHOW
+o interactive-comments -c SHOW
+O interactive_comments -o interactive-comments -c SHOW
-p +p -c SHOW
+ -c SHOW
-e + -u -c SHOW
+c SHOW
+s a
-O extdebug +O extdebug -c SHOW
--rcfile --posix -c SHOW
--verbose -c SHOW
--debug -c SHOW
+r -c SHOW
-q
-e -q
-e +e -q
-xq
+q
-qo bad
-oq bad
-w
--badopt
--badopt --help
--help --badopt
--version --badopt
--rcfile
-rcfile
--init-file
--version --rcfile
--rcfile=x
---
---posix
--norc --badopt
-norc -badopt
--x
-x --posix
-c --posix
-e --rcfile
+-
-x-
-c
-c --
-c -
-ce
-ce +e
-ex -c
-c -o errexit
-o badopt -c :
-o '' -c :
-o extglob -c :
-o restricted -c :
-o -c :
-e -o badopt
-o -e -c :
-i -o bad
-O badopt
-O badopt -c
-O badopt -q
-O badopt -o badset
-O badopt x
-O bad1 -O bad2 -c :
-O '' -c :
-O errexit -c :
-O -- -c :
-e -O bad
-i -O bad
+O bad -c :
-O -c
-i -c
"""

LISTS = """
-o
+o
-O
+O
-eo
-oe
-ooo
-oO
-oOe
-Oo
-Oe
--posix +o
--posix -O
-o posix -O
-o posix +o posix -O
--posix +o posix -O
-o vi +o
-o vi -o emacs +o
-o vi +o vi +o
+o emacs +o
--noediting +o
--verbose +o
-l -O
-i -O
-i +o
-O extglob -O
-O extdebug -O
+o interactive-comments -O
-abkmnuBCEHPTpt +h +o
"""

ZSH_LINES = """
-c SHOW
-c SHOW a b
-fc SHOW a
-cf SHOW
-c -f SHOW n
-c -- SHOW x
-c - SHOW x
-c-
-cf
-fcu
-cf -ce
-cfc
-co errexit
-c- SHOW x
-s a b
-s -c SHOW a b
-s +s -c SHOW a
-f
-
--
-b
-cb SHOW
-c -b SHOW a
-f -o errexit -c SHOW
-foerrexit -c SHOW
-fo errexit -c SHOW
+o errexit -c SHOW
+-errexit -c SHOW
--no-rcs -c SHOW
--sh-word-split -c SHOW
-o NO_ERR_EXIT -c SHOW
-fo shinstdin a
+c SHOW
+x -c SHOW
--emulate sh -c SHOW
--emulate ksh -c SHOW
--emulate csh -c SHOW
--emulate bash -c SHOW
--emulate rsh -c SHOW
--emulate foo -c SHOW
--emulate '' -c SHOW
--emulate sh --emulate ksh -c SHOW n
---rcs -c SHOW
-c
+c
-c --
-q
+q
-fq -c
--badopt
--no-such
-x --no-such
--no-no-rcs
--no-
--Version
--c
---x
-o
+o
-c -o
-o badopt
-o a-b
-o help
-o ''
-ofoo
-oo errexit nounset
-x-y a
+x-y a
-c-x a
--emulate
-f --emulate
-f --emulate sh
--emulate=sh
--emulate sh -y
--emulate sh -h
--emulate ksh -0
"""

VALUES = r"""
$HOME/env|${HOME}/env|$H$HOME|${H}x$H|$HOME_x/a|$NOPE|~/env|~|x~|$T|/a:~|$HOME/a b|$S|$HOME/'q'|$HOME/"q"|"$HOME"/env|$HOME/a\b|$HOME/a\\b
$HOME/a\*|$HOME/a*|\$HOME/env|$HOME/\$H|$HOME/\"q\"|$HOME/a\`b|$HOME/\x|$HOME/\|$HOME/$|$HOME/$.|$HOME/$é|$HOME/$'e'|$HOME/$"e"|$HOME/{a,b}|$HOME/x#y
"""


def expand(value):
    env = {"HOME": "/home/u", "H": "/h", "T": "~/t", "S": "$H", "BASH_ENV": value}
    log = os.path.join(home, "log")
    subprocess.run(["strace", "-e", "trace=openat", "-o", log, BASH, "-c", ":"], env=env, cwd=home, capture_output=True, check=True)
    with open(log) as f:
        opened = re.findall(r'openat\(AT_FDCWD, "((?:[^"\\]|\\.)*)"', f.read())
    # The file comes after the libraries and locales, if there is one.
    last = opened[-1].encode().decode("unicode_escape").encode("latin-1").decode()
    row("expand", [], env, out="" if re.search(r"\.so|locale|/lib/|/etc/|/dev/tty", last) else last)


def files(kind, exe, argv, env):
    out = run(exe, [*argv, "-c", ":"], env)[1]
    shown = {n: v for n, v in env.items()}
    row(kind, argv, shown, out=" ".join(re.findall("^<(.*)>$", out, re.M)))


def main():
    for line in words(BASH_LINES):
        bash(line)
    for argv0 in ["bash", "-bash", "sh", "-sh", "/bin/sh", "/bin/-sh", "-/bin/sh", "--sh", "-", "", "bash/"]:
        for line in [["-c", "SHOW"], ["-q"], ["-O", "bad"], ["-o", "bad"], ["-c"], ["-i", "-O", "bad"]]:
            bash(line, argv0)
    bash(["+o", "posix", "-c", "SHOW"], "sh")
    bash(["-c", "SHOW"], BASH_ARGV0="this")
    bash(["-c", "SHOW", "n"], BASH_ARGV0="this")
    bash(["-c", "SHOW"], BASH_ARGV0="")
    bash(["-s"], "-bash", BASH_ARGV0="this")
    lists = {"SHELLOPTS": "braceexpand:errexit::bogus:vi:nounset", "BASHOPTS": "login_shell:extglob:restricted_shell:nullglob:x"}
    for line in ["-c SHOW", "+B -c SHOW", "+e +O extglob -c SHOW", "-p -c SHOW", "-p +p -c SHOW", "--posix -c SHOW", "--norc -i -c SHOW"]:
        bash(line.split(), **lists)
    bash(["-c", "SHOW"], "sh", **lists)
    bash(["-c", "SHOW"], SHELLOPTS="errexit:privileged:nounset", BASHOPTS="extglob")
    bash(["-c", "SHOW"], SHELLOPTS="posix")
    bash(["+o", "posix", "-c", "SHOW"], SHELLOPTS="posix")
    bash(["-O", "compat44", "-c", "SHOW"], BASHOPTS="compat31")
    bash(["-c", "SHOW"], SHELLOPTS="extglob", BASHOPTS="errexit")
    for name in ["POSIXLY_CORRECT", "POSIX_PEDANTIC"]:
        bash(["-c", "SHOW"], **{name: ""})
        bash(["+o", "posix", "-c", "SHOW"], **{name: "1"})
    for line in words(LISTS):
        row("list", ["/x/bash", *line], {}, out=run(BASH, ["/x/bash", *line], {})[1])
    for line in words(ZSH_LINES):
        zsh(line)
    for argv0 in ["/a/foo", "-zsh", "sh", "-sh", "ksh", "csh", "bash", "su", "s", "k", "", "-", "/a/-zsh", "-/bin/sh", "zfoo", "Sh"]:
        for line in [["-c", "SHOW"], ["-q"], ["-o"], ["-o", "bad"], ["-c"], ["--emulate"]]:
            zsh(line, argv0)
    for line in [["--help"], ["--emulate", "ksh", "--help"], ["-o", "shoptionletters", "--help"]]:
        row("help", ["zsh", *line], {}, out=run(ZSH, ["zsh", *line], {})[1])
    for line in VALUES.strip().split("\n"):
        for value in line.split("|"):
            expand(value)
    for name in HOME_FILES:
        with open(os.path.join(home, name), "w") as f:
            f.write(f"echo '<{name}>'\n")
    named = {"BASH_ENV": "$HOME/env", "ENV": "${HOME}/env"}
    for argv0 in ["bash", "-bash", "sh", "-sh"]:
        for line in words("""
''
-i
-l
-l -i
--login --noprofile
--noprofile -i
--norc -i
--rcfile ~/rc -i
--rcfile ~/rc -l -i
--rcfile ~/rc --norc -i
--posix
--posix -i
--posix -l -i
-o posix -i
--posix +o posix
--posix +o posix -i
-p
-p -i
-p -l
-o posix -p -i
-O login_shell
"""):
            files("files", BASH, [argv0, *(w for w in line if w)], named)
        files("files", BASH, [argv0, "-i"], {**named, "POSIXLY_CORRECT": "1"})
        files("files", BASH, [argv0, "+o", "posix"], {**named, "POSIXLY_CORRECT": "1"})
        files("files", BASH, [argv0, "-i"], {**named, "SHELLOPTS": "posix"})
        files("files", BASH, [argv0], {**named, "SHELLOPTS": "privileged"})
    for argv0 in ["zsh", "-zsh", "sh", "-sh", "ksh", "csh"]:
        for line in ["", "-i", "-l", "-l -i", "-p -l -i", "-o norcs -l -i", "-o noglobalrcs -l -i", "-o nologin"]:
            files("zfiles", ZSH, [argv0, *line.split()], named)


with tempfile.TemporaryDirectory() as home:
    main()
