"""Runs omp or omb on a terminal of its own against a scripted model on 127.0.0.1, does what a user would do, and prints
the screens. It also says what each program left behind: modes of the terminal, processes, files.

    python3 screens.py omp <work directory> <directory of the installed omp> [scenario ..]
    python3 screens.py omb <work directory> <omb program> [scenario ..]

The screens go to <work directory>/<omp|omb>/<scenario>.txt, so that `diff -r` compares the two programs. The work
directory must be a scratch directory. Every run gets a home of its own in it and an empty environment: nothing of
the user's omp is read or written. Terminals of the user are never touched.

It starts itself again under `scripts/offline`: a home of its own does not keep omp from the credentials that a cloud
host offers over the network.
"""
import fcntl, hashlib, json, os, pty, re, select, shutil, signal, struct, subprocess, sys, termios, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, HERE + "/../../omb/oracle")
from term import Term
from scenarios import SCENARIOS

OFFLINE = os.path.realpath(HERE + "/../../../scripts/offline")
SERVER = os.environ.get("SCRIPTED_SERVER", HERE + "/../../omb/oracle/server.ts")
KEYS = {"enter": "\r", "esc": "\x1b", "up": "\x1b[A", "down": "\x1b[B", "left": "\x1b[D", "right": "\x1b[C", "pageup": "\x1b[5~", "pagedown": "\x1b[6~", "home": "\x1b[H", "end": "\x1b[F",
        "tab": "\t", "backspace": "\x7f", "ctrl+c": "\x03", "ctrl+d": "\x04", "ctrl+o": "\x0f", "ctrl+z": "\x1a", "alt+enter": "\x1b\r", "ctrl+enter": "\x1b[13;5u", "wheelup": "\x1b[<64;10;5M", "wheeldown": "\x1b[<65;10;5M"}


def isolate(work):
    """Goes on only inside `scripts/offline`, where nothing but this machine can be reached."""
    if not os.environ.get("OMB_OFFLINE"):
        home = os.path.abspath(work) + "/home"
        given = [f"{name}={os.environ[name]}" for name in ("SCRIPTED_SERVER",) if name in os.environ]
        os.execv(OFFLINE, [OFFLINE, "HOME=" + home, *given, sys.executable, "-B", *sys.argv])
    subprocess.run([OFFLINE, "--check"], check=True)


def processes(mark):
    out = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/environ", "rb") as f:
                if mark.encode() in f.read(): out.append((int(pid), open(f"/proc/{pid}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="replace")[:120]))
        except OSError: pass
    return out


class Session:
    def __init__(self, program, given, work, name):
        spec = SCENARIOS[name]
        self.name, self.spec, self.out, self.program, self.hung_up = name, spec, [], program, False
        d = self.dir = f"{work}/{program}/{name}"
        if not os.path.realpath(d).startswith(os.path.realpath(work) + "/") or "/.omp" in os.path.realpath(work): raise SystemExit("refused: " + d)
        shutil.rmtree(d, ignore_errors=True)
        for sub in ("h/.omp/agent", "w", "tmp"): os.makedirs(f"{d}/{sub}")
        files = {"h/.omp/agent/config.yml": spec.get("config", "") + "\nsetupVersion: 999\n", **spec.get("files", {})}
        for path, text in files.items():
            os.makedirs(os.path.dirname(f"{d}/{path}"), exist_ok=True)
            with open(f"{d}/{path}", "wb") as f: f.write(text if isinstance(text, bytes) else text.encode())
        with open(d + "/script.json", "w") as f: json.dump(spec["script"], f)
        open(d + "/log.jsonl", "w").close()
        self.server = subprocess.Popen(["bun", "--no-install", SERVER, d + "/script.json", d + "/log.jsonl"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.port = self.server.stdout.readline().strip()
        self.command = ["bun", "--no-install", given + "/node_modules/@oh-my-pi/pi-coding-agent/src/cli.ts"] if program == "omp" else [given]
        self.rows, self.cols = spec.get("size", (30, 100))
        self.secret, self.frames, self.leaks = spec.get("secret", ""), 0, []

    def start(self, args):
        h = self.dir + "/h"
        env = {"PATH": os.environ["PATH"], "HOME": h, "XDG_CONFIG_HOME": h + "/c", "XDG_DATA_HOME": h + "/d", "XDG_STATE_HOME": h + "/s", "XDG_CACHE_HOME": h + "/x", "TMPDIR": self.dir + "/tmp",
               "ANTHROPIC_BASE_URL": "http://127.0.0.1:" + self.port, "ANTHROPIC_API_KEY": "test-key", "HTTPS_PROXY": "http://127.0.0.1:9", "AWS_EC2_METADATA_DISABLED": "true", "PI_AI_CODEX_CLIENT_VERSION": "0.1.0", "NO_PROXY": "127.0.0.1",
               "TERM": "xterm-256color", "COLORTERM": "truecolor", "LANG": "C.UTF-8", "TZ": "UTC", "SCREENS_RUN": self.dir, **self.spec.get("env", {})}
        self.master, slave = pty.openpty()
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", self.rows, self.cols, 0, 0))
        self.slave = slave
        self.before = termios.tcgetattr(slave)
        self.term = Term(self.rows, self.cols, lambda s: os.write(self.master, s.encode()))
        self.raw = b""; self.partial = b""
        # A shell stands between, as at a user's prompt, so the terminal outlives the program.
        self.proc = subprocess.Popen(self.command + args, cwd=self.dir + "/w", env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True,
                                     preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))

    def pump(self, seconds):
        end = time.time() + seconds
        while True:
            ready, _, _ = select.select([self.master], [], [], max(0, end - time.time()))
            if not ready: return
            try: data = os.read(self.master, 65536)
            except OSError: return
            if not data: time.sleep(max(0, min(0.05, end - time.time()))); return
            self.raw += data
            data = self.partial + data
            text = data.decode("utf-8", errors="ignore")
            cut = 0
            for k in range(1, 4):
                if len(data) >= k and data[-k] >= 0xC0: cut = k if k < (2 if data[-k] < 0xE0 else 3 if data[-k] < 0xF0 else 4) else 0; break
                if len(data) >= k and data[-k] < 0x80: break
            self.partial = data[len(data) - cut:] if cut else b""
            if cut: text = data[:-cut].decode("utf-8", errors="ignore")
            # One picture after the other: several may arrive in one read.
            for frame in re.split(r"(?<=\x1b\[\?2026l)", text) if self.secret else [text]:
                self.term.feed(frame); self.watch()

    def watch(self):
        """Looks for the scenario's secret in the picture, also for a part of it: a field is drawn while it is typed into."""
        if not self.secret: return
        self.frames += 1
        rows = self.term.text()
        if any(part in rows for part in self.parts()) and len(self.leaks) < 3: self.leaks.append(self.clean(rows))

    def parts(self): return [self.secret[i:i + 6] for i in range(len(self.secret) - 5)]

    def secret_kept(self, allowed):
        """The secret was in no picture, no request and no file but those of these names."""
        found = []
        for base, _, names in os.walk(self.dir):
            for f in names:
                path = os.path.join(base, f)
                if f in allowed or f == "script.json" or not os.path.isfile(path): continue
                if any(p.encode() in open(path, "rb").read() for p in self.parts()): found.append(os.path.relpath(path, self.dir))
        raw = self.raw.count(self.secret.encode())
        self.note(f"── the secret in {self.frames} pictures: {len(self.leaks)}, in the output: {raw}, in other files and requests: {', '.join(sorted(found)) or 'none'}")
        if self.leaks or raw or found: self.note("!! the secret got out")
        for picture in self.leaks: self.out += ["   > " + line for line in picture.split("\n")]

    def wait(self, pattern, seconds=60, gone=False):
        end = time.time() + seconds
        while time.time() < end:
            self.pump(0.05)
            if bool(re.search(pattern, self.term.text(), re.S)) != gone: return True
            if self.proc.poll() is not None: self.pump(0.2); break
        self.note(f"!! never saw {'the end of ' if gone else ''}{pattern!r}"); self.snap("then")
        return False

    def settle(self, quiet=0.6, limit=10):
        """Until the picture stays the same."""
        end = time.time() + limit; last = None; since = time.time()
        while time.time() < end:
            self.pump(0.05)
            now = re.sub(r"[⠀-⣿]|\d+(\.\d+)?(ms|s)\b", "", self.term.text())
            if now != last: last, since = now, time.time()
            elif time.time() - since >= quiet: return

    def note(self, line): self.out.append(line)
    def snap(self, title):
        t = self.term
        self.note(f"── {title} " + "─" * 40)
        self.out += [self.clean(line) + "⏎" for line in t.text().split("\n")]
        self.note(f"── caret {t.row},{t.col} {'shown' if t.modes.get(25) else 'hidden'}; title {self.clean(t.title)!r}")

    def clean(self, s): return re.sub(r"127\.0\.0\.1:\d+", "<PORT>", s.replace(self.dir, "<D>"))
    def send(self, text): os.write(self.master, text.encode())

    def finish(self, seconds=20):
        began = time.time(); end = began + seconds
        while self.proc.poll() is None and time.time() < end: self.pump(0.05)
        code = self.proc.poll()
        if self.spec.get("times"): self.note(f"── {time.time() - began:.1f} s until the end")
        self.pump(0.3)
        self.note(f"── ended: exit {code}" if code is not None else "!! did not end: exit None")
        if code is None: self.proc.kill(); self.proc.wait()
        if self.hung_up: self.note("   the terminal is gone")
        else:
            after = termios.tcgetattr(self.slave)
            self.note(f"   line settings {'as before' if after[:4] == self.before[:4] and after[6] == self.before[6] else 'CHANGED'}")
            self.note(f"   modes left on: {', '.join(self.term.left_over()) or 'none'}")
        time.sleep(0.3)
        left = processes("SCREENS_RUN=" + self.dir)
        self.note(f"   processes left: {', '.join(self.clean(c) for _, c in left) or 'none'}")
        for pid, _ in left:
            try: os.kill(pid, signal.SIGKILL)
            except OSError: pass
        for line in self.term.past()[-60:] + self.term.lines(): self.note("   | " + self.clean(line))
        while self.out and self.out[-1] == "   | ": self.out.pop()
        os.close(self.slave); os.close(self.master)

    def run(self):
        try:
            for step in self.spec["steps"]:
                kind, *rest = step if isinstance(step, (tuple, list)) else (step,)
                # A step for one of the programs, where the two want other keys.
                if kind in ("omp", "omb"):
                    if kind != self.program: continue
                    kind, *rest = rest
                if kind == "start": self.start(rest[0] if rest else self.spec.get("args", []))
                elif kind == "wait": self.wait(*rest)
                elif kind == "gone": self.wait(rest[0], gone=True)
                elif kind == "type": self.send(rest[0])
                elif kind == "key": self.send("".join(KEYS[k] for k in rest))
                elif kind == "sleep": self.pump(rest[0])
                elif kind == "settle": self.settle()
                elif kind == "snap": self.settle(); self.snap(rest[0])
                elif kind == "signal": os.kill(self.proc.pid, getattr(signal, rest[0]))
                elif kind == "hangup": os.close(self.master); self.master = os.open("/dev/null", os.O_RDWR); self.hung_up = True
                elif kind == "resize":
                    self.rows, self.cols = rest
                    self.term.resize(*rest); fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", *rest, 0, 0))
                elif kind == "file":
                    path = f"{self.dir}/w/{rest[0]}"; self.note(f"── file {rest[0]}: {open(path).read()!r}" if os.path.exists(path) else f"── file {rest[0]}: absent")
                elif kind == "replace":
                    path = f"{self.dir}/w/{rest[0]}"
                    with open(path) as f: text = f.read()
                    if text.count(rest[1]) != 1: raise SystemExit("replace: not there once: " + rest[1])
                    with open(path, "w") as f: f.write(text.replace(rest[1], rest[2]))
                elif kind == "chmod": os.chmod(f"{self.dir}/{rest[0]}", rest[1])
                elif kind == "secret_kept": self.secret_kept(rest)
                elif kind == "raw_has": self.note(f"── {rest[0]!r} reached the terminal {self.raw.count(rest[0].encode())} times")
                elif kind == "quiet":
                    before = len(self.raw); self.pump(rest[0]); self.note(f"── {len(self.raw) - before} bytes reached the terminal in {rest[0]} s at rest{": " + repr(self.raw[before:][:80]) if len(self.raw) > before else ""}")
                elif kind == "session_has":
                    found = [f for base, _, names in os.walk(self.dir + "/h") for f in names if rest[0].encode() in open(os.path.join(base, f), "rb").read()]
                    self.note(f"── {rest[0]!r} in files of the home: {', '.join(sorted(found)) or 'none'}")
                elif kind == "requests":
                    for line in open(self.dir + "/log.jsonl"):
                        b = json.loads(line)["body"]
                        if isinstance(b, dict): self.note(f"── request: {b.get('model')}, thinking {b.get('thinking')}, effort {b.get('output_config')}")
                elif kind == "heads":
                    # The start of each request, by its hash, and the servers' tools in it.
                    for line in open(self.dir + "/log.jsonl"):
                        b = json.loads(line)["body"]
                        if isinstance(b, dict) and b.get("tools"):
                            head = json.dumps([b.get("system"), b["tools"]], sort_keys=True).encode()
                            self.note(f"── head {hashlib.sha256(head).hexdigest()[:12]}, {sum(t['name'].startswith('mcp__') for t in b['tools'])} tools of servers")
                elif kind == "bodies":
                    for line in open(self.dir + "/log.jsonl"):
                        b = json.loads(line)["body"]
                        if isinstance(b, dict): self.note("── messages: " + self.clean(json.dumps(b.get("messages"), ensure_ascii=False)))
                elif kind == "processes": self.note(f"── running: {', '.join(self.clean(c) for _, c in processes('SCREENS_RUN=' + self.dir) if 'sleep' in c) or 'no command'}")
                elif kind == "finish": self.finish()
                else: raise SystemExit("unknown step " + kind)
            if self.proc.poll() is None: self.note("!! still running after the last step, killed by the script")
        finally:
            for pid, _ in processes("SCREENS_RUN=" + self.dir):
                try: os.kill(pid, signal.SIGKILL)
                except OSError: pass
            self.server.kill(); self.server.wait()
        if hasattr(self, "raw"):
            with open(self.dir + "/raw.bin", "wb") as f: f.write(self.raw)
        return "\n".join(self.out) + "\n"


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("omp", "omb"): raise SystemExit(__doc__)
    isolate(sys.argv[2])
    program, work, given = sys.argv[1], os.path.abspath(sys.argv[2]), os.path.abspath(sys.argv[3])
    for name in sys.argv[4:] or SCENARIOS:
        text = Session(program, given, work, name).run()
        with open(f"{work}/{program}/{name}.txt", "w") as f: f.write(text)
        print(f"{name}: {text.count('!!')} waits failed")


if __name__ == "__main__": main()
