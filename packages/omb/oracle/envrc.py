"""Plays a project with an `.envrc` for direnv on the screen of a built omb with a scripted model.

With `secrets.enabled: on` no request and no file of omb's home holds the password that the `.envrc` sets: not from the first command, not
from an agent, not after the value has changed, and not after the `.envrc` has. Each command writes the SHA-256 of what it got, so it is
known that it had the real value. In a session that goes on, `write` puts the real value for an old placeholder before any command has run.
On a small screen the question about a long `.envrc` takes no yes before its end was seen, and a no at
once; nothing of the file has run until then. A file that is too long is refused with the reason.

    python3 envrc.py <empty scratch directory> <omb program>

`direnv` is a program of this script. It allows every file, runs it, and says what it has set. Prints a line that begins with `ok` or
`FAIL` for each check, and ends with status 1 when one failed.
"""
import hashlib, json, os, re, subprocess, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
import scenarios, screens

# What a shell with direnv leaves for omb: longer than a line of output may be.
INHERITED = "eJyrVkpUsqpW" * 200
CONFIG = 'secrets:\n  enabled: "on"\ntools:\n  approvalMode: yolo\n'
MODEL = ["--model", "anthropic/claude-sonnet-4-5"]
# Made up, and with nothing in them that stands in a request by itself.
VALUES = ["kV7pQz3mWx9tRb2nLs5y", "Hd4fJc8gTy6vBn1qMe0u", "Zr5wPk2xSa7dUi9oCf3h"]
KEYS = screens.KEYS
QUESTION = "This project wants to start something"
FAKE_DIRENV = r'''
import base64, json, os, subprocess, sys, zlib
path = os.path.realpath(".envrc")
if sys.argv[1] == "status":
    print(json.dumps({"state": {"foundRC": {"allowed": 0, "path": path}}}))
    raise SystemExit
ran = subprocess.run(["/bin/bash", "--noprofile", "--norc", "-c", ". ./.envrc >&2; env -0"], stdout=subprocess.PIPE, check=True).stdout
now = dict(v.split("=", 1) for v in ran.decode().split("\0") if v)
out = {k: v for k, v in now.items() if os.environ.get(k) != v and k not in ("_", "SHLVL", "PWD", "OLDPWD")}
seen = [{"path": p, "modtime": int(os.stat(p).st_mtime), "exists": True} for p in (path, os.path.dirname(os.path.dirname(path)) + "/value") if os.path.exists(p)]
watches = base64.urlsafe_b64encode(zlib.compress(json.dumps(seen).encode())).decode()
diff = base64.urlsafe_b64encode(zlib.compress(json.dumps({"p": {}, "n": out}).encode())).decode()
print(json.dumps({**out, "DIRENV_FILE": path, "DIRENV_DIFF": diff, "DIRENV_WATCHES": watches}))
'''
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-4000:].replace("\n", "\n    "), flush=True)


def show(name):
    """A command that notes what it got, and prints the value itself for the model."""
    return replay.tool(("bash", {"command": f'printf %s "$DB_PASSWORD" | sha256sum | cut -c1-64 > ../{name}; echo "{name} is <$DB_PASSWORD>"; env | grep ^DIRENV_ > ../{name}.state'}))


def script(*prompts, more=()):
    """`prompts`: the word of each prompt and its steps. Those of later ones stand first, since the first words stay in the conversation."""
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    own = [{**step, "when": [word, "FIRST", *quiet]} for word, *steps in reversed(prompts) for step in steps]
    late = [{**replay.said("Noted."), "when": ["FIRST", *quiet]} for _ in range(10)]
    return [*own, *late, *({**step, "when": [who, "!FIRST", *quiet]} for who, step in more), *replay.JUDGED, *replay.JUDGED, replay.said("Beside.")]


def mark(d):
    """The first line of each `.envrc` here: it leaves a line in `ran`."""
    return f'echo x >> "{d}/ran"\n'


def runs(d):
    if not os.path.exists(d + "/ran"):
        return 0
    with open(d + "/ran") as f:
        return len(f.readlines())


def write(path, text):
    with open(path, "w") as f:
        f.write(text)


class Omb(screens.Session):
    def __init__(self, work, program, name, steps, size=(40, 120)):
        scenarios.SCENARIOS[name] = dict(config=CONFIG, steps=[], script=steps, size=size, env={"DIRENV_DIFF": INHERITED, "DIRENV_DIR": "-/elsewhere"})
        super().__init__("omb", program, work, name)

    def text(self):
        return self.term.text()

    def words(self):
        """The screen without its frames and line ends."""
        return " ".join(re.sub(r"[│┃▌▐█▏▕]", " ", self.text()).split())

    def asks(self):
        return QUESTION in self.text()

    def until(self, what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and self.proc.poll() is None:
            self.pump(0.1)
            if what():
                return True
        return bool(what())

    def prompt(self, word):
        self.send(word + ", please")
        self.pump(0.5)
        self.send("\r")

    def got(self, name, value):
        """Whether the command `name` has run, and with this value."""
        path = f"{self.dir}/{name}"
        self.until(lambda: os.path.exists(path) and os.path.getsize(path) == 65)
        if not os.path.exists(path):
            return False
        with open(path) as f:
            return f.read().strip() == hashlib.sha256(value.encode()).hexdigest()

    def requests(self):
        with open(self.dir + "/log.jsonl") as f:
            return [json.loads(line)["body"] for line in f]

    def told(self, name):
        """What the model read as the value of `name`, once for each different answer. `None`: it never got the result."""
        found = set()
        for body in self.requests():
            for m in body.get("messages", []) if isinstance(body, dict) else []:
                for b in m["content"] if isinstance(m["content"], list) else []:
                    if b.get("type") == "tool_result":
                        found.update(re.findall(name + " is <([^<>]*)>", json.dumps(b["content"])))
        return found or None

    def saved_placeholder(self, name):
        """The one that stands for the value of `name` in the session's file. In a request it can have a short name."""
        for base, _, names in os.walk(self.dir + "/h/.omp/agent/sessions"):
            for n in names:
                with open(os.path.join(base, n), errors="replace") as f:
                    found = re.search(name + r" is <(\$\$[^$<>]+\$\$)>", f.read())
                if found:
                    return found.group(1)
        return None

    def answer_with(self, steps):
        """Another script for the next start."""
        self.server.terminate()
        self.server.wait()
        write(self.dir + "/script.json", json.dumps(steps))
        self.server = subprocess.Popen(["bun", "--no-install", screens.SERVER, self.dir + "/script.json", self.dir + "/log.jsonl"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.port = self.server.stdout.readline().strip()

    def told_placeholder(self, name):
        self.until(lambda: self.told(name), 30)
        found = self.told(name) or {""}
        return all(re.fullmatch(r"\$\$[^$]+\$\$", t) for t in found)

    def places_of_passwords(self, written=None):
        """The requests and the files of omb's home that hold a part of a password. The journal of changes has whole contents of files, as
        in omp, so it may hold what the tool `write` has `written`, when nobody else may read it."""
        parts = [v[i:i + 8].encode() for v in VALUES for i in range(len(v) - 7)]
        found = []
        for place in (self.dir + "/log.jsonl", self.dir + "/h", self.dir + "/tmp"):
            for path in [place] if os.path.isfile(place) else [os.path.join(base, n) for base, _, names in os.walk(place) for n in names]:
                if os.path.isfile(path) and not os.path.islink(path):
                    with open(path, "rb") as f:
                        data = f.read()
                    if written and os.path.basename(path) == "changes.jsonl" and os.stat(path).st_mode & 0o777 == 0o600:
                        data = data.replace(written.encode(), b"")
                    if any(p in data for p in parts):
                        found.append(os.path.relpath(path, self.dir))
        return found

    def read_on(self, *keys):
        """Page after page to the end of the question, with `keys` right behind each. Returns every screen. Rows that were never drawn do not
        count as read, so each page has to be there before the next key."""
        pages = [self.text()]
        for _ in range(400):
            before = pages[-1]
            if not re.search(r"\d+ more rows? to read", before):
                break
            self.send(KEYS["pagedown"] + "".join(keys))
            self.until(lambda: self.text() != before, 5)
            self.settle(0.3)
            pages.append(self.text())
        return pages

    def start_it(self):
        """The yes, once the end was on the screen."""
        self.pump(1)
        self.send(KEYS["down"])
        chosen = self.until(lambda: any("❯" in line and "Start it" in line for line in self.text().split("\n")), 5)
        check("the yes can be chosen now", chosen, self.text())
        self.send("\r")
        return self.until(lambda: "Allowed. Commands get the variables" in self.words() and not self.asks(), 20)

    def leave(self):
        self.settle()
        self.send("/exit")
        self.pump(0.5)
        self.send("\r")
        self.finish(30)
        check("omb ends with status 0 and leaves nothing behind", self.proc.returncode == 0 and "processes left: none" in "\n".join(self.out), "\n".join(self.out[:12]))
        self.out = []

    def close(self):
        self.server.terminate()
        self.server.wait()
        if getattr(self, "proc", None) and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait()
        replay.left_of(self.dir + "/h")


def hidden(work, program):
    first, second, third = VALUES
    s = Omb(work, program, "hidden", script(
        ("FIRST", show("one"), replay.said("First is done.")),
        ("SECOND", replay.spawn({"name": "Alpha", "task": "ALPHA: do it."}), replay.said("Second began.")),
        ("THIRD", show("two"), replay.said("Third is done.")),
        ("FOURTH", show("three"), replay.said("Fourth is done.")),
        ("FIFTH", show("four"), replay.said("Fifth is done.")),
        more=[("ALPHA:", show("agent")), ("ALPHA:", replay.said("Alpha is done."))]))
    envrc = s.dir + "/w/.envrc"
    try:
        write(s.dir + "/value", first)
        write(envrc, mark(s.dir) + f'export DB_PASSWORD="$(cat "{s.dir}/value")"\n')
        s.start(MODEL)
        check("omb asks about the .envrc", s.until(s.asks), s.text())
        s.read_on()
        check("the yes is taken", s.start_it(), s.text())
        s.prompt("FIRST")
        check("the first command has the password", s.got("one", first), s.text())
        check("the model gets a placeholder for it", s.told_placeholder("one"), s.told("one"))

        s.settle()
        s.prompt("SECOND")
        check("the command of an agent has the password", s.got("agent", first), s.text())
        check("the agent's model gets a placeholder for it", s.told_placeholder("agent"), s.told("agent"))
        s.until(lambda: any("FIRST" in b and "Alpha is done." in b for b in map(json.dumps, s.requests())), 30)

        s.settle()
        write(s.dir + "/value", second)
        s.prompt("THIRD")
        check("once the value has changed, a command has the new one", s.got("two", second), s.text())
        check("the model gets a placeholder for that too", s.told_placeholder("two"), s.told("two"))
        check("and it is another one", s.told("two") != s.told("one"), s.told("two"))

        s.settle()
        before = runs(s.dir)
        write(envrc, mark(s.dir) + f"export DB_PASSWORD={third}\n")
        s.prompt("FOURTH")
        check("an .envrc that has changed gives nothing without a new yes", s.got("three", "") and runs(s.dir) == before, s.text())
        s.until(lambda: s.told("three"), 30)
        s.leave()

        s.start([*MODEL, "-c"])
        check("the next session asks again, and says that it has changed", s.until(s.asks) and "it has changed since you allowed it" in " ".join(re.sub(r"[│┃▌▐█▏▕]", " ", p) for p in s.read_on()), s.text())
        check("nothing of it has run before the yes", runs(s.dir) == before)
        check("the yes is taken", s.start_it(), s.text())
        s.prompt("FIFTH")
        check("a command has the password of the changed .envrc", s.got("four", third), s.text())
        check("the model gets a placeholder for it", s.told_placeholder("four"), s.told("four"))
        s.leave()

        old = s.saved_placeholder("four")
        check("the session's file has a placeholder", old is not None)
        s.answer_with(script(("SIXTH", replay.tool(("write", {"path": "password.txt", "content": old or ""})), replay.said("Sixth is done."))))
        before = runs(s.dir)
        s.start([*MODEL, "-c"])
        s.wait(scenarios.READY)
        s.settle()
        check("what is allowed is not asked about again", not s.asks(), s.text())
        s.prompt("SIXTH")
        written = s.dir + "/w/password.txt"
        s.until(lambda: os.path.exists(written))
        s.settle()
        with open(written) as f:
            text = f.read()
        check("an old placeholder has its value before any command has run", text.strip() == third and runs(s.dir) > before, text if text.strip() != third else "direnv has not run")
        s.leave()
        check("no command got direnv's notes for itself, not even those from the shell around omb", all(os.path.getsize(f"{s.dir}/{n}.state") == 0 for n in ("one", "agent", "two", "three", "four")))
        places = s.places_of_passwords(written=third)
        check("no request holds a part of a password, and no file of omb's but the journal of what was written", not places, places)
    finally:
        s.close()


def read_to_the_end(work, program):
    password = VALUES[0]
    s = Omb(work, program, "long", script(
        ("FIRST", show("one"), replay.said("First is done.")),
        ("SECOND", show("two"), replay.said("Second is done.")),
        ("THIRD", show("three"), replay.said("Third is done."))), size=(20, 60))
    lines = [f": line {i:03}" for i in range(1, 301)]
    unread = lambda: re.search(r"\d+ more rows? to read", s.text())
    try:
        write(s.dir + "/w/.envrc", mark(s.dir) + "\n".join(lines) + f"\nexport DB_PASSWORD={password}\n")
        s.start(MODEL)
        check("on a small screen omb asks, and says that there is more to read", s.until(lambda: s.asks() and unread()) and lines[-1] not in s.text(), s.text())
        s.settle()
        s.send(KEYS["esc"])
        check("a no is possible before anything was read", s.until(lambda: not s.asks() and "without the project's .envrc" in s.words(), 10), s.text())
        s.prompt("FIRST")
        check("after the no a command runs without it", s.got("one", "") and runs(s.dir) == 0, s.text())
        s.until(lambda: s.told("one"), 30)
        s.leave()

        s.start([*MODEL, "-c"])
        check("the next session asks again", s.until(lambda: s.asks() and unread()), s.text())
        s.pump(1)
        for keys in ("\r", KEYS["ctrl+enter"], "\x11", KEYS["up"] + "\r"):
            s.send(keys)
            s.pump(0.3)
        check("no key is a yes before the end was seen", s.asks() and unread() and runs(s.dir) == 0, s.text())
        s.prompt("SECOND")
        check("a command that comes before the answer runs without it", s.got("two", "") and runs(s.dir) == 0, s.text())
        s.until(lambda: s.told("two"), 30)
        s.settle()
        # Down and Enter come together with each page, so with the last one too.
        pages = "\n".join(s.read_on(KEYS["down"], "\r"))
        missing = [line for line in [*lines, f"export DB_PASSWORD={password}"] if line not in pages]
        check("every line of the file was on the screen", not missing, missing)
        check("keys that came with the last page are no yes", s.asks() and not unread() and runs(s.dir) == 0, s.text())
        check("then the yes is taken", s.start_it(), s.text())
        s.prompt("THIRD")
        check("and a command has the password", s.got("three", password) and runs(s.dir) > 0, s.text())
        check("the model gets a placeholder for it", s.told_placeholder("three"), s.told("three"))
        s.leave()
        check("no request and no file of omb's holds a part of the password", not s.places_of_passwords(), s.places_of_passwords())
    finally:
        s.close()


def too_long(work, program):
    s = Omb(work, program, "too_long", script(("FIRST", show("one"), replay.said("First is done."))))
    try:
        write(s.dir + "/w/.envrc", mark(s.dir) + ": fine\n" * 1000 + f"export DB_PASSWORD={VALUES[0]}\n")
        s.start(MODEL)
        check("a file with too many lines is refused, with the reason", s.until(lambda: "it has 1002 lines, and more than 1000 are too much to read in a question" in s.words()), s.text())
        s.settle()
        check("there is no question about it", not s.asks(), s.text())
        s.prompt("FIRST")
        check("and a command runs without it", s.got("one", "") and runs(s.dir) == 0, s.text())
        s.until(lambda: s.told("one"), 30)
        s.leave()
    finally:
        s.close()
    d = work + "/printed"
    r = replay.run(d, program, [show("one"), replay.done], ["-p", *replay.M, "--tools", "bash", "START"],
        {"h/.omp/agent/config.yml": CONFIG, "w/.envrc": mark(d) + "# " + "x" * 65_536 + f"\nexport DB_PASSWORD={VALUES[0]}\n"})
    with open(d + "/one") as f:
        empty = f.read().strip() == hashlib.sha256(b"").hexdigest()
    check("with -p a file with too many bytes is refused, with the reason", "it has more than 64 KB" in r["err"], r["err"])
    check("and a command runs without it there too", empty and runs(d) == 0, r["out"])


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK, replay.OMP = work, program
    os.makedirs(work + "/bin")
    write(work + "/bin/direnv", f"#!{sys.executable}\n" + FAKE_DIRENV.lstrip())
    os.chmod(work + "/bin/direnv", 0o755)
    os.environ["PATH"] = work + "/bin:" + os.environ["PATH"]
    hidden(work, program)
    read_to_the_end(work, program)
    too_long(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
