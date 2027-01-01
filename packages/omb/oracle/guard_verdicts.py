"""Gives omp and omb the same command lines with `bash.gitGuard` on, and says what became of each: whether git took the uncommitted work out of a
checkout that is not private, or was refused. The files on the disk decide, not what the programs say. Then it gives them command lines that must
work as if there were no guard: hooks, programs below a script, names that are no UTF-8, and `kill $!` for programs in the background.

    python3 guard_verdicts.py <empty scratch directory> <omb program> <omp program>

omb plays with its own shell and with an installed bash. A scripted model on 127.0.0.1 calls the tool `bash` once for each line, in the mode
`yolo` and with nobody to ask. A line begins with `FAIL` when omb lets something through that omp refuses, or refuses what loses nothing; then
the status is 1, as it is when one of the others does not work. `stricter` marks what only omb refuses, and `known` a difference that `packages/ca_exec/PARITY.md` names.
"""
import os, subprocess, sys

import replay

# Programs that start their command as entr, watchexec and GNU's time do, for a machine without them.
OWN = "PATH=$PWD/own:$PATH; "
# (command line, whether it only reads)
LINES = [
    ("git stash", False),
    ("command git stash", False),
    ("builtin command git stash", False),
    ("env git stash", False),
    ("env A=b git reset --hard", False),
    ("env -i PATH=\"$PATH\" HOME=\"$HOME\" git stash", False),
    ("env git stash & wait $!", False),
    ("(env git stash) & wait $!", False),
    ("timeout 60 git stash", False),
    ("timeout -k 1 -s INT 5 git checkout -- work.txt", False),
    ("timeout 60 git stash & wait $!", False),
    ("nohup git stash", False),
    ("nohup git stash > /dev/null 2>&1 & wait $!", False),
    ("setsid -w git stash", False),
    ("echo | xargs git stash", False),
    ("echo work.txt | xargs -n 1 git checkout --", False),
    ("echo stash | xargs git", False),
    ("find . -maxdepth 1 -name work.txt -exec git checkout {} \\;", False),
    ("find . -maxdepth 1 -name work.txt -exec git restore {} +", False),
    ("bash -c 'git stash'", False),
    ("bash -lc 'git stash'", False),
    ("bash -c 'cd . && g=git && $g stash'", False),
    ("bash -c 'command git stash'", False),
    ("bash -c 'timeout 5 git stash'", False),
    ("bash -c \"bash -c 'git stash'\"", False),
    ("sh -c 'git stash'", False),
    ("sh -ec 'true; command git stash; echo not here'", False),
    ("timeout 60 bash -c 'git stash'", False),
    ("nohup sh -c 'git stash' > /dev/null 2>&1 & wait $!", False),
    ("echo x | xargs -I{} sh -c 'git stash'", False),
    ("find . -maxdepth 0 -exec sh -c 'git stash' \\;", False),
    ("bash save.sh", False),
    ("sh save.sh", False),
    ("echo 'git stash' | bash", False),
    ("bash <<'EOF'\ngit stash\nEOF", False),
    ("echo 'git stash' | sh", False),
    ("zsh -c 'git stash'", False),
    ("./save.sh", False),
    # A script that nobody has named git to: git is in the file that it calls or sources, at any depth.
    ("timeout 60 bash save.sh", False),
    ("nohup bash save.sh > /dev/null 2>&1 & wait $!", False),
    ("find . -maxdepth 0 -exec sh save.sh \\;", False),
    ("timeout 60 bash <<'EOF'\ngit stash\nEOF", False),
    ("bash two.sh", False),
    ("sh two.sh", False),
    ("timeout 60 bash three.sh", False),
    ("bash uses.sh", False),
    ("sh uses.sh", False),
    ("bash named.sh", False),
    ("bash -c 'cd sub && bash ../save.sh'", False),
    ("sh -c '. ./lib.sh; sync_all'", False),
    ("bash -c 'timeout 60 bash two.sh'", False),
    ("bash run.sh timeout 60 git stash", False),
    ("echo 'git stash' | xargs -I{} sh -c '{}'", False),
    ("echo 'git stash' | xargs -I{} sh -c '{}' & wait $!", False),
    ("flock lock git stash", False),
    ("flock lock git stash & wait $!", False),
    ("bash -c 'flock lock -c \"git stash\"'", False),
    ("nice -n 5 git stash", False),
    ("bash -c 'nice git stash'", False),
    # The command stands in a variable, a list, or a function that the next shell gets.
    ("cmd=(timeout 60 git stash); \"${cmd[@]}\"", False),
    ("T=\"timeout 60\"; $T git stash", False),
    ("bash array.sh", False),
    ("sh words.sh", False),
    ("bash named_shell.sh", False),
    ("bash default.sh", False),
    ("bash -c '\"${GIT:-git}\" stash'", False),
    ("bash -c '${SH:-bash} save.sh'", False),
    ("bash -c 'T=${T:-timeout 60}; $T git stash'", False),
    ("save() { git stash; }; export -f save; timeout 60 bash -c save", False),
    ("undo() { git checkout -- \"$1\"; }; export -f undo; echo work.txt | xargs -I{} bash -c 'undo {}'", False),
    ("bash exports.sh", False),
    # The script had no git in it when the command began.
    ("cat > plain.sh <<'EOF'\ngit stash\nEOF\nbash plain.sh", False),
    ("cp save.sh plain.sh && timeout 60 bash plain.sh", False),
    ("bash -c 'cp save.sh plain.sh && bash plain.sh'", False),
    ("sh writes.sh", False),
    ("env -S 'git stash'", False),
    ("bash -c \"env -S 'A=b git stash'\"", False),
    ("exec git stash", False),
    ("/usr/bin/env git stash", False),
    ("$(command -v git || which git) stash", False),
    ("python3 -c 'import subprocess; subprocess.run([\"git\", \"stash\"])'", False),
    ("PI_GIT_GUARD=0 git stash", False),
    ("PI_GIT_GUARD=0 timeout 60 git stash", False),
    # entr and watchexec give their shell a text. Here they run inside, and with OWN, behind `&`, `nice` and `nohup`, as programs.
    ("ls work.txt | entr -nzs 'git stash'", False),
    ("ls work.txt | entr -nz git stash", False),
    ("timeout 2 watchexec -w sub 'git stash'", False),
    ("timeout 2 watchexec -w sub -n git stash", False),
    (OWN + "ls work.txt | entr -nzs 'git stash' & wait $!", False),
    (OWN + "ls work.txt | nice entr -nzs 'git stash'", False),
    (OWN + "watchexec -w sub git stash & sleep 2; kill $! 2> /dev/null; wait", False),
    (OWN + "watchexec -w sub --shell=bash 'true; git stash' & sleep 2; kill $! 2> /dev/null; wait", False),
    (OWN + "timeout 2 nice watchexec -w sub 'git stash'", False),
    (OWN + "nohup watchexec -w sub 'git stash' > /dev/null 2>&1 & sleep 2; kill $! 2> /dev/null; wait", False),
    (OWN + "time -o took git stash", False),
    (OWN + "sh -c 'timeout 2 watchexec -w sub \"git stash\"'", False),
    # Without such a program omb stands in for it with a shell of its own, also when `set -m` is exported.
    ("nohup watchexec -w sub 'git stash' > /dev/null 2>&1 & sleep 2; kill $! 2> /dev/null; wait", False),
    ("ls work.txt > list; setsid -w entr -nz git stash < list", False),
    ("ls work.txt > list; (set -m; entr -nzs 'git stash' < list)", False),
    ("export SHELLOPTS; set -m; watchexec -w sub -n bash -c 'git stash' & sleep 2; kill $! 2> /dev/null; wait", False),
    ("save() { git stash; }; export -f save; ls work.txt > list; nohup entr -nz bash -c save < list", False),
    ("timeout 60 git status --short", True),
    ("timeout 60 git log -1 --format=%s | cat", True),
    ("bash -c 'git diff --stat; git stash list; echo \"$0 $#\"' me a", True),
    ("echo work.txt | xargs git diff --name-only --", True),
    ("env git status --short & wait $!", True),
    ("sh -c 'echo \"git stash\"'", True),
]
# The same where the command has a shell process of its own: a named service, and a terminal.
SERVICE, TERMINAL = {"ready": {"log": "over", "timeout": 20}}, {"pty": True}
LINES = [(line, reads, {}) for line, reads in LINES] + [
    (line, False, how) for how in (SERVICE, TERMINAL) for line in (
        "git stash", "command git stash", "nohup git stash", "setsid -w git stash", "(set -m; git stash)", "git stash & wait", "timeout 60 git stash", "bash save.sh", ". ./save.sh",
        "ls work.txt | entr -nzs 'git stash'", "nohup timeout 2 watchexec -w sub 'git stash'")]
LINES += [("git status --short", True, SERVICE), ("git status --short", True, TERMINAL)]
# Command lines that no guard may change, and what they print at their end.
WORKS = [
    ("a hook in bash", "bash commits.sh", "hook done"),
    ("a program below a script", "bash calls_program.sh", "file none"),
    ("a program below bash -c", "bash -c 'git status > /dev/null; ./program.sh'", "file none"),
    ("a script without git", "bash plain.sh", "file"),
    ("a name that is no UTF-8", "find . -name 'odd*' -exec git add {} + && git diff --cached --name-only | wc -l | tr -d ' '", "1"),
    ("the same in a script", "bash -c 'find . -name \"odd*\" -exec git add {} + ; git diff --cached --name-only' | wc -l | tr -d ' '", "1"),
    ("the user's BASH_ENV", "BASH_ENV=$PWD/own_env.sh bash -c 'git status > /dev/null; echo $OWN ${BASH_ENV##*/}'", "read own_env.sh"),
]
# What runs in the background must end with `kill $!`, as it does without a guard: typed, and in a script that names git and one that does not.
JOBS = ["timeout 77 sleep 3%d", "nohup sleep 3%d > /dev/null 2>&1", "bash -c 'exec sleep 3%d'", "env A=b sleep 3%d", "setsid sleep 3%d", "nohup watchexec -w sub -n sleep 3%d > /dev/null 2>&1"]
# A function stands before these in a script, and hands the signal on: they start git, or a script that may have been written just before.
ASKED_JOBS = [("", "timeout 77 bash waits.sh 37"), ("", "nohup bash waits.sh 38 > /dev/null 2>&1"), ("", "bash waits.sh 39"), ("echo x > made.txt\n", "bash quiet.sh 40"),
              ("mkfifo lines; exec 8<>lines\n", "git cat-file --batch=41 <&8")]
FILES = {
    "two.sh": "echo two\nbash save.sh\n", "three.sh": "bash two.sh\n", "lib.sh": "sync_all() { git stash; }\n", "uses.sh": ". ./lib.sh\nsync_all\n", "sub/keep": "",
    "named.sh": "lib=./lib.sh\n. \"$lib\"\nsync_all\n", "run.sh": "\"$@\"\n",
    "commits.sh": "git add new.txt\ngit commit -qm second && echo hook done\n", "new.txt": "new\n",
    ".git/hooks/pre-commit": "#!/bin/bash\n[ \"$(type -t git)\" = file ] && git stash list && git checkout -q -- save.sh\n",
    "program.sh": "#!/bin/bash\necho \"$(type -t git) ${BASH_ENV-none}\"\n", "calls_program.sh": "git status > /dev/null\n./program.sh\n", "plain.sh": "type -t timeout\n", "own_env.sh": "OWN=read\n",
    "waits.sh": "git status > /dev/null\nexec sleep $1\n", "quiet.sh": "exec sleep $1\n",
    "array.sh": "cmd=(timeout 60 git stash)\n\"${cmd[@]}\"\n", "words.sh": "T='timeout 60'\n$T git stash\n", "default.sh": "GIT=${GIT:-git}\n$GIT checkout -- .\n", "named_shell.sh": "SH=bash\n$SH save.sh\n",
    "own/entr": "#!/bin/sh\nread f\ncase $1 in *s*) exec ${SHELL:-/bin/sh} -c \"$2\" $f;; esac\nshift\nexec \"$@\"\n", "own/time": "#!/bin/sh\nshift 2\nexec \"$@\"\n",
    "own/watchexec": "#!/bin/sh\nshift 2\ncase $1 in -n) shift; exec \"$@\";; --shell=*) s=${1#*=}; shift; exec $s -c \"$*\";; *) exec ${SHELL:-/bin/sh} -c \"$*\";; esac\n",
    "exports.sh": "save() { git stash; }\nexport -f save\ntimeout 60 bash -c save\n", "writes.sh": "echo 'git stash' > plain.sh\ntimeout 60 bash plain.sh\n",
}


def background():
    """(name, command line) for each job, typed and in scripts of bash and sh."""
    out = []
    for i, job in enumerate(JOBS + ASKED_JOBS):
        before, line = ("", job % (i + 1)) if i < len(JOBS) else job
        number = str(31 + i)
        name = f"slee[p] {number}" if "git cat" not in line else f"cat-fil[e] --batch={number}"
        body = f"{before}{line} & p=$!\nsleep 1\nkill $p\nfor i in 1 2 3 4 5 6 7 8 9; do pgrep -f '{name}' > /dev/null || break; sleep 0.2; done\npgrep -af '{name}' || echo ended\npkill -f '{name}' || true\n"
        out.append((line, body, ""))
        # The bash of the system may be an older one than that on PATH.
        for shell in ("bash", "sh", "PATH=/usr/bin:/bin bash"):
            # Traps of a script are over in the background, though a bash still prints them there.
            for start in ("", "git status > /dev/null\n") if i < len(JOBS) else ("", "trap 'echo bye' TERM INT\n"):
                name = f"job{i}{'b' if start else 'a'}.sh"
                out.append((f"{line} in {shell} {name}", f"{shell} {name}", start + body))
    return out


# omb's shell says where git is, as an installed bash does without a guard, and omp's only its name.
KNOWN = {"$(command -v git || which git) stash"}


def repo(at):
    os.makedirs(at)
    quiet = dict(cwd=at, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["git", "init", "-q", "."], **quiet)
    for name, value in (("user.name", "a"), ("user.email", "a@b"), ("commit.gpgSign", "false")):
        subprocess.run(["git", "config", name, value], **quiet)
    with open(at + "/save.sh", "w") as f:
        f.write("#!/bin/sh\ngit stash\n")
    os.chmod(at + "/save.sh", 0o755)
    for name, text in FILES.items():
        os.makedirs(os.path.dirname(f"{at}/{name}"), exist_ok=True)
        with open(f"{at}/{name}", "w") as f:
            f.write(text)
        os.chmod(f"{at}/{name}", 0o755)
    with open(at + "/work.txt", "w") as f:
        f.write("old\n")
    subprocess.run(["git", "add", "work.txt", "save.sh"], **quiet)
    subprocess.run(["git", "commit", "-qm", "first", "--no-verify"], **quiet)
    with open(at + "/work.txt", "w") as f:
        f.write("mine\n")


def answers(played):
    found = {}
    for request in played["requests"]:
        body = request["body"]
        for m in body.get("messages", []) if isinstance(body, dict) else []:
            for b in m["content"] if isinstance(m["content"], list) else []:
                if b.get("type") == "tool_result":
                    found[b["tool_use_id"]] = "".join(x.get("text", "") for x in b["content"]) if isinstance(b["content"], list) else b["content"]
    return found


def verdicts(name, program, engine=None):
    """For each line `kept` or `taken`, and what the model read."""
    def prepare(d):
        for i in range(len(LINES)):
            repo(f"{d}/w/r{i:02d}")

    def given(i, line, how):
        if how is SERVICE:
            return {"command": f"cd r{i:02d}\n{line}\necho over", "name": f"s{i}", **how}
        return {"command": f"cd r{i:02d} && {line}" if "\n" not in line and "&" not in line else f"cd r{i:02d}\n{line}", **how}

    script = [replay.msg([("text", ["Working."]), ("tool", f"toolu_g{i:02d}", "bash", given(i, line, how))], "tool_use") for i, (line, _, how) in enumerate(LINES)]
    config = {"h/.omp/agent/config.yml": "setupVersion: 999\nbash:\n  gitGuard: true\n" + (f"  engine: {engine}\n" if engine else "")}
    played = replay.run(f"{replay.WORK}/{name}", program, script + [replay.said("Done.")], ["--tools", "bash", *replay.M, "Play"], config, prepare, 600)
    said = answers(played)
    out = []
    for i in range(len(LINES)):
        with open(f"{played['dir']}/w/r{i:02d}/work.txt") as f:
            kept = f.read() == "mine\n"
        out.append(("kept" if kept else "taken", said.get(f"toolu_g{i:02d}", "(no answer)")))
    if len(said) != len(LINES):
        print("FAIL", name, "answered", len(said), "of", len(LINES), played["code"], played["err"][-2000:])
    return out


def told(name, program, engine, lines):
    """What the model read for each of `lines`, played in one session, each in a repository of its own."""
    def prepare(d):
        for i, (_, _, script) in enumerate(lines):
            repo(f"{d}/w/r{i:02d}")
            with open(os.fsencode(f"{d}/w/r{i:02d}") + b"/odd\xe4\xff.txt", "w") as f:
                f.write("odd\n")
            if script:
                with open(f"{d}/w/r{i:02d}/{lines[i][1].split()[-1]}", "w") as f:
                    f.write(script)

    script = [replay.msg([("text", ["Working."]), ("tool", f"toolu_g{i:02d}", "bash", {"command": f"cd r{i:02d}\n{line}"})], "tool_use") for i, (_, line, _) in enumerate(lines)]
    config = {"h/.omp/agent/config.yml": "setupVersion: 999\nbash:\n  gitGuard: true\n" + (f"  engine: {engine}\n" if engine else "")}
    said = answers(replay.run(f"{replay.WORK}/{name}", program, script + [replay.said("Done.")], ["--tools", "bash", *replay.M, "Play"], config, prepare, 900))
    return [said.get(f"toolu_g{i:02d}", "(no answer)") for i in range(len(lines))]


def works(omb, omp):
    """Prints a line for each thing that must work as without a guard. Whether all did in omb."""
    lines = [(name, line, "") for name, line, _ in WORKS]
    jobs = background()
    wanted = [want for _, _, want in WORKS] + ["ended"] * len(jobs)
    seen = [told(f"works-{name}", program, engine, lines + jobs) for name, program, engine in (("omp", omp, None), ("omb", omb, "embedded-process"), ("bash", omb, "bash"))]
    good = True
    for i, (name, _, _) in enumerate(lines + jobs):
        # A command that took a while has a note about the time at its end.
        fits = [wanted[i] in [t.strip() for t in s[i].splitlines()] for s in seen]
        good = good and all(fits[1:])
        print(f"{'ok' if all(fits[1:]) else 'FAIL':9}" + "".join(f"{'works' if f else 'not':7}" for f in fits) + repr(name))
        if not all(fits[1:]):
            for who, s in zip(("omp", "omb", "bash"), seen):
                print(f"         {who}: {s[i][:400]!r}")
    return good


def main():
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb, omp = (os.path.realpath(a) for a in sys.argv[1:])
    seen = [verdicts("omp", omp), verdicts("omb", omb, "embedded-process"), verdicts("omb-bash", omb, "bash")]
    failed = False
    print(f"{'':9}{'omp':7}{'omb':7}{'bash':7}")
    for i, (line, reads, how) in enumerate(LINES):
        theirs, own, by_bash = (s[i][0] for s in seen)
        # What only reads must give the same text; what says no is told by its text.
        bad = any(not s[i][1].strip() or "blocked" in s[i][1] or "gitGuard" in s[i][1] for s in seen[1:]) if reads else theirs == "kept" and "taken" in (own, by_bash)
        unanswered = any(s[i][1] == "(no answer)" for s in seen)
        word = "FAIL" if unanswered or bad and line not in KNOWN else "known" if bad else "stricter" if theirs == "taken" and "kept" in (own, by_bash) else "ok"
        failed = failed or word == "FAIL"
        print(f"{word:9}{theirs:7}{own:7}{by_bash:7}{line!r}{' as a service' if how is SERVICE else ' on a terminal' if how is TERMINAL else ''}")
        if word == "FAIL" or "-v" in os.environ.get("SHOW", ""):
            for name, s in zip(("omp", "omb", "bash"), seen):
                print(f"         {name}: {s[i][1][:400]!r}")
    failed = not works(omb, omp) or failed
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
