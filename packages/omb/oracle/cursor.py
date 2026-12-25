"""Lets a made-up server of Cursor run tools through omb, and checks what they did and what it was told.

    python3 cursor.py <empty scratch directory> <omb program>

The server speaks HTTP/2 without TLS on 127.0.0.1. Homes, environment and network are those of `replay.py`.
"""
import json, os, socket, struct, subprocess, sys, threading
import replay

SECRET = "not-a-real-secret-0001"
# A model of the catalog, sent to another address: `models.yml` takes no models of its own for Cursor's protocol.
MODELS = """providers:
  cursor:
    baseUrl: http://127.0.0.1:%d
    apiKey: MY_KEY
"""


# --- Messages ---

def varint(n):
    out = b""
    while n > 127:
        out += bytes([n & 127 | 128])
        n >>= 7
    return out + bytes([n])


def field(number, value):
    """A number, or something with a length."""
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    value = value.encode() if isinstance(value, str) else value
    return varint(number << 3 | 2) + varint(len(value)) + value


def update(number, body):
    return field(1, field(number, body))


def request(place, kind, body):
    """An `ExecServerMessage`."""
    return field(2, field(1, place) + field(15, f"exec-{place}") + field(kind, body))


def read_varint(data, at):
    n = shift = 0
    while True:
        b = data[at]
        at += 1
        n |= (b & 127) << shift
        shift += 7
        if b < 128:
            return n, at


def first_field(data):
    """The number of the member that a message starts with."""
    return read_varint(data, 0)[0] >> 3 if data else 0


PI_READ, PI_BASH, PI_EDIT = 45, 46, 47
STEPS = [
    request(1, PI_BASH, field(1, "echo from-bash; cat token.txt")),
    request(2, PI_EDIT, field(1, "a.txt") + field(2, field(1, "one") + field(2, "ONE")) + field(2, field(1, "three") + field(2, "THREE"))),
    request(3, PI_READ, field(1, "a.txt")),
]


# --- The server ---

class Server:
    """Sends the next step when the last one was answered, and ends the turn after them."""

    def __init__(self):
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.port = self.listener.getsockname()[1]
        self.answers = []
        self.runs = 0
        threading.Thread(target=self.accept, daemon=True).start()

    def accept(self):
        while True:
            try:
                s, _ = self.listener.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(s,), daemon=True).start()

    def frame(self, s, kind, flags, stream, payload=b""):
        s.sendall(struct.pack(">I", len(payload))[1:] + bytes([kind, flags]) + struct.pack(">I", stream) + payload)

    def say(self, s, stream, message, flags=0):
        self.frame(s, 0, 0, stream, bytes([flags]) + struct.pack(">I", len(message)) + message)

    def serve(self, s):
        data, at, connect, step = b"", 24, b"", 0
        try:
            while True:
                more = s.recv(65536)
                if not more:
                    return
                data += more
                while len(data) >= at + 9:
                    size = int.from_bytes(data[at:at + 3], "big")
                    if len(data) < at + 9 + size:
                        break
                    kind, flags, stream = data[at + 3], data[at + 4], int.from_bytes(data[at + 5:at + 9], "big")
                    payload = data[at + 9:at + 9 + size]
                    at += 9 + size
                    if kind == 4 and not flags & 1:
                        self.frame(s, 4, 0, 0)
                        self.frame(s, 4, 1, 0)
                    if kind != 0:
                        continue
                    connect += payload
                    while len(connect) >= 5 and len(connect) >= 5 + int.from_bytes(connect[1:5], "big"):
                        end = 5 + int.from_bytes(connect[1:5], "big")
                        message, connect = connect[5:end], connect[end:]
                        what = first_field(message)
                        if what == 1:
                            self.runs += 1
                            self.frame(s, 1, 4, stream, b"\x88")
                        elif what == 2:
                            self.answers.append(message)
                        else:
                            continue
                        if step < len(STEPS):
                            self.say(s, stream, STEPS[step])
                            step += 1
                        elif step == len(STEPS):
                            step += 1
                            self.say(s, stream, update(1, field(1, "All done.")))
                            self.say(s, stream, update(14, field(1, 100) + field(2, 20)))
                            self.say(s, stream, b"{}", 2)
                            self.frame(s, 0, 1, stream)
        except OSError:
            pass


# --- The runs ---

def trial(omb, name, args):
    server = Server()
    # Without this setting neither omp nor omb looks for secrets in the environment.
    files = {"h/.omp/agent/config.yml": "secrets:\n  enabled: \"on\"\n", "w/a.txt": "one\ntwo\nthree\n", "w/token.txt": SECRET + "\n", "h/.omp/agent/models.yml": MODELS % server.port}
    d = f"{replay.WORK}/cursor/{name}"
    replay.check_enclosed()
    replay.fresh(d, files)
    home = d + "/h"
    env = {
        "PATH": os.environ["PATH"], "HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x", "TMPDIR": d + "/tmp",
        "MY_KEY": "test-key", "TEST_TOKEN": SECRET, "HTTPS_PROXY": "http://127.0.0.1:9", "NO_PROXY": "127.0.0.1", "AWS_EC2_METADATA_DISABLED": "true", "TERM": "dumb",
    }
    p = subprocess.run([omb, "-p", "--model", "cursor/default", *args, "Go"], cwd=d + "/w", env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120)
    server.listener.close()
    lines = []
    for root, _, names in os.walk(home):
        for n in sorted(names):
            if n.endswith(".jsonl") and "sessions" in root:
                with open(os.path.join(root, n)) as f:
                    lines += [json.loads(x) for x in f]
    with open(d + "/w/a.txt") as f:
        return p, server, lines, f.read()


FAILED = []


def check(what, ok, seen=""):
    print("ok  " if ok else "FAIL", what, "" if ok else repr(seen)[:900])
    if not ok:
        FAILED.append(what)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)

    p, server, lines, text = trial(omb, "runs", [])
    answers = b"".join(server.answers)
    check("the turn ends well", p.returncode == 0 and p.stdout == "All done.\n", (p.returncode, p.stdout, p.stderr))
    check("each call was answered", len(server.answers) >= len(STEPS), len(server.answers))
    check("a call with two replacements changed both", text == "ONE\ntwo\nTHREE\n", text)
    check("the server got the output of the command", b"from-bash" in answers, answers)
    check("the server never got the secret", SECRET.encode() not in answers, answers)
    whole = json.dumps(lines)
    check("the session file never got the secret", bool(lines) and SECRET not in whole, whole)
    begun = [x["data"]["toolCallId"] for x in lines if x.get("customType") == "tool_execution_start"]
    done = [x["message"]["toolCallId"] for x in lines if x.get("type") == "message" and x["message"]["role"] == "toolResult"]
    check("the file has the start and the result of each call", len(begun) == len(STEPS) and sorted(begun) == sorted(done), (begun, done, [x.get("customType") or x["type"] for x in lines]))

    p, server, lines, text = trial(omb, "asks", ["--approval-mode", "always-ask"])
    answers = b"".join(server.answers)
    check("without anyone to ask nothing runs", text == "one\ntwo\nthree\n" and b"from-bash" not in answers, (text, answers))
    p, server, lines, text = trial(omb, "tools", ["--tools", "read"])
    answers = b"".join(server.answers)
    check("a tool that is turned off does not run", text == "one\ntwo\nthree\n" and b"from-bash" not in answers and b"two" in answers, (text, answers))
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
