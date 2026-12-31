"""Plays `omb plugin` and `omb install` of a built omb at a real terminal, with a folder and with Git repositories of this machine: a no,
a yes, `doctor`, `disable`, `enable`, `config` and `uninstall`, and the refusals without a terminal and in the shell of an agent. The
extension writes down when it runs and whether it can open the terminal. Needs Git and Bun.

    python3 plugins.py <empty scratch directory> <omb program>

Git asks a stand-in for `ssh` that serves the repositories, and no other machine can be reached. The scene has its own process table, since
omb looks at what the programs above it were started with, and an agent may have started this one.

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import fcntl, json, os, pty, re, select, subprocess, sys, termios, time

import replay

GUARD = "git@git.test:acme/guard"
MESSY = "git@git.test:acme/messy"
QUESTION = "[y/N] "
RUNS = """import { appendFileSync, closeSync, openSync } from "node:fs";
let terminal = "open";
try { closeSync(openSync("/dev/tty", "r+")); } catch (e) { terminal = (e as { code: string }).code; }
appendFileSync(`${process.env.HOME}/ran`, `NAME ${terminal}\\n`);
export default (pi: any) => { pi.on("session_start", () => {}); };
"""
CHANGES = 'appendFileSync(new URL("cache.txt", import.meta.url).pathname, "seen\\n");\n'
SSH = """#!/bin/sh
# git gives the server's command as the last argument
for last; do :; done
case $last in
*acme/guard*) exec git upload-pack GIT/guard ;;
*acme/messy*) exec git upload-pack GIT/messy ;;
esac
echo "no such repository: $last" >&2
exit 1
"""
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def alone():
    """Starts this script again in a process table of its own, where no agent stands above it."""
    if os.environ.get("OMB_SCENE_ALONE") != "1":
        os.environ["OMB_SCENE_ALONE"] = "1"
        os.execvp("unshare", ["unshare", "--user", "--map-current-user", "--pid", "--fork", "--kill-child", "--mount-proc", "--", sys.executable, *sys.argv])
    if os.getpid() != 1:
        raise SystemExit("refused: this scene has no process table of its own")


def plain(raw):
    return re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", raw.decode(errors="replace")).replace("\r", "")


def write(path, text, mode=None):
    """A file that is there keeps its mode, unless one is given: an approval of omb is for the modes of the files too."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)
    if mode is not None:
        os.chmod(path, mode)


def at_terminal(command, cwd, env, answer=None, early=None, seconds=90):
    """Status, all that the terminal shows, and whether it asked. `answer` is typed after the question, and `early` before anything is shown."""
    master, slave = pty.openpty()
    p = subprocess.Popen(command, cwd=cwd, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
    os.close(slave)
    if early:
        os.write(master, early.encode())
    seen, end, again = b"", time.time() + seconds, None
    while time.time() < end:
        if select.select([master], [], [], 0.1)[0]:
            try:
                seen += os.read(master, 65536)
            except OSError:
                break
        elif p.poll() is not None:
            break
        shown = plain(seen)
        if answer is None or QUESTION not in shown:
            continue
        # omb throws away what is typed before it listens, and nothing shows when it does. So an answer that has no effect is typed again.
        if again is None:
            again = time.time() + 0.3
        elif time.time() >= again and set(shown.rsplit(QUESTION, 1)[1].split()) <= {answer.strip()}:
            os.write(master, answer.encode())
            again = time.time() + 5
    if p.poll() is None and time.time() >= end:
        p.kill()
    code = p.wait()
    os.close(master)
    shown = plain(seen)
    return code, shown, QUESTION in shown


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    alone()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    if os.listdir(work):
        raise SystemExit("refused: the scratch directory is not empty")
    home, project = work + "/home", work + "/project"
    for d in (home, project, work + "/tmp"):
        os.makedirs(d)
    write(work + "/bin/ssh", SSH.replace("GIT", work + "/git"), 0o755)
    env = {"PATH": work + "/bin:" + os.environ["PATH"], "HOME": home, "TMPDIR": work + "/tmp", "TERM": "xterm-256color", "LANG": "C.UTF-8"}

    def package(where, name, code, more=None):
        write(where + "/package.json", json.dumps({"name": name, "version": "1.0.0", "omp": {"extensions": ["index.ts"], **(more or {})}}))
        write(where + "/index.ts", code.replace("NAME", name))

    for name, code in (("guard", RUNS), ("messy", RUNS + CHANGES)):
        package(work + "/git/" + name, name, code)
        for args in (("init", "-q", "-b", "main"), ("add", "."), ("-c", "user.name=T", "-c", "user.email=t@e", "commit", "-qm", "one")):
            subprocess.run(["git", *args], cwd=work + "/git/" + name, env={**env, "GIT_CONFIG_NOSYSTEM": "1"}, check=True)
    package(project + "/tool", "tool", RUNS, {"settings": {"key": {"type": "string", "secret": True}}})

    plugins = home + "/.omp/plugins"
    terminal = lambda *words, **more: at_terminal([program, *words], project, env, **more)
    piped = lambda *words: subprocess.run([program, *words], cwd=project, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=90)
    installed = lambda: {p["name"]: p.get("enabled") for p in json.loads(piped("plugin", "list", "--json").stdout)["npm"]}

    def files():
        """Every file and link of the plugins, but for the lock."""
        out = {}
        for root, dirs, names in os.walk(plugins):
            for name in dirs + names:
                path = root + "/" + name
                if os.path.islink(path):
                    out[path] = os.readlink(path)
                elif os.path.isfile(path) and not name.startswith("omb-plugins.lock"):
                    with open(path, "rb") as f:
                        out[path] = f.read()
        return out

    def ran():
        """What extensions have written down since the last look."""
        try:
            with open(home + "/ran") as f:
                return sorted(set(f.read().splitlines()))
        except FileNotFoundError:
            return []
        finally:
            if os.path.exists(home + "/ran"):
                os.remove(home + "/ran")

    def files_of_guard():
        return [c["status"] for c in json.loads(piped("plugin", "doctor", "--json").stdout) if c["name"] == "plugin:guard:files"]

    try:
        code, shown, _ = at_terminal(["sh", "-c", "if (: < /dev/tty) 2>/dev/null; then echo it is open; fi"], project, env)
        check("a program on this terminal can open it", "it is open" in shown, shown)

        r = piped("install", GUARD)
        check("without a terminal it is refused", r.returncode == 2 and "works only at a terminal" in r.stderr and QUESTION not in r.stderr, (r.returncode, r.stdout, r.stderr))
        marked = {**env, "OMPCODE": "1"}
        code, shown, asked = at_terminal([program, "install", GUARD], project, marked, answer="y\n")
        check("in the shell of an agent it is refused", code == 2 and not asked and "does not run in the shell of an agent" in shown, (code, shown))
        code, shown, asked = at_terminal(["sh", "-c", 'unset OMPCODE; "$@"; exit $?', "sh", program, "install", GUARD], project, marked, answer="y\n")
        check("also when the command takes the mark away", code == 2 and not asked and "does not run in the shell of an agent" in shown, (code, shown))
        check("nothing has changed and nothing has run", files() == {} and ran() == [], files().keys())

        code, shown, asked = terminal("install", GUARD, answer="n\n")
        check("the question says from where, which commit and what runs", asked and all(t in shown for t in ("Install guard  1.0.0", "git.test", "commit ", "code that runs in every session: index.ts", "Install guard? [y/N]")), shown)
        check("a no installs nothing and runs nothing", code == 1 and "was not installed" in shown and files() == {} and ran() == [], (code, shown, files().keys()))
        code, shown, asked = terminal("install", GUARD, answer="\n", early="y\n")
        check("a yes from before the question does not count", asked and code == 1 and files() == {} and ran() == [], (code, shown))
        code, shown, asked = terminal("install", GUARD, answer="y\n")
        check("a yes installs it", asked and code == 0 and "Installed guard@1.0.0" in shown and installed() == {"guard": True}, (code, shown))
        seen = ran()
        check("its extension was tried, without a terminal", seen == ["guard ENXIO"], seen)

        code, shown, asked = terminal("install", MESSY, answer="y\n")
        check("a plugin that changes its own files is not installed", asked and code == 1 and "changes its own files while its extensions load" in shown and installed() == {"guard": True} and not any("messy" in p for p in files()), (code, shown, files().keys()))
        ran()

        r = piped("plugin", "doctor")
        check("the doctor finds the approved files, without a terminal", r.returncode == 0 and "plugin:guard:files: The files that you approved on" in r.stdout, (r.returncode, r.stdout, r.stderr))
        copy = os.path.realpath(plugins + "/node_modules/guard") + "/index.ts"
        with open(copy) as f:
            before = f.read()
        write(copy, before + "// changed\n")
        r = piped("plugin", "doctor")
        check("it tells of a changed file", r.returncode == 1 and files_of_guard() == ["error"] and "Somebody has changed its files" in r.stdout, (r.returncode, r.stdout, r.stderr))
        write(copy, before)
        check("and is content when the file is as before", files_of_guard() == ["ok"], files_of_guard())

        code, shown, asked = terminal("plugin", "disable", "guard")
        check("disable asks nothing", code == 0 and not asked and "Disabled guard" in shown and installed() == {"guard": False}, (code, shown))
        code, shown, asked = terminal("plugin", "enable", "guard", answer="n\n")
        check("enable asks, and a no leaves it off", asked and code == 1 and installed() == {"guard": False} and ran() == [], (code, shown))
        code, shown, asked = terminal("plugin", "enable", "guard", answer="y\n")
        seen = ran()
        check("a yes tries it again and turns it on", asked and code == 0 and installed() == {"guard": True} and seen == ["guard ENXIO"], (code, shown, seen))

        code, shown, asked = terminal("install", "./tool", answer="n\n")
        check("a folder is linked only after a yes", asked and code == 1 and "it stays where it is" in shown and installed() == {"guard": True} and ran() == [], (code, shown))
        code, shown, asked = terminal("install", "./tool", answer="y\n")
        check("a yes links it", asked and code == 0 and "Linked tool" in shown and os.path.realpath(plugins + "/node_modules/tool") == project + "/tool" and ran() == ["tool ENXIO"], (code, shown))
        code, shown, asked = terminal("plugin", "config", "set", "tool", "key", "made-up-secret")
        r = piped("plugin", "config", "list", "tool", "--json")
        check("a setting is stored without a question, and a secret is not shown", code == 0 and not asked and r.returncode == 0 and '"key"' in r.stdout and "made-up-secret" not in r.stdout + shown, (code, shown, r.stdout))

        code, shown, asked = terminal("plugin", "uninstall", "guard", "tool")
        check("uninstall asks nothing", code == 0 and not asked and installed() == {}, (code, shown))
        check("the copy is gone, and the folder of the user stays", not any("guard" in p for p in files()) and os.path.isfile(project + "/tool/index.ts"), files().keys())
        left = replay.left_of(home)
        check("no program is left", left == [], left)
    finally:
        replay.left_of(home)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
