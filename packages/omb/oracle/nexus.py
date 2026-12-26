"""Runs omb with its own provider `fireworks-nexus` against a made-up api.fireworks.ai, and beside the plugin
omp-fireworks-nexus, which the user may still have installed.

    python3 nexus.py <empty scratch directory> <omb program> [scenario ..]

PLUGIN names a checkout of the plugin; without it the scenario `plugin` is left out and says so. Servers, homes and the
closed network are those of `logins.py`: nothing reaches Fireworks.
"""
import fcntl, gzip, os, struct, sys

if "OMB_OFFLINE" not in os.environ and "PLUGIN" in os.environ:
    # What starts there gets an empty environment, but for what is named.
    offline = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../scripts/offline")
    os.execv(offline, [offline, "PLUGIN=" + os.path.abspath(os.environ["PLUGIN"]), "PATH=" + os.environ["PATH"], sys.executable, "-B", os.path.abspath(__file__), *(os.path.abspath(a) if i < 2 else a for i, a in enumerate(sys.argv[1:]))])
from logins import *
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../ca_tui/oracle"))
from term import Term

HOSTS.append("api.fireworks.ai")
KEY = "fw-made-up-nexus-key"
WIRE = "accounts/fireworks/models/"
LISTED = ["deepseek-v4p1-flash", "deepseek-v4p1-flash-1214", "glm-5p2"]


class Nexus:
    """The server. `serves` is the model that answers instead of the one that was asked for."""

    def __init__(self, h):
        self.h, self.serves, self.bodies, self.plan = h, None, [], None
        h.world.also = self.answer

    def answer(self, host, method, path, headers, body):
        if host != "api.fireworks.ai":
            return None
        if headers.get("authorization") != "Bearer " + KEY:
            return 401, "application/json", json.dumps({"error": {"message": "unauthorized"}})
        if path.startswith("/v1/serverless"):
            rows = [{"id": n, "usage_identifier": WIRE + n, "display_name": n, "context_length": 100000, "supports_tools": True, "input_modalities": ["text"], "output_modalities": ["text"], "serverless_mode": "standard"} for n in LISTED]
            return 200, "application/json", json.dumps({"object": "list", "data": rows, "models": rows})
        user = "accounts/made-up/users/a"
        known = {"/v1/accounts": {"accounts": [{"name": "accounts/made-up"}]}, "/v1/accounts/made-up/users": {"users": [{"name": user}]}, "/v1/accounts/made-up/nexusPlans": {"nexusPlans": [{"state": "ACTIVE", "level": "PRO"}]}, "/v1/%s/nexusPlanUsage" % user: self.plan}
        if path.split("?")[0] in known and known[path.split("?")[0]]:
            return 200, "application/json", json.dumps(known[path.split("?")[0]])
        if path.endswith("/chat/completions"):
            raw = self.h.world.raw
            asked = json.loads(gzip.decompress(raw) if headers.get("content-encoding") == "gzip" else raw)
            self.bodies.append(asked)
            chunk = {"id": "c", "object": "chat.completion.chunk", "created": 1, "model": self.serves or asked["model"]}
            said = [{**chunk, "choices": [{"index": 0, "delta": {"role": "assistant", "content": "hello from nexus"}, "finish_reason": None}]},
                    {**chunk, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 10, "completion_tokens": 3, "total_tokens": 13}}]
            return 200, "text/event-stream", "".join("data: %s\n\n" % json.dumps(c) for c in said) + "data: [DONE]\n\n"
        return 404, "application/json", "{}"

    def ask(self, model, *args, **env):
        self.bodies.clear()
        got = self.h.run(*SAY, *args, "--model", model, "hi", **env)
        return got, [b["model"] for b in self.bodies]


def answered(got): return got[0] == 0 and got[1].endswith("hello from nexus")


def pasted():
    h = Home("pasted")
    n = Nexus(h)
    h.sql("INSERT INTO auth_credentials (provider, credential_type, data) VALUES ('fireworks-nexus', 'api_key', ?)", json.dumps({"key": KEY, "source": "login"}))
    got, models = n.ask("fireworks-nexus/deepseek-v4.1-flash")
    check("a pasted key: the model answers", answered(got) and models == [WIRE + "deepseek-v4p1-flash"], (got, models))
    check("the key goes to Fireworks only", {r["host"] for r in h.world.log if KEY in json.dumps(r)} == {"api.fireworks.ai"}, {r["host"] for r in h.world.log})
    check("and is shown nowhere", KEY not in got[1] + got[2], got)
    for old in ("deepseek-v4p1-flash-1214", "DeepSeek-v4p1-flash-1214"):
        got, models = n.ask("fireworks-nexus/" + old)
        check("the plugin's name %s finds the model" % old, answered(got) and models == [WIRE + "deepseek-v4p1-flash-1214"], (got, models))
    n.serves = WIRE + "glm-5p2"
    got, models = n.ask("fireworks-nexus/deepseek-v4.1-flash")
    check("another model answers: the run fails and names both", got[0] != 0 and "answered with glm-5" in got[1] + got[2] and "deepseek-v4.1-flash was asked for" in got[1] + got[2], (got, models))
    print("        it says: " + (got[2] or got[1])[-300:])
    n.serves = None


def command():
    h = Home("command")
    n = Nexus(h)
    with open(h.dir + "/the-key", "w") as f:
        f.write(KEY + "\n")
    with open(h.dir + "/.omp/agent/models.yml", "w") as f:
        f.write('providers:\n  fireworks-nexus:\n    apiKey: "!cat %s/the-key"\n' % h.dir)
    got, models = n.ask("fireworks-nexus/deepseek-v4.1-flash")
    check("a key from a command in models.yml: the model answers", answered(got) and models == [WIRE + "deepseek-v4p1-flash"], (got, models))
    check("the key is shown nowhere and stored nowhere", KEY not in got[1] + got[2] and [p for p, _, names in os.walk(h.dir) for name in names if name != "the-key" and KEY.encode() in open(p + "/" + name, "rb").read()] == [], got)
    with open(h.dir + "/.omp/agent/models.yml", "w") as f:
        f.write('providers:\n  fireworks-nexus:\n    apiKey: "!echo made-up-output; echo the vault is locked >&2; exit 3"\n')
    got, models = n.ask("fireworks-nexus/deepseek-v4.1-flash")
    check("a command that fails: nothing is sent", got[0] != 0 and models == [], (got, models))
    check("omb says how it ended, and nothing that it printed", "ended with status 3." in got[1] + got[2] and "not found" not in got[1] + got[2] and "made-up-output" not in got[1] + got[2] and "vault" not in got[1] + got[2], got)
    print("        it says: " + (got[2] or got[1])[-300:])


def login(h, hours):
    h.sql("DELETE FROM auth_credentials WHERE provider = 'fireworks-nexus'")
    h.add_login("fireworks-nexus", {"access": KEY, "refresh": "nexus-made-up-refresh", "expires": int((time.time() + hours * 3600) * 1000), "accountId": "accounts/made-up/users/a"}, "account:made-up")


def ends():
    """A sign-in to Nexus lasts 7 days and cannot be renewed."""
    h = Home("ends")
    n = Nexus(h)
    model = "fireworks-nexus/deepseek-v4.1-flash"
    login(h, 100)
    got, models = n.ask(model)
    check("a sign-in with days left: the model answers and nothing is said", answered(got) and "sign-in" not in got[2], (got, models))
    login(h, 5.5)
    got, models = n.ask(model)
    check("a sign-in that ends today still answers, and omb says when it ends", answered(got) and "ends in 5 hours" in got[2] and "omb login fireworks-nexus" in got[2], (got, models))
    login(h, -1)
    got, models = n.ask(model)
    check("a sign-in that has ended: omb says so and sends nothing", got[0] != 0 and "has ended" in got[1] + got[2] and "not found" not in got[1] + got[2] and models == [], (got, models))
    print("        it says: " + (got[2] or got[1])[-300:])


class Screen:
    """omb's interactive mode on a terminal of 40 rows and 110 columns."""

    def __init__(self, h, *args, **env):
        self.master, slave = pty.openpty()
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 110, 0, 0))
        self.term = Term(40, 110, lambda s: os.write(self.master, s.encode()))
        self.p = h.start(*args, stdin=slave, stdout=slave, stderr=slave, TERM="xterm-256color", LANG="C.UTF-8", **env)
        os.close(slave)

    def wait(self, text, seconds=30):
        until = time.time() + seconds
        rest = b""
        while time.time() < until:
            if select.select([self.master], [], [], 0.1)[0]:
                try:
                    rest += os.read(self.master, 65536)
                except OSError:
                    break
                # A character may be cut at the end of what was read.
                cut = len(rest)
                while cut and rest[cut - 1] & 0xC0 == 0x80:
                    cut -= 1
                if cut and rest[cut - 1] >= 0xC0:
                    cut -= 1
                else:
                    cut = len(rest)
                self.term.feed(rest[:cut].decode("utf8", "replace"))
                rest = rest[cut:]
            if text and text in self.term.text():
                return True
        return not text

    def enter(self, line):
        os.write(self.master, line.encode())
        self.wait("", 0.6)
        os.write(self.master, b"\r")

    def close(self):
        for _ in range(2):
            os.write(self.master, b"\x03")
            self.wait("", 0.3)
        self.wait("", 1.5)
        if self.p.poll() is None:
            self.p.kill()
        self.p.wait()
        os.close(self.master)


def meter():
    """`/usage` asks for the plan of a pasted key, says why there is none, and when a sign-in ends."""
    end = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 7200))
    begun = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 86400))
    plan = {"rollingWindow": {"usedPercent": 37, "endTime": end}, "monthly": {"usedPercent": 12, "startTime": begun, "endTime": end}}
    for name, is_login, has_plan, wanted in [("plan", False, True, ["37", "12"]), ("no-plan", False, False, ["No plan usage of Fireworks Nexus"]), ("login-ends", True, True, ["37", "ends in 5 hours"])]:
        h = Home("meter-" + name)
        h.settings("setupVersion: 999\n")
        n = Nexus(h)
        n.plan = plan if has_plan else None
        if is_login:
            login(h, 5.5)
        else:
            h.sql("INSERT INTO auth_credentials (provider, credential_type, data) VALUES ('fireworks-nexus', 'api_key', ?)", json.dumps({"key": KEY, "source": "login"}))
        s = Screen(h, "--model", "fireworks-nexus/deepseek-v4.1-flash")
        ready = s.wait("deepseek", 40) or s.wait("DeepSeek", 5)
        s.enter("/usage")
        seen = ready and all(s.wait(w, 20) for w in wanted)
        check("/usage, %s" % name, seen and KEY not in s.term.text(), s.term.text())
        print("\n".join("        | " + row for row in s.term.text().split("\n") if row.strip())[:3000])
        s.close()


def plugin():
    source = os.environ.get("PLUGIN")
    if not source:
        return print("left out: plugin, because PLUGIN is not set")
    h = Home("plugin")
    n = Nexus(h)
    root = h.dir + "/.omp/plugins"
    package = root + "/node_modules/@ericjuta/omp-fireworks-nexus"
    os.makedirs(package)
    shutil.copytree(source + "/src", package + "/src")
    for name in ("package.json", "index.ts"):
        shutil.copy(source + "/" + name, package)
    # Says that the plugin's code has run, whatever omb says.
    with open(package + "/index.ts") as f:
        text = f.read()
    with open(package + "/index.ts", "w") as f:
        f.write('import { appendFileSync as noteRun } from "node:fs";\nnoteRun(%s, "ran\\n");\n' % json.dumps(h.dir + "/ran") + text)
    with open(root + "/package.json", "w") as f:
        json.dump({"name": "omp-plugins", "private": True, "dependencies": {"@ericjuta/omp-fireworks-nexus": "0.4.0"}}, f)
    env = {"PATH": os.path.dirname(shutil.which("bun")) + ":/usr/bin:/bin", "FIREWORKS_NEXUS_API_KEY": KEY}

    def play(title, wants_run, *args, works=True):
        if os.path.exists(h.dir + "/ran"):
            os.remove(h.dir + "/ran")
        # Not with --no-tools, which leaves all extensions out by itself.
        n.bodies.clear()
        got = h.run("-p", "--no-session", *args, "--model", "fireworks-nexus/deepseek-v4.1-flash", "hi", **env)
        models = [b["model"] for b in n.bodies]
        ran = os.path.exists(h.dir + "/ran")
        check("%s: the plugin %s" % (title, "runs" if wants_run else "does not run"), ran == wants_run, (ran, got))
        if works is not None:
            check(title + ": omb's own provider answers", answered(got) and models == [WIRE + "deepseek-v4p1-flash"], (got, models))
        print("        status %d; stderr: %s" % (got[0], got[2][-500:]))

    play("nothing turned off", True, works=None)
    play("--no-extension omp-fireworks-nexus", False, "--no-extension", "omp-fireworks-nexus")
    h.settings("disabledExtensions:\n  - extension-module:omp-fireworks-nexus\n")
    play("disabledExtensions with extension-module:omp-fireworks-nexus", False)
    h.settings("disabledExtensions: [extension-module:omp-fireworks-nexus]\n")
    play("the same on one line", False)
    # What does not work, so that nobody is told to write it.
    h.settings("disabledExtensions:\n  - omp-fireworks-nexus\n")
    play("the name alone in disabledExtensions", True, works=None)
    h.settings('disabledExtensions:\n  - "extension-module:@ericjuta/omp-fireworks-nexus"\n')
    play("the package's whole name in disabledExtensions", True, works=None)


if __name__ == "__main__":
    run_scenarios([pasted, command, ends, meter, plugin])
