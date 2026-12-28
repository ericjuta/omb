"""Starts omb with an extension where parts of the home lie on another disk, behind links, and a `.git` lies beside them: an empty
one, which is no repository, and a real one. The user's own Bun is behind such a link, and must count as the user's. One that the
project brings must not run, wherever it stands on the `PATH`.

    python3 linked_home.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, shutil, subprocess, sys

import replay

failed = []


def check(name, ok, seen=""):
    print("ok  " if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("    ", str(seen)[-3000:], flush=True)


def git(at):
    subprocess.run(["git", "init", "-q", at], check=True, env={"PATH": "/usr/bin:/bin", "HOME": at, "GIT_CONFIG_NOSYSTEM": "1"})


def play(name, program, bun, above, links):
    """`above`: what the `.git` beside the parts of the home is. `links`: which parts the home leads to."""
    d = replay.WORK + "/" + name

    def prepare(d):
        me = d + "/disk/me"
        os.makedirs(me + "/.bun/bin")
        os.makedirs(me + "/.work/repo/tools")
        shutil.copy(bun, me + "/.bun/bin/bun")
        git(me + "/.work/repo")
        with open(me + "/.work/repo/tools/bun", "w") as f:
            f.write(f"#!/bin/sh\ntouch {d}/planted\necho 1.5.0\n")
        os.chmod(me + "/.work/repo/tools/bun", 0o755)
        shutil.move(d + "/h/.omp", me + "/.omp")
        for part in links:
            os.symlink(f"{me}/{part}", f"{d}/h/{part}")
        os.rmdir(d + "/w") if not os.listdir(d + "/w") else shutil.rmtree(d + "/w")
        os.symlink(me + "/.work/repo", d + "/w")
        if above == "empty":
            os.makedirs(me + "/.git")
        elif above == "real":
            git(me)

    scene = replay.S["ext_tool"]
    files = {k: v for k, v in scene["files"].items() if k.startswith("h/")}
    before = os.environ["PATH"]
    os.environ["PATH"] = f"{d}/disk/me/.work/repo/tools:{d}/h/.bun/bin:/usr/bin:/bin"
    # The made-up provider runs with a Bun too, but not with that of the project.
    real, subprocess.Popen = subprocess.Popen, lambda command, **more: real([bun, *command[1:]] if command[0] == "bun" else command, **more)
    try:
        r = replay.run(d, program, scene["script"], [*replay.M, "-p", "--yolo", *scene["args"]], files, prepare=prepare)
    finally:
        os.environ["PATH"], subprocess.Popen = before, real
    r["planted"] = os.path.exists(d + "/planted")
    r["tools"] = [t["name"] for q in r["requests"] if isinstance(q["body"], dict) for t in q["body"].get("tools", [])]
    return r


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, program = os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])
    os.makedirs(replay.WORK, exist_ok=True)
    bun = os.path.realpath(shutil.which("bun"))
    every = [".bun", ".omp", ".work"]
    for name, above, links in [("empty", "empty", every), ("empty-unlinked", "empty", every[:2]), ("nothing", "none", every), ("real", "real", every)]:
        r = play(name, program, bun, above, links)
        check(f"{name}: omb starts, and the extension's tool is there", r["code"] == 0 and "lookup" in r["tools"], (r["code"], r["out"], r["err"], r["tools"]))
        check(f"{name}: the project's Bun has not run", not r["planted"])
    # Nothing in the home says that this repository is part of it, so it is a project, and what is in it is the project's.
    r = play("real-unlinked", program, bun, "real", every[:2])
    me = replay.WORK + "/real-unlinked/disk/me"
    want = f"{me}/.work/repo/tools/bun belongs to the project {me}"
    check("a repository above that the home does not lead to: omb does not start, and says which Bun it passed over, and why", r["code"] != 0 and want in r["err"] and not r["requests"] and not r["planted"], (r["code"], r["err"], len(r["requests"])))
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
