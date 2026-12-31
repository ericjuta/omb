"""The built program run as `omb read`, `omb find`, `omb search` and `omb render-system`: one tool for the user, without a login unless a case
needs one. A judge is played on 127.0.0.1. After each run it looks that no session, title or program is left.

    python3 one_tool.py <empty scratch directory> <omb program>

It takes about a minute. The cases of `read` are those of omp's tests `read-cli-*.test.ts`.
"""
import http.server, json, os, subprocess, sys, threading

import replay
from pictures import png

SERVER = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")
KEY, SECRET = "made-up-judge-key", "nobody-may-see-this-value"
RETRY = "export function retryBudget(attempts: number) {\n  return attempts * 2;\n}\n"
SKILL = "---\nname: {0}\ndescription: A fixture.\n---\n# {0}\n"
failed = []


def check(what, good, seen=""):
    print(("ok   " if good else "FAIL ") + what)
    if not good:
        failed.append(what)
        print("     " + str(seen)[:1500].replace("\n", "\n     "))


class Judge(http.server.BaseHTTPRequestHandler):
    """Says yes to whatever names the retry budget."""

    protocol_version = "HTTP/1.1"
    asked = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        Judge.asked.append(body)
        state = body["state"]

        def answer(key):
            if "tree" in state:
                return 0.9 if f"{key} retry.ts" in state["tree"] else 0.1
            passage = state["passages"][key]
            return 0.9 if "retryBudget" in (passage[1] if isinstance(passage, list) else passage) else 0.05

        said = {"answers": {k: {"type": "noul", "noul": answer(k)} for k in body["questions"]}, "model": body["model"], "usage": {"input_tokens": 1000000, "output_tokens": 3}}
        text = json.dumps(said).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(text)))
        self.end_headers()
        self.wfile.write(text)

    def log_message(self, *_):
        pass


def omb(name, *words, files=None, env=None, limit=90):
    """One run in a home of its own, and what it leaves there."""
    d = f"{replay.WORK}/{name}"
    replay.fresh(d, files or {})
    home = d + "/h"
    own = {
        "PATH": os.environ["PATH"], "HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x", "TMPDIR": d + "/tmp",
        "HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "NO_PROXY": "127.0.0.1", "AWS_EC2_METADATA_DISABLED": "true", "TERM": "dumb", **(env or {}),
    }
    p = subprocess.run([PROGRAM, *words], cwd=d + "/w", env=own, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=limit)
    left = [os.path.join(r, n) for r, _, names in os.walk(home) for n in names if n.endswith(".jsonl")]
    check(f"{name}: no session and no program is left, and no title is set", left == [] and replay.left_of(home) == [] and "\x1b]" not in p.stdout + p.stderr, left)
    return p


def seen(p): return (p.returncode, p.stdout, p.stderr)
def mcp(command): return json.dumps({"mcpServers": {"fixture": {"command": "sh", "args": ["-c", command]}}})
MARKS = 'touch "$HOME/../started"; exec '


def reading():
    p = omb("local", "read", "a.txt:1-2", files={"w/a.txt": "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n"})
    check("a local file is read without a login and a model", p.returncode == 0 and "one" in p.stdout and "two" in p.stdout and "eight" not in p.stdout and p.stderr == "", seen(p))
    p = omb("missing", "read", "no.txt")
    check("a file that is not there ends with status 1", p.returncode == 1 and p.stdout == "" and "no.txt" in p.stderr, seen(p))
    p = omb("picture", "read", "red.png", files={"w/red.png": png((255, 0, 0))})
    check("of a picture only the size is printed", p.returncode == 0 and "[image content: image/" in p.stdout and "bytes base64-decoded]" in p.stdout, seen(p))
    p = omb("secret", "read", "a.txt", files={"w/a.txt": f"token {SECRET}\n", "h/.omp/agent/config.yml": 'secrets:\n  enabled: "on"\n'}, env={"MY_API_KEY": SECRET})
    check("a known secret is not printed", p.returncode == 0 and "token" in p.stdout and SECRET not in p.stdout + p.stderr, seen(p))
    p = omb("asks", "read", "a.txt", files={"w/a.txt": "one\n", "h/.omp/agent/config.yml": "tools:\n  approval:\n    read: deny\n"})
    check("a tool that the user has forbidden does not run", p.returncode == 1 and "one" not in p.stdout, seen(p))

    # The servers of these runs end with them.
    alone = {"h/.omp/agent/config.yml": "mcp:\n  shared: false\n"}
    own = {**alone, "w/.omp/skills/standalone-skill/SKILL.md": SKILL.format("standalone-skill"), "h/.omp/agent/mcp.json": mcp(MARKS + "false")}
    p = omb("own_skill", "read", "skill://standalone-skill;skill://standalone-skill/SKILL.md", files=own)
    started = lambda name: os.path.exists(f"{replay.WORK}/{name}/started")
    check("a skill of omb's own starts no MCP server", p.returncode == 0 and "# standalone-skill" in p.stdout and p.stderr == "" and not started("own_skill"), seen(p))
    p = omb("unknown_skill", "read", "skill://nope", files=own)
    check("one that nobody has starts them, and fails", p.returncode == 1 and "Unknown skill: nope" in p.stderr and started("unknown_skill"), seen(p))
    p = omb("extension_skill", "read", "skill://ext-skill", files={"w/ext-pkg/skills/ext-skill/SKILL.md": SKILL.format("ext-skill"), "h/.omp/agent/settings.json": json.dumps({"extensions": [replay.WORK + "/extension_skill/w/ext-pkg"]})})
    check("a skill of an extension's folder is read", p.returncode == 0 and "# ext-skill" in p.stdout, seen(p))
    serve = f'python3 "{SERVER}" legacy'
    p = omb("server", "read", "test://missing", files={**alone, "h/.omp/agent/mcp.json": mcp(MARKS + serve)})
    check("an address that omb does not have goes to the servers", p.returncode == 1 and 'No MCP server has resource "test://missing"' in p.stderr and started("server"), seen(p))
    p = omb("slow_server", "read", "mcp://file:///a.txt", files={**alone, "h/.omp/agent/mcp.json": mcp("sleep 1; exec " + serve)})
    check("a server that takes longer than its startup time is waited for", p.returncode == 0 and "content " in p.stdout and p.stderr == "", seen(p))
    p = omb("project_server", "read", "mcp://file:///a.txt", files={**alone, "w/.mcp.json": mcp(MARKS + serve)})
    check("a server of the project does not start without the user's yes, and is named", p.returncode == 1 and "fixture" in p.stderr and not started("project_server"), seen(p))

    vision = "providers:\n  testvision:\n    api: openai-completions\n    baseUrl: http://127.0.0.1:1/v1\n    apiKey: test-key\n    models:\n      - id: vmodel\n        name: Vision Test\n        input: [text, image]\n        contextWindow: 128000\n        maxTokens: 4096\n"
    p = omb("question", "read", "red.png?q=describe this image", files={"w/red.png": png((255, 0, 0)), "h/.omp/agent/models.yml": vision, "h/.omp/agent/config.yml": "images:\n  questionTimeoutMs: 200\n"})
    check("a question about a picture finds a model that sees", p.returncode == 1 and "timed out after 0.2s" in p.stdout + p.stderr, seen(p))


def finding(port):
    files = {
        "w/src/retry.ts": RETRY, "w/src/other.ts": "export const unrelated = 1;\n", "w/.env": f"RETRY={SECRET}\n", "w/.notes/retry.ts": RETRY, "h/.ssh/config": f"retry {SECRET}\n",
        "h/.omp/agent/config.yml": "modelRoles:\n  judge: typesafe/jev-latest\nfind:\n  enabled: 'off'\n",
        "h/.omp/agent/models.yml": f"providers:\n  typesafe:\n    baseUrl: http://127.0.0.1:{port}/first\n    apiKey: {KEY}\n    modelOverrides:\n      jev-latest:\n        cost: {{input: 1, output: 0, cacheRead: 0, cacheWrite: 0}}\n",
    }
    ask = ["find", "how is the retry budget computed?"]
    Judge.asked = []
    p = omb("found", *ask, files=files)
    check("the file and its lines are found, although the setting keeps the tool from models", p.returncode == 0 and "1 hit(s)" in p.stdout and "src/retry.ts:1-3" in p.stdout and ".notes" not in p.stdout, seen(p))
    check("stderr says how far it is", "lexical scan" in p.stderr and "lexical scan" not in p.stdout, seen(p))
    # A million tokens in each of three rounds.
    check("stderr says what it has cost", "Cost: $3.00" in p.stderr and "$3.0000" in p.stdout, seen(p))
    check("the judge has seen no credentials", bool(Judge.asked) and SECRET not in json.dumps(Judge.asked) and KEY not in p.stdout + p.stderr, Judge.asked)
    p = omb("json", *ask, "--json", "-q", "--hidden", files=files)
    told = json.loads(p.stdout) if p.stdout.startswith("{") else {}
    check("--json prints everything, --hidden searches folders with a dot, and -q is quiet", p.returncode == 0 and list(told)[:3] == ["query", "root", "elapsedMs"] and sorted(h["rel"] for h in told["hits"]) == [".notes/retry.ts", "src/retry.ts"] and "lexical scan" not in p.stderr, seen(p))
    Judge.asked = []
    for name, flag in (("no_judge", "--no-judge"), ("offline", "--offline")):
        p = omb(name, *ask, flag, files=files)
        check(f"{flag} asks nobody, and shows the lines with the words", p.returncode == 1 and "find unavailable" in p.stdout and "src/retry.ts:1" in p.stdout and Judge.asked == [], (seen(p), Judge.asked))
    p = omb("private", *ask, "~/.ssh", files=files)
    check("a place for logins is refused, and nothing is sent", p.returncode == 1 and "may hold credentials" in p.stderr and Judge.asked == [], seen(p))
    p = omb("limit", *ask, files={**files, "h/.omp/agent/config.yml": files["h/.omp/agent/config.yml"] + "session:\n  maxCost: 0.000001\n"})
    check("the cost limit stops it after the first round", len(Judge.asked) <= 1 and p.returncode in (0, 3), (seen(p), len(Judge.asked)))


def searching():
    config = lambda engine: {"h/.omp/agent/config.yml": f"modelRoles:\n  web: {engine}\nretry:\n  fallbackChains:\n    web: []\nweb_search:\n  enabled: false\n"}
    p = omb("search", "q", "role", "selection", "--limit", "1", files=config("web/startpage"))
    check("the model of the role answers, and a search that fails ends with status 1", p.returncode == 1 and "tartpage" in p.stdout + p.stderr and "uckDuckGo" not in p.stdout + p.stderr, seen(p))
    p = omb("search_model", "search", "role selection", "--model", "web/duckduckgo", files=config("web/startpage"))
    check("--model takes its place for one search", p.returncode == 1 and "uckDuckGo" in p.stdout + p.stderr and "tartpage" not in p.stdout + p.stderr, seen(p))


def rendering():
    env = {"ANTHROPIC_API_KEY": "test-key"}
    files = {"w/AGENTS.md": f"Always say blue. {SECRET}\n", "w/.omp/skills/own-skill/SKILL.md": SKILL.format("own-skill"), "h/.omp/agent/config.yml": 'secrets:\n  enabled: "on"\n'}
    model = ["--model", "anthropic/claude-sonnet-4-5"]
    p = omb("prompt", "render-system", *model, files=files, env={**env, "MY_API_KEY": SECRET})
    check("the prompt has the project's files and skills, and no secret", p.returncode == 0 and "Always say blue." in p.stdout and "own-skill" in p.stdout and SECRET not in p.stdout + p.stderr, seen(p))
    p = omb("bare_prompt", "render-system", "-p", *model, "--no-project", "--no-skills", files=files, env=env)
    check("--no-project and --no-skills leave them out", p.returncode == 0 and len(p.stdout) > 500 and "Always say blue." not in p.stdout and "own-skill" not in p.stdout, seen(p))
    p = omb("template", "render-system", *model, "--system-prompt-template", "./t.md", files={**files, "w/t.md": "Only this.\n"}, env=env)
    check("a template takes the place of the prompt", p.returncode == 0 and "Only this." in p.stdout, seen(p))
    p = omb("tool_prompts", "render-system", *model, "--tool", "bash", "--tool", "read", files=files, env=env)
    check("--tool prints these tools", p.returncode == 0 and "# Tool: bash\n" in p.stdout and "# Tool: read\n" in p.stdout and p.stdout.count("# Tool: ") == 2, seen(p))
    p = omb("no_tool", "render-system", *model, "--tool", "nope", files=files, env=env)
    check("a tool that is not there ends with status 1 and names those that are", p.returncode == 1 and "Error: no active tool named nope (active: " in p.stderr and p.stdout == "", seen(p))


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Judge)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    reading()
    finding(server.server_address[1])
    searching()
    rendering()
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, PROGRAM = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    main()
