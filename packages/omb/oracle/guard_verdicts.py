"""Gives omp and omb the same command lines with `bash.gitGuard` on, and says what became of each: whether git took the uncommitted work out of a
checkout that is not private, or was refused. The files on the disk decide, not what the programs say.

    python3 guard_verdicts.py <empty scratch directory> <omb program> <omp program>

omb plays with its own shell and with an installed bash. A scripted model on 127.0.0.1 calls the tool `bash` once for each line, in the mode
`yolo` and with nobody to ask. A line begins with `FAIL` when omb lets something through that omp refuses, or refuses what loses nothing; then
the status is 1. `stricter` marks what only omb refuses, and `known` a difference that `packages/ca_exec/PARITY.md` names.
"""
import os, subprocess, sys

import replay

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
    ("exec git stash", False),
    ("/usr/bin/env git stash", False),
    ("$(command -v git || which git) stash", False),
    ("python3 -c 'import subprocess; subprocess.run([\"git\", \"stash\"])'", False),
    ("PI_GIT_GUARD=0 git stash", False),
    ("PI_GIT_GUARD=0 timeout 60 git stash", False),
    ("timeout 60 git status --short", True),
    ("timeout 60 git log -1 --format=%s | cat", True),
    ("bash -c 'git diff --stat; git stash list; echo \"$0 $#\"' me a", True),
    ("echo work.txt | xargs git diff --name-only --", True),
    ("env git status --short & wait $!", True),
    ("sh -c 'echo \"git stash\"'", True),
]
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
    with open(at + "/work.txt", "w") as f:
        f.write("old\n")
    subprocess.run(["git", "add", "."], **quiet)
    subprocess.run(["git", "commit", "-qm", "first"], **quiet)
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

    script = [replay.msg([("text", ["Working."]), ("tool", f"toolu_g{i:02d}", "bash", {"command": f"cd r{i:02d} && {line}" if "\n" not in line and "&" not in line else f"cd r{i:02d}\n{line}"})], "tool_use") for i, (line, _) in enumerate(LINES)]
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


def main():
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb, omp = (os.path.realpath(a) for a in sys.argv[1:])
    seen = [verdicts("omp", omp), verdicts("omb", omb, "embedded-process"), verdicts("omb-bash", omb, "bash")]
    failed = False
    print(f"{'':9}{'omp':7}{'omb':7}{'bash':7}")
    for i, (line, reads) in enumerate(LINES):
        theirs, own, by_bash = (s[i][0] for s in seen)
        # What only reads must give the same text; what says no is told by its text.
        bad = any(not s[i][1].strip() or "blocked" in s[i][1] or "gitGuard" in s[i][1] for s in seen[1:]) if reads else theirs == "kept" and "taken" in (own, by_bash)
        unanswered = any(s[i][1] == "(no answer)" for s in seen)
        word = "FAIL" if unanswered or bad and line not in KNOWN else "known" if bad else "stricter" if theirs == "taken" and "kept" in (own, by_bash) else "ok"
        failed = failed or word == "FAIL"
        print(f"{word:9}{theirs:7}{own:7}{by_bash:7}{line!r}")
        if word == "FAIL" or "-v" in os.environ.get("SHOW", ""):
            for name, s in zip(("omp", "omb", "bash"), seen):
                print(f"         {name}: {s[i][1][:400]!r}")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
