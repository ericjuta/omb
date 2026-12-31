"""Runs omb with logins in a made-up agent.db against made-up servers, and checks what it asks and stores.

    python3 logins.py <empty scratch directory> <omb program>

Every request of omb goes to a proxy on 127.0.0.1 that answers in the name of all hosts, with certificates of an
authority made for the run. So nothing leaves the machine, and a request that omb must not send is seen. Homes and
databases are made here; nothing of the user's omp is read. Needs `openssl` and `cc`.

It runs inside `scripts/offline`, which PORTING.md explains.
"""
import base64, gzip, hashlib, json, os, pty, pwd, re, select, shutil, signal, socket, sqlite3, ssl, subprocess, sys, termios, threading, time, urllib.parse, urllib.request

OFFLINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../scripts/offline")
if "OMB_OFFLINE" not in os.environ:
    os.execv(OFFLINE, [OFFLINE, sys.executable, *(os.path.abspath(a) if i < 3 else a for i, a in enumerate(sys.argv))])
subprocess.run([OFFLINE, "--check"], check=True)

WORK, OMB = os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])
if WORK.startswith(os.path.realpath(pwd.getpwuid(os.getuid()).pw_dir) + "/.omp") or (os.path.isdir(WORK) and os.listdir(WORK)):
    raise SystemExit("the scratch directory must be empty")
os.makedirs(WORK, exist_ok=True)
HOSTS = ["auth.openai.com", "chatgpt.com", "*.chatgpt.com", "api.openai.com", "api.anthropic.com", "claude.ai", "console.anthropic.com", "platform.claude.com", "models.dev", "registry.npmjs.org", "openrouter.ai", "api.deepseek.com", "api.stepfun.ai", "api.tavily.com", "auth.kimi.com", "api.kimi.com", "github.com", "api.github.com", "*.githubcopilot.com", "gitlab.com", "cloud.gitlab.com", "server.codeium.com", "*.example.com", "localhost"]


def make_authority():
    def openssl(*args):
        subprocess.run(["openssl", *args], cwd=WORK, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=omb test authority", "-addext", "basicConstraints=critical,CA:TRUE")
    openssl("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "host.key", "-out", "host.csr", "-subj", "/CN=hosts")
    with open(WORK + "/host.ext", "w") as f:
        f.write("subjectAltName=" + ",".join("DNS:" + h for h in HOSTS) + "\nextendedKeyUsage=serverAuth\n")
    openssl("x509", "-req", "-in", "host.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-extfile", "host.ext", "-out", "host.pem")


def part(o):
    return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")


def access_token(n, account="acc-made-up", email="a@example.com"):
    """A token as Codex has them, for an account that does not exist."""
    return ".".join([part({"alg": "none"}), part({"n": n, "https://api.openai.com/auth": {"chatgpt_account_id": account, "chatgpt_plan_type": "pro"}, "https://api.openai.com/profile": {"email": email}}), "c2ln"])


class World:
    """The servers behind the proxy. `log` has every request: host, method, path, headers, body."""

    def __init__(self):
        self.lock, self.log, self.serial = threading.Lock(), [], 0
        # More servers: a function like `answer` that may give None, and one that talks over a WebSocket.
        self.also, self.serve_socket = None, None
        # The bytes of the last request.
        self.raw = b""
        self.live = access_token(0)
        self.token_delay, self.models_hang, self.models = 0.0, False, []
        # What providers answer to a key that they are to check.
        self.key_answer = (200, {"data": []})
        # What sign-ins have asked for: the PKCE challenge, and how often a device code was not approved yet.
        self.challenge, self.pending, self.forms = None, 2, []
        # Further tokens that work, and how much of its quota each token has used, in percent.
        self.good, self.used = set(), {}

    def answer(self, via, host, method, path, headers, body):
        with self.lock:
            self.log.append({"via": via, "host": host, "method": method, "path": path, "headers": headers, "body": body, "at": time.time()})
        found = self.also and self.also(host, method, path, headers, body)
        if found:
            return found
        signed_in = self.sign_in(host, path, body)
        if signed_in:
            return signed_in[0], "application/json", json.dumps(signed_in[1])
        if host == "auth.openai.com" and path == "/oauth/token":
            time.sleep(self.token_delay)
            with self.lock:
                if "refresh_token=refresh-%d&" % self.serial not in body + "&":
                    return 400, "application/json", json.dumps({"error": {"code": "refresh_token_reused", "message": "used"}})
                self.serial += 1
                self.live = access_token(self.serial)
                return 200, "application/json", json.dumps({"access_token": self.live, "refresh_token": "refresh-%d" % self.serial, "id_token": self.live, "expires_in": 3600})
        if host in ("api.deepseek.com", "api.stepfun.ai"):
            status, answer = self.key_answer
            return status, "application/json", json.dumps(answer).replace("THE KEY", headers.get("authorization", "").removeprefix("Bearer "))
        if host == "chatgpt.com" and path.startswith("/backend-api/codex/models"):
            while self.models_hang:
                time.sleep(0.05)
            return 200, "application/json", json.dumps({"models": self.models})
        if host == "chatgpt.com" and path.startswith("/backend-api/wham/usage"):
            used = self.used.get(headers.get("authorization", "").removeprefix("Bearer "))
            if used is None:
                return 404, "application/json", "{}"
            window = {"used_percent": used, "limit_window_seconds": 18000, "reset_after_seconds": 9000, "reset_at": int(time.time()) + 9000}
            return 200, "application/json", json.dumps({"plan_type": "pro", "rate_limit": {"allowed": used < 100, "limit_reached": used >= 100, "primary_window": window, "secondary_window": {**window, "limit_window_seconds": 604800}}})
        if host == "chatgpt.com" and path.startswith("/backend-api/codex/responses") and method == "POST":
            if headers.get("authorization", "").removeprefix("Bearer ") not in self.good | {self.live}:
                return 401, "application/json", json.dumps({"error": {"message": "token expired", "code": "token_expired"}})
            item = {"type": "message", "id": "msg_1", "role": "assistant", "status": "completed", "content": [{"type": "output_text", "text": "hello from codex", "annotations": []}]}
            events = [
                {"type": "response.created", "response": {"id": "resp_1", "status": "in_progress"}},
                {"type": "response.output_item.added", "output_index": 0, "item": {**item, "status": "in_progress", "content": []}},
                {"type": "response.content_part.added", "item_id": "msg_1", "output_index": 0, "content_index": 0, "part": {"type": "output_text", "text": "", "annotations": []}},
                {"type": "response.output_text.delta", "item_id": "msg_1", "output_index": 0, "content_index": 0, "delta": "hello from codex"},
                {"type": "response.output_item.done", "output_index": 0, "item": item},
                {"type": "response.completed", "response": {"id": "resp_1", "status": "completed", "output": [item], "usage": {"input_tokens": 10, "output_tokens": 3, "total_tokens": 13}}},
            ]
            return 200, "text/event-stream", "".join("event: %s\ndata: %s\n\n" % (e["type"], json.dumps(e)) for e in events)
        return 404, "application/json", "{}"

    def sign_in(self, host, path, body):
        """The endpoints of sign-ins with a code or a browser."""
        at = host + path
        if at in ("auth.kimi.com/api/oauth/device_authorization", "github.com/login/device/code"):
            self.forms.append((at, dict(urllib.parse.parse_qsl(body))))
            return 200, {"device_code": "device-made-up", "user_code": "ABCD-1234", "verification_uri": "https://%s/device" % host, "verification_uri_complete": "https://%s/device?user_code=ABCD-1234" % host, "interval": 1, "expires_in": 600}
        if at in ("auth.kimi.com/api/oauth/token", "github.com/login/oauth/access_token"):
            if self.pending > 0:
                self.pending -= 1
                return (400 if host == "auth.kimi.com" else 200), {"error": "authorization_pending"}
            return 200, {"access_token": access_token(7), "refresh_token": "refresh-device", "expires_in": 3600, "token_type": "bearer"}
        if at not in ("openrouter.ai/api/v1/auth/keys", "auth.openai.com/oauth/token", "gitlab.com/oauth/token"):
            return None
        form = json.loads(body) if body.startswith("{") else dict(urllib.parse.parse_qsl(body))
        if "code_verifier" not in form:
            return None
        self.forms.append((at, form))
        proof = base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest()).decode().rstrip("=")
        if form.get("code") != "code-made-up" or proof != self.challenge:
            return 400, {"error": "invalid_grant"}
        if host == "openrouter.ai":
            return 200, {"key": "openrouter-made-up-key"}
        return 200, {"access_token": access_token(8), "refresh_token": "refresh-browser", "id_token": access_token(8), "expires_in": 3600}

    def count(self, host, path=""):
        with self.lock:
            return sum(1 for r in self.log if r["host"] == host and r["path"].startswith(path))


def read_head(c):
    data = b""
    while b"\r\n\r\n" not in data:
        more = c.recv(65536)
        if not more:
            return None, b""
        data += more
    head, rest = data.split(b"\r\n\r\n", 1)
    return head.decode("latin1").split("\r\n"), rest


def serve_connection(world, via, c, context):
    try:
        lines, rest = read_head(c)
        if not lines:
            return
        method, target, _ = lines[0].split(" ", 2)
        host = target.rsplit(":", 1)[0]
        if method == "CONNECT":
            c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
            c = context.wrap_socket(c, server_side=True)
            lines, rest = read_head(c)
            if not lines:
                return
        else:
            host = re.sub(r"^https?://([^/:]+).*$", r"\1", target)
            lines[0] = method + " " + re.sub(r"^https?://[^/]+", "", target) + " HTTP/1.1"
        while lines:
            method, path, _ = lines[0].split(" ", 2)
            headers = {k.lower(): v.strip() for k, v in (line.split(":", 1) for line in lines[1:])}
            length = int(headers.get("content-length", 0))
            while len(rest) < length:
                rest += c.recv(65536)
            body, rest = rest[:length], rest[length:]
            if headers.get("upgrade") == "websocket" and world.serve_socket:
                accept = base64.b64encode(hashlib.sha1((headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
                c.sendall(("HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: %s\r\n\r\n" % accept).encode())
                return world.serve_socket(c, path)
            if headers.get("content-encoding") == "gzip":
                body = gzip.decompress(body)
            world.raw = body
            status, kind, text = world.answer(via, host, method, path, headers, body.decode("utf8", "replace"))
            out = text if isinstance(text, bytes) else text.encode()
            c.sendall(("HTTP/1.1 %d X\r\ncontent-type: %s\r\ncontent-length: %d\r\n\r\n" % (status, kind, len(out))).encode() + out)
            lines, rest = read_head(c)
    except (OSError, ssl.SSLError, ValueError):
        pass
    finally:
        try:
            c.close()
        except OSError:
            pass


def start_proxy(world, via):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(WORK + "/host.pem", WORK + "/host.key")
    listener = socket.create_server(("127.0.0.1", 0), backlog=64)

    def accept():
        while True:
            c, _ = listener.accept()
            threading.Thread(target=serve_connection, args=(world, via, c, context), daemon=True).start()
    threading.Thread(target=accept, daemon=True).start()
    return listener.getsockname()[1]


class Home:
    def __init__(self, name):
        self.world, self.dir = World(), WORK + "/" + name
        self.db = self.dir + "/.omp/agent/agent.db"
        for d in ["/.omp/agent", "/w", "/tmp"]:
            os.makedirs(self.dir + d)
        # omp has a proxy for providers and one for every program. Both lead here.
        self.ports = [start_proxy(self.world, via) for via in ["PI_PROXY", "HTTPS_PROXY"]]
        # omb makes the database itself.
        self.run("-p", "--model", "groq/none", "hi")
        self.world.log.clear()

    def start(self, *args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **more):
        own, proxy = ["http://127.0.0.1:%d" % port for port in self.ports]
        env = {"PATH": "/usr/bin:/bin", "HOME": self.dir, "TMPDIR": self.dir + "/tmp", "TERM": "dumb", "PI_PROXY": own, "HTTPS_PROXY": proxy, "HTTP_PROXY": proxy, "ALL_PROXY": proxy,
               "NODE_EXTRA_CA_CERTS": WORK + "/ca.pem", "AWS_EC2_METADATA_DISABLED": "true", "NODE_ENV": "test", "PI_AI_CODEX_CLIENT_VERSION": "0.172.0", **more}
        return subprocess.Popen([OMB, *args], cwd=self.dir + "/w", env=env, stdin=stdin, stdout=stdout, stderr=stderr, text=True)

    def run(self, *args, input=None, **more):
        p = self.start(*args, stdin=subprocess.DEVNULL if input is None else subprocess.PIPE, **more)
        out, err = p.communicate(input, timeout=180)
        return p.returncode, out.strip(), err.strip()

    def sql(self, text, *values):
        db = sqlite3.connect(self.db, timeout=30)
        try:
            with db:
                return db.execute(text, values).fetchall()
        finally:
            db.close()

    def add_login(self, provider, data, identity):
        self.sql("INSERT INTO auth_credentials (provider, credential_type, data, identity_key) VALUES (?, 'oauth', ?, ?)", provider, json.dumps(data), identity)

    def add_codex(self, expires):
        self.add_login("openai-codex", {"access": access_token(0), "refresh": "refresh-0", "expires": expires, "accountId": "acc-made-up", "email": "a@example.com"}, "account:acc-made-up")

    def add_accounts(self, **used):
        """A login of Codex for each name, with so much of its quota used."""
        for name, percent in used.items():
            token = access_token(0, "acc-" + name, name + "@example.com")
            self.world.good.add(token)
            self.world.used[token] = percent
            self.add_login("openai-codex", {"access": token, "refresh": "refresh-" + name, "expires": int(time.time() * 1000) + 3600_000, "accountId": "acc-" + name, "email": name + "@example.com"}, "account:acc-" + name)

    def settings(self, text):
        with open(self.dir + "/.omp/agent/config.yml", "w") as f:
            f.write(text)

    def asked(self):
        """Who was asked for an answer."""
        tokens = [r["headers"].get("authorization") for r in self.world.log if r["path"].startswith("/backend-api/codex/responses")]
        return sorted({json.loads(base64.urlsafe_b64decode(t.split(".")[1] + "=="))["https://api.openai.com/profile"]["email"].split("@")[0] for t in tokens})

    def codex_row(self):
        return json.loads(self.sql("SELECT data FROM auth_credentials WHERE provider = 'openai-codex' AND disabled_cause IS NULL")[0][0])


FAILED = []


def check(what, ok, seen=""):
    print(("ok      " if ok else "FAILED  ") + what + ("" if ok else ": " + str(seen)[:1500]))
    if not ok:
        FAILED.append(what)


CODEX = "openai-codex/gpt-5.6-luna"
CLAUDE = {"access": "sk-ant-oat01-claude-made-up-access", "refresh": "claude-made-up-refresh", "expires": 9000000000000, "accountId": "acc-claude"}
SAY = ["-p", "--no-session", "--no-tools"]


def one_login():
    h = Home("login")
    h.add_codex(int(time.time() * 1000) + 3600_000)
    got = h.run(*SAY, "--model", CODEX, "hi")
    check("a stored login answers", got[0] == 0 and got[1].endswith("hello from codex"), got)
    check("a token that is good is not renewed", h.world.count("auth.openai.com") == 0, h.world.log)


def race():
    h = Home("race")
    h.add_codex(1000)
    h.world.token_delay = 1.5
    both = [h.start(*SAY, "--model", CODEX, "hi") for _ in range(2)]
    ends = [(p.communicate(timeout=180), p.returncode) for p in both]
    check("two processes with an old token both answer", all(code == 0 and out.strip().endswith("hello from codex") for (out, _), code in ends), ends)
    check("one of them renews it", h.world.count("auth.openai.com") == 1, h.world.count("auth.openai.com"))
    check("through PI_PROXY, as the requests to the model", {r["via"] for r in h.world.log if r["host"] in ("auth.openai.com", "chatgpt.com")} == {"PI_PROXY"}, [(r["via"], r["host"], r["path"]) for r in h.world.log])
    row = h.codex_row()
    check("the new token is stored", row["refresh"] == "refresh-1" and row["access"] == access_token(1), row["refresh"])
    used = {r["headers"].get("authorization") for r in h.world.log if r["path"].startswith("/backend-api/codex/responses")}
    check("nobody asks with the old token", used == {"Bearer " + access_token(1)}, len(used))


def stopped():
    h = Home("stopped")
    h.add_codex(1000)
    h.world.token_delay = 2.0
    p = h.start(*SAY, "--model", CODEX, "hi")
    until = time.time() + 120
    while h.world.count("auth.openai.com") == 0 and time.time() < until and p.poll() is None:
        time.sleep(0.01)
    p.send_signal(signal.SIGTERM)
    p.communicate(timeout=180)
    check("a process that is ended while it renews still stores the token", h.codex_row()["refresh"] == "refresh-1", h.codex_row()["refresh"])


def claude():
    h = Home("claude")
    h.add_login("anthropic", CLAUDE, "account:acc-claude")
    got = h.run(*SAY, "--model", "anthropic/claude-sonnet-4-5", "hi")
    sent = [r for r in h.world.log if r["host"] == "api.anthropic.com"]
    check("the login of a Claude subscription goes in Claude Code's shape", len(sent) == 1
          and sent[0]["headers"].get("authorization") == f"Bearer {CLAUDE['access']}"
          and sent[0]["headers"].get("user-agent", "").startswith("claude-cli/") and sent[0]["headers"].get("x-app") == "cli"
          and "x-api-key" not in sent[0]["headers"] and "oauth-2025-04-20" in sent[0]["headers"].get("anthropic-beta", ""), sent)
    check("with the billing header and the identity text", len(sent) == 1 and "x-anthropic-billing-header:" in sent[0]["body"]
          and "You are Claude Code, Anthropic's official CLI for Claude." in sent[0]["body"], sent[0]["body"][:300] if sent else "")
    # As in omp, a stored login of a subscription goes before the variable, which counts in a home without one.
    bare = Home("claude-variable")
    got = bare.run(*SAY, "--model", "anthropic/claude-sonnet-4-5", "hi", ANTHROPIC_OAUTH_TOKEN="sk-ant-oat01-from-a-variable")
    asked = [r for r in bare.world.log if r["host"] == "api.anthropic.com"]
    check("and from a variable", len(asked) == 1 and asked[0]["headers"].get("authorization") == "Bearer " + "sk-ant-oat01-from-a-variable", (got, len(asked)))
    h.run(*SAY, "--model", "anthropic/claude-sonnet-4-5", "hi", ANTHROPIC_OAUTH_TOKEN="sk-ant-oat01-from-a-variable")
    sent = [r for r in h.world.log if r["host"] == "api.anthropic.com"]
    check("which a stored login goes before", len(sent) == 2 and sent[1]["headers"].get("authorization") == f"Bearer {CLAUDE['access']}", len(sent))
    h.add_codex(int(time.time() * 1000) + 3600_000)
    h.run(*SAY, "--model", CODEX, "hi")
    other = [r for r in h.world.log if r["host"] != "api.anthropic.com"]
    check("Codex never receives the Claude login", any(r["host"] == "chatgpt.com" for r in other)
          and "claude-made-up" not in json.dumps(other) and "sk-ant-oat" not in json.dumps(other))
    check("the login stays as it is", json.loads(h.sql("SELECT data FROM auth_credentials WHERE provider = 'anthropic' AND disabled_cause IS NULL")[0][0]) == CLAUDE)


def listed(*slugs):
    """What the provider's list of models says."""
    return [{"slug": slug, "display_name": slug, "context_window": 272000, "supported_reasoning_levels": [{"effort": "low"}, {"effort": "high"}], "default_reasoning_level": "low", "visibility": "list", "supported_in_api": True, "priority": 1, "input_modalities": ["text"]} for slug in slugs]


def lists():
    h = Home("lists")
    h.add_codex(int(time.time() * 1000) + 3600_000)
    h.world.models = listed("gpt-5.6-luna", "gpt-made-up-9")
    h.run(*SAY, "--model", CODEX, "hi")
    asked = h.world.count("chatgpt.com", "/backend-api/codex/models")
    check("the provider is asked for its models beside the session", asked >= 1, [(r["host"], r["path"]) for r in h.world.log])
    got = h.run(*SAY, "--model", "openai-codex/gpt-made-up-9", "hi")
    check("a model that only the provider's list has can be used", got[0] == 0 and got[1].endswith("hello from codex"), got)
    # The first run may have ended before its list came. Now there is one, or the model would not be known.
    asked = h.world.count("chatgpt.com", "/backend-api/codex/models")
    h.run(*SAY, "--model", CODEX, "hi")
    check("a list of today is not asked for again", h.world.count("chatgpt.com", "/backend-api/codex/models") <= asked, h.world.count("chatgpt.com", "/backend-api/codex/models"))


def slow_list():
    h = Home("slow")
    h.add_codex(int(time.time() * 1000) + 3600_000)
    h.world.models_hang = True
    since = time.time()
    got = h.run(*SAY, "--model", CODEX, "hi")
    took = time.time() - since
    h.world.models_hang = False
    check("the end does not wait for a list", got[0] == 0 and took < 25, (got, took))


def damaged():
    h = Home("damaged")
    h.add_codex(int(time.time() * 1000) + 3600_000)
    h.sql("PRAGMA wal_checkpoint(TRUNCATE)")
    for end in ["-wal", "-shm"]:
        if os.path.exists(h.db + end):
            os.remove(h.db + end)
    with open(h.db, "r+b") as f:
        # The number of pages in the header is wrong: the kind of damage that omp can repair.
        f.seek(28)
        f.write((1_000_000).to_bytes(4, "big"))
    got = h.run(*SAY, "--model", CODEX, "hi")
    check("logins of a damaged database are copied into the new one", got[0] == 0 and got[1].endswith("hello from codex") and any(".corrupt-" in n for n in os.listdir(h.dir + "/.omp/agent")), got)


def policy(name, **rules):
    return "    - provider: openai-codex\n      account:\n        email: %s@example.com\n" % name + "".join("      %s: %s\n" % r for r in rules.items())


def reserve():
    """Which account gets the requests."""
    def ask(name, text, **used):
        h = Home(name)
        h.add_accounts(**used)
        h.settings(text)
        # As in omp, a request does not wait for the reports about quota: they count from the next one on.
        for _ in range(10):
            h.world.log.clear()
            got = h.run(*SAY, "--model", CODEX, "hi")
            if h.world.count("chatgpt.com", "/backend-api/wham/usage") == 0:
                break
        return h, got, h.asked()
    h, got, asked = ask("reserve-default", "{}\n", low=97, high=40)
    check("an account in its reserve gets no request while another is not", got[0] == 0 and asked == ["high"], (got, asked))
    h, got, asked = ask("reserve-pct", "retry:\n  usageReservePct: 70\n", first=40, second=20)
    check("the reserve is that of retry.usageReservePct", got[0] == 0 and asked == ["second"], (got, asked))
    h, got, asked = ask("policy-priority", "auth:\n  accountPolicies:\n" + policy("second", priority=10), first=10, second=50)
    check("auth.accountPolicies: the account with priority goes first", got[0] == 0 and asked == ["second"], (got, asked))
    h, got, asked = ask("policy-last", "auth:\n  accountPolicies:\n" + policy("first", priority=-10), first=10, second=50)
    check("and one with less priority gets nothing", got[0] == 0 and asked == ["second"], (got, asked))
    h, got, asked = ask("policy-reserve", "auth:\n  accountPolicies:\n" + policy("first", priority=10, reservePct=80), first=30, second=50)
    check("the reserve of an account counts before its priority", got[0] == 0 and asked == ["second"], (got, asked))
    h, got, asked = ask("policy-wrong", "auth:\n  accountPolicies:\n" + policy("first", never="true"), first=30)
    check("a policy that omb does not know stops it", got[0] == 1 and "unknown fields: never" in got[2] and asked == [], (got, asked))

    closed = "retry:\n  usageAwareFallback: true\n  usageReservePolicy: fail-closed\n"
    h, got, asked = ask("closed", closed, only=97)
    check("retry.usageReservePolicy fail-closed keeps the reserve", got[0] != 0 and "Usage preflight blocked: reserve reached" in got[2] and asked == [], (got, asked))
    h, got, asked = ask("closed-spent", closed, only=100)
    check("and stops when nothing is left", got[0] != 0 and "Usage preflight blocked: usage depleted" in got[2] and asked == [], (got, asked))
    h, got, asked = ask("closed-good", closed, low=97, high=40)
    check("but not while an account is good", got[0] == 0 and asked == ["high"], (got, asked))
    h, got, asked = ask("no-chain", "retry:\n  usageAwareFallback: true\n", only=97)
    check("without a next model the reserve is used, as in omp", got[0] == 0 and asked == ["only"], (got, asked))


def broker():
    for name, text, env in [("broker", "auth:\n  broker:\n    url: https://broker.example.com\n    token: broker-made-up\n", {}), ("broker-env", "{}\n", {"OMP_AUTH_BROKER_URL": "https://broker.example.com"})]:
        h = Home(name)
        h.add_accounts(own=10)
        h.settings(text)
        got = h.run(*SAY, "--model", CODEX, "hi", **env)
        check(name + ": omb stops, and does not use the logins of this machine", got[0] == 1 and "auth broker" in got[2] and not h.world.log and "broker-made-up" not in got[1] + got[2], (got, h.world.log))


KEYRING = r"""
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
void g_error_free(void *e) { (void)e; }
void secret_password_free(char *p) { free(p); }
int secret_password_store_sync(const void *s, const char *c, const char *l, const char *secret, void *x, void **e, ...) {
    (void)s; (void)c; (void)l; (void)x; (void)e;
    FILE *f = fopen(getenv("TEST_KEYRING"), "w");
    if (!f) return 0;
    fputs(secret, f);
    return fclose(f) == 0;
}
char *secret_password_lookup_sync(const void *s, void *x, void **e, ...) {
    (void)s; (void)x; (void)e;
    FILE *f = fopen(getenv("TEST_KEYRING"), "r");
    if (!f) return NULL;
    char text[4096];
    size_t n = fread(text, 1, sizeof text - 1, f);
    fclose(f);
    text[n] = 0;
    return strdup(text);
}
"""


def sealed():
    """`auth.encrypt`, with a keyring that is a file. The user's own is never asked: its libraries are found here first."""
    lib = WORK + "/keyring"
    os.makedirs(lib)
    with open(lib + "/keyring.c", "w") as f:
        f.write(KEYRING)
    for name in ["libglib-2.0.so.0", "libgobject-2.0.so.0", "libsecret-1.so.0"]:
        subprocess.run(["cc", "-shared", "-fPIC", "-o", lib + "/" + name, lib + "/keyring.c"], check=True)
    h = Home("sealed")
    h.add_codex(1000)
    h.settings("auth:\n  encrypt: true\n")
    got = h.run(*SAY, "--model", CODEX, "hi")
    check("auth.encrypt without a keyring: omb stops before it asks for a token", got[0] == 1 and "auth.encrypt" in got[2] and h.world.count("auth.openai.com") == 0, (got, h.world.log))
    with open(h.dir + "/note.txt", "w") as f:
        f.write("a local line\n")
    before = h.sql("SELECT id, data, salt FROM auth_credentials")
    got = h.run("read", h.dir + "/note.txt")
    check("omb read of a local file needs no login, and touches none", got[0] == 0 and "a local line" in got[1] and h.sql("SELECT id, data, salt FROM auth_credentials") == before and h.world.count("auth.openai.com") == 0, got)
    got = h.run("read", "https://example.invalid/")
    check("an address may need one, so there omb stops", got[0] == 1 and "auth.encrypt" in got[2], got)
    env = {"NODE_ENV": "production", "LD_LIBRARY_PATH": lib, "TEST_KEYRING": h.dir + "/keyring-entry"}
    got = h.run(*SAY, "--model", CODEX, "hi", **env)
    row = h.sql("SELECT data, salt FROM auth_credentials WHERE provider = 'openai-codex' AND disabled_cause IS NULL")[0]
    check("with one a renewed login is sealed", got[0] == 0 and h.world.count("auth.openai.com") == 1 and row[1] and "refresh" not in row[0], (got, row[1]))
    found = [name for name in ["agent.db", "agent.db-wal"] if os.path.exists(h.dir + "/.omp/agent/" + name) and b"refresh-1" in open(h.dir + "/.omp/agent/" + name, "rb").read()]
    check("and the new token is nowhere in the files as plain text", not found, found)
    got = h.run(*SAY, "--model", CODEX, "hi", **env)
    check("the next process can use it", got[0] == 0 and h.world.count("auth.openai.com") == 1, got)
    got = h.run(*SAY, "--model", CODEX, "hi", OMP_AUTH_ENCRYPT="1")
    check("without the keyring omb stops again", got[0] == 1 and "auth.encrypt" in got[2], got)


KEY = "made-up-key-for-a-test"


class Terminal:
    """omb on a terminal, with a stand-in for the browser."""

    def __init__(self, home, *args, **env):
        self.home = home
        programs = home.dir + "/programs"
        os.makedirs(programs, exist_ok=True)
        with open(programs + "/xdg-open", "w") as f:
            f.write('#!/bin/sh\necho "$1" >> "%s/opened"\n' % home.dir)
        os.chmod(programs + "/xdg-open", 0o755)
        self.master, slave = pty.openpty()
        self.seen = ""
        # The end of the terminal stays open here, to look at its modes afterwards.
        self.slave = slave
        self.before = termios.tcgetattr(slave)
        self.p = home.start(*args, stdin=slave, stdout=slave, stderr=slave, PATH=programs + ":/usr/bin:/bin", **env)

    def read(self, seconds):
        if select.select([self.master], [], [], seconds)[0]:
            self.seen += os.read(self.master, 65536).decode("utf8", "replace")

    def until(self, text):
        end = time.time() + 120
        while text not in self.seen:
            if time.time() > end or self.p.poll() is not None and not select.select([self.master], [], [], 0)[0]:
                raise AssertionError("no %r in %r" % (text, self.seen))
            self.read(0.1)

    def opened(self):
        """The address that the browser was given."""
        until = time.time() + 60
        while time.time() < until:
            if os.path.exists(self.home.dir + "/opened"):
                with open(self.home.dir + "/opened") as f:
                    lines = f.read().splitlines()
                if lines:
                    return lines[-1]
            self.read(0.05)
        raise AssertionError("no page was opened: " + self.seen)

    def type(self, text):
        os.write(self.master, text.encode())

    def end(self):
        until = time.time() + 120
        while self.p.poll() is None and time.time() < until:
            self.read(0.1)
        while select.select([self.master], [], [], 0)[0]:
            self.read(0)
        after = termios.tcgetattr(self.slave)
        os.close(self.master)
        os.close(self.slave)
        return self.p.returncode, after == self.before


def files_with(home, text):
    out = []
    for at, _, names in os.walk(home.dir):
        for name in names:
            with open(at + "/" + name, "rb") as f:
                if text.encode() in f.read():
                    out.append(name)
    return out


def paste():
    """`omb login` with a key that the user pastes."""
    def keys(h, provider):
        return [json.loads(r[0]) for r in h.sql("SELECT data FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL", provider)]

    h = Home("paste")
    t = Terminal(h, "login", "deepseek")
    t.until("[Y/n]")
    check("nothing is stored or asked before the user has agreed", keys(h, "deepseek") == [] and not h.world.log and not os.path.exists(h.dir + "/opened"), h.world.log)
    t.type("\r")
    t.until("[not shown]: ")
    t.type(KEY + "\r")
    code, restored = t.end()
    check("a pasted key is stored after the provider has accepted it", code == 0 and [k["key"] for k in keys(h, "deepseek")] == [KEY] and "has accepted it" in t.seen, (code, t.seen))
    check("the terminal never shows it, and has its modes back", KEY not in t.seen and restored, (t.seen, restored))
    check("it is in agent.db only, which nobody else can read", set(files_with(h, KEY)) <= {"agent.db", "agent.db-wal"} and os.stat(h.db).st_mode & 0o077 == 0, files_with(h, KEY))
    check("it goes to that provider only, through PI_PROXY", {(r["host"], r["via"]) for r in h.world.log if KEY in json.dumps(r) and "/models" in r["path"]} >= {("api.deepseek.com", "PI_PROXY")} and {r["host"] for r in h.world.log if KEY in json.dumps(r)} == {"api.deepseek.com"}, [(r["host"], r["via"], r["path"]) for r in h.world.log])
    until = time.time() + 60
    while not os.path.exists(h.dir + "/opened") and time.time() < until:
        time.sleep(0.05)
    with open(h.dir + "/opened") as f:
        check("the page for keys is opened", f.read() == "https://platform.deepseek.com/api_keys\n")

    h = Home("refused-key")
    h.world.key_answer = (401, {"error": {"message": "Incorrect API key provided: THE KEY"}})
    got = h.run("login", "deepseek", input="y\n" + KEY + "\n")
    check("a key that the provider refuses is not stored", got[0] == 1 and keys(h, "deepseek") == [] and "Login failed: " in got[2] and "stored." not in got[1], got)
    check("and the message does not repeat it", KEY not in got[1] + got[2] and files_with(h, KEY) == [], (got, files_with(h, KEY)))

    h = Home("unchecked-key")
    h.world.key_answer = (500, {"error": "down"})
    got = h.run("login", "stepfun", input="y\n" + KEY)
    check("a key that could not be checked is stored, and omb says so", got[0] == 0 and len(keys(h, "stepfun")) == 1 and "could not be checked" in got[1] and "accepted" not in got[1], got)
    got = h.run("login", "tavily", input="y\n" + KEY + "\n")
    check("and one that nothing checks", got[0] == 0 and len(keys(h, "tavily")) == 1 and "omb has not checked" in got[1], got)
    check("without a terminal no page is opened", not os.path.exists(h.dir + "/opened"))

    h = Home("no-login")
    for name, text in [("no", "n\n"), ("the key as the answer", KEY + "\n"), ("the end of stdin", "")]:
        got = h.run("login", "deepseek", input=text)
        check("not agreed (%s): nothing is stored" % name, got[0] == 1 and keys(h, "deepseek") == [] and KEY not in got[1] + got[2] and not h.world.log, got)
    got = h.run("login", "deepseek", KEY, input="")
    check("a key as an argument is refused and not repeated", got[0] == 2 and KEY not in got[1] + got[2] and "do not put a key" in got[2], got)
    got = h.run("login", KEY, input="")
    check("also in the place of the provider", got[0] == 1 and KEY not in got[1] + got[2] and "Unknown provider" in got[2], got)
    got = h.run("login", "anthropic", input="y\n")
    check("a Claude subscription signs in at Anthropic's own address", got[0] == 1 and "claude.ai/oauth/authorize" in got[1] + got[2] and not h.world.log, got)

    listed = h.run("login", input="")[1]
    number = re.search(r"(\d+)\. [^\n]*\(deepseek\)", listed).group(1)
    got = h.run("login", input=number + "\ny\n" + KEY + "\n")
    check("a provider is chosen from the list", got[0] == 0 and len(keys(h, "deepseek")) == 1 and "(openrouter)" in listed and "(anthropic)" in listed, got)
    for name, key in [("Escape", "\x1b"), ("Ctrl-C", "\x03")]:
        before = keys(h, "deepseek")
        t = Terminal(h, "login", "deepseek")
        t.until("[Y/n]")
        t.type("y\r")
        t.until("[not shown]: ")
        t.type("other-key" + key)
        code, restored = t.end()
        check(name + " cancels and gives the terminal back", code == 1 and restored and "Login cancelled" in t.seen and "other-key" not in t.seen and keys(h, "deepseek") == before, (code, restored, t.seen))
    t = Terminal(h, "login", "deepseek")
    t.until("[Y/n]")
    t.p.send_signal(signal.SIGTERM)
    code, restored = t.end()
    check("a signal gives the terminal back too", code not in (0, None) and restored, (code, restored))


def stored(h, provider):
    return [json.loads(r[0]) for r in h.sql("SELECT data FROM auth_credentials WHERE provider = ? AND disabled_cause IS NULL", provider)]


def device():
    """Sign-ins with a code that the user types in at the provider."""
    for provider, program, page, questions in [("kimi-code", "Kimi CLI", "https://auth.kimi.com/device?user_code=ABCD-1234", 0), ("github-copilot", "OpenCode", "https://github.com/device", 1)]:
        h = Home(provider)
        t = Terminal(h, "login", provider)
        t.until("[Y/n]")
        check(provider + ": the user learns the program's name before anything is asked or opened", "sign-in as: " + program in t.seen and not h.world.log and not os.path.exists(h.dir + "/opened"), (t.seen, h.world.log))
        t.type("y\r")
        if questions:
            t.until("company.ghe.com")
            t.type("\r")
        t.until("ABCD-1234")
        address = t.opened()
        code, restored = t.end()
        rows = stored(h, provider)
        check(provider + ": the login is stored once the code is approved", code == 0 and restored and address == page and len(rows) == 1 and rows[0]["access"] == access_token(7), (code, address, len(rows), t.seen))
        check(provider + ": no token is shown", access_token(7) not in t.seen and "refresh-device" not in t.seen and "device-made-up" not in t.seen, t.seen)
        check(provider + ": all of it went to PI_PROXY", {r["via"] for r in h.world.log if "oauth" in r["path"] or "device" in r["path"]} == {"PI_PROXY"}, [(r["via"], r["host"], r["path"]) for r in h.world.log])
    h = Home("no-device")
    t = Terminal(h, "login", "kimi-code")
    t.until("[Y/n]")
    t.type("n\r")
    code, _ = t.end()
    check("not agreed: nothing is asked", code == 1 and not h.world.log and stored(h, "kimi-code") == [], h.world.log)


def browser():
    """Sign-ins that come back from the browser. Here this script is the browser."""
    def come_back(h, address, name="redirect_uri", code="code-made-up"):
        asked = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(address).query))
        h.world.challenge = asked["code_challenge"]
        back = {"code": code, **({"state": asked["state"]} if "state" in asked else {})}
        return asked, asked[name] + ("&" if "?" in asked[name] else "?") + urllib.parse.urlencode(back)

    def visit(address):
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(address, timeout=60) as r:
            return r.status

    for provider, program, name in [("openai-codex", "Codex", "redirect_uri"), ("openrouter", "a program at localhost", "callback_url")]:
        h = Home("browser-" + provider)
        t = Terminal(h, "login", provider)
        t.until("[Y/n]")
        check(provider + ": the user learns the program's name first", "sign-in as: " + program in t.seen and not os.path.exists(h.dir + "/opened"), t.seen)
        t.type("y\r")
        address = t.opened()
        asked, back = come_back(h, address, name)
        check(provider + ": the way back is this machine", urllib.parse.urlsplit(back).hostname in ("localhost", "127.0.0.1"), back)
        visit(back)
        code, restored = t.end()
        rows = stored(h, provider)
        want = "openrouter-made-up-key" if provider == "openrouter" else access_token(8)
        check(provider + ": the login is stored", code == 0 and restored and len(rows) == 1 and want in rows[0].values(), (code, t.seen, [sorted(r) for r in rows]))
        check(provider + ": no token is shown", want not in t.seen and "refresh-browser" not in t.seen, t.seen)
        if provider == "openai-codex":
            check("omb says omp where omp does", asked.get("originator") == "omp", asked)
            got = h.run(*SAY, "--model", CODEX, "hi")
            h.world.good.add(access_token(8))
            got = h.run(*SAY, "--model", CODEX, "hi")
            check("a request can use the new login", got[0] == 0 and got[1].endswith("hello from codex"), got)

    h = Home("forged")
    t = Terminal(h, "login", "openai-codex")
    t.until("[Y/n]")
    t.type("y\r")
    asked, back = come_back(h, t.opened())
    try:
        visit(back.replace(asked["state"], "0" * len(asked["state"])))
    except OSError:
        pass
    time.sleep(0.5)
    check("a callback with another state gives no login", h.world.forms == [] and stored(h, "openai-codex") == [], h.world.forms)
    t.p.send_signal(signal.SIGINT)
    code, restored = t.end()
    check("a signal ends the wait and gives the terminal back", code not in (0, None) and restored, (code, restored))

    # Over SSH the browser cannot reach this machine, and none is opened here.
    h = Home("ssh")
    t = Terminal(h, "login", "openai-codex", SSH_CONNECTION="192.0.2.1 1 192.0.2.2 22")
    t.until("[Y/n]")
    t.type("y\r")
    t.until("Paste the address")
    address = re.search(r"https://auth\.openai\.com/\S+", t.seen).group(0)
    _, back = come_back(h, address)
    t.type(back + "\r")
    code, restored = t.end()
    check("over SSH the address is pasted", code == 0 and restored and len(stored(h, "openai-codex")) == 1 and not os.path.exists(h.dir + "/opened"), (code, t.seen))
    check("and is not shown", "code-made-up" not in t.seen, t.seen)

    h = Home("gitlab")
    t = Terminal(h, "login", "gitlab-duo-agent")
    t.until("[Y/n]")
    check("gitlab-duo-agent: the user learns of the extension's name first", "sign-in as: GitLab's extension for VS Code" in t.seen, t.seen)
    t.type("y\r")
    address = t.opened()
    asked, back = come_back(h, address)
    t.until("[not shown]")
    t.type(back + "\r")
    code, restored = t.end()
    check("gitlab-duo-agent: the pasted link signs in", code == 0 and restored and back.startswith("vscode://") and len(stored(h, "gitlab-duo-agent")) == 1, (code, back[:60], t.seen))


def run_scenarios(scenarios):
    make_authority()
    for scenario in scenarios:
        if len(sys.argv) < 4 or scenario.__name__ in sys.argv[3:]:
            scenario()
    print("%d failed" % len(FAILED))
    sys.exit(1 if FAILED else 0)


if __name__ == "__main__":
    run_scenarios([one_login, race, stopped, claude, lists, slow_list, damaged, reserve, broker, sealed, paste, device, browser])
