"""Runs omb with chains of models (`retry.fallbackChains`) against made-up servers.

    python3 fallbacks.py <empty scratch directory> <omb program> [scenario ..]

Servers, homes and the closed network are those of `logins.py`.
"""
from logins import *

SAVED = ["-p", "--no-tools"]


def reply(text):
    chunks = [{"id": "c", "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {"role": "assistant", "content": text}, "finish_reason": None}]},
              {"id": "c", "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 10, "completion_tokens": 3, "total_tokens": 13}}]
    return 200, "text/event-stream", "".join("data: %s\n\n" % json.dumps(c) for c in chunks) + "data: [DONE]\n\n"


def error(status, text):
    return status, "application/json", json.dumps({"error": {"message": text, "type": "error"}})


class Chain(Home):
    """Providers one, two and three, each with a model `m`. `answers` maps a provider to what it says, one after the other."""

    def __init__(self, name, settings, answers, small=()):
        super().__init__(name)
        with open(self.dir + "/.omp/agent/models.yml", "w") as f:
            f.write("providers:\n")
            for p in ["one", "two", "three"]:
                f.write("  %s:\n    baseUrl: https://%s.example.com/v1\n    api: openai-completions\n    apiKey: key-%s\n    models:\n      - id: m\n        contextWindow: %d\n        maxTokens: 1000\n" % (p, p, p, 3000 if p in small else 100000))
        self.settings(settings)
        self.answers, self.keys = answers, []

        def also(host, method, path, headers, body):
            if not host.endswith(".example.com") or not path.endswith("/chat/completions"):
                return None
            # omb also asks a provider that it does not know for a few answers, to learn what it can.
            if "PROMPT" not in body:
                return reply("391")
            p = host.split(".")[0]
            self.keys.append((p, headers.get("authorization")))
            left = self.answers[p]
            if callable(left):
                return left(body)
            return left.pop(0) if len(left) > 1 else left[0]
        self.world.also = also

    def went(self):
        return [p for p, _ in self.keys]

    def entries(self):
        out = []
        for at, _, names in os.walk(self.dir + "/.omp/agent/sessions"):
            out += [json.loads(line) for n in names if n.endswith(".jsonl") for line in open(at + "/" + n)]
        return out


def rules(*chain, **more):
    lines = ["  baseDelayMs: 1", "  maxRetries: 2"] + ["  %s: %s" % r for r in more.items()]
    return "retry:\n" + "\n".join(lines) + "\n  fallbackChains:\n    one/m:\n" + "".join("      - %s\n" % c for c in chain)


def goes_on():
    h = Chain("goes-on", rules("two/m"), {"one": [error(400, "no such thing")], "two": [reply("from two")]})
    got = h.run(*SAVED, "--mode", "json", "--model", "one/m", "PROMPT")
    events = [json.loads(line) for line in got[1].splitlines() if line.startswith("{")]
    check("the next model answers after an error that no other try would help", got[0] == 0 and h.went() == ["one", "two"], (got, h.went()))
    check("with the key of its provider", h.keys == [("one", "Bearer key-one"), ("two", "Bearer key-two")], h.keys)
    kinds = [e["type"] for e in events if "retry" in e["type"]]
    check("the events tell of it", kinds == ["retry_fallback_applied", "auto_retry_start", "retry_fallback_succeeded", "auto_retry_end"], kinds)
    told = [e for e in events if e["type"] == "retry_fallback_applied"]
    check("and why", told and told[0]["from"].startswith("one/m") and told[0]["to"] == "two/m" and told[0]["role"] == "one/m" and "no such thing" in told[0]["reason"], told)
    changes = [(e["model"], e.get("role"), e.get("resolvedModelIsFallback"), (e.get("fallback") or {}).get("trigger")) for e in h.entries() if e["type"] == "model_change"]
    check("the file has the change", changes == [("one/m", None, False, None), ("two/m", "fallback", True, "request-error")], changes)
    h.keys.clear()
    h.answers["one"] = [reply("from one")]
    got = h.run(*SAVED, "-c", "PROMPT again")
    check("a session that goes on begins with its own model", got[0] == 0 and got[1].endswith("from one") and h.went() == ["one"], (got, h.went()))


def walks():
    h = Chain("walks", rules("two/m", "three/m"), {"one": [error(500, "down")], "two": [error(503, "overloaded")], "three": [reply("from three")]})
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    first = [p for i, p in enumerate(h.went()) if i == 0 or h.went()[i - 1] != p]
    check("the chain is walked to its end", got[0] == 0 and got[1].endswith("from three") and first == ["one", "two", "three"], (got, h.went()))
    h = Chain("all-fail", rules("two/m"), {"one": [error(400, "bad one")], "two": [error(400, "bad two")]})
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    check("when every model fails, the last error is told", got[0] != 0 and "bad two" in got[2] and h.went() == ["one", "two"], (got, h.went()))
    h = Chain("small", rules("two/m", "three/m"), {"one": [error(400, "no")], "two": [reply("from two")], "three": [reply("from three")]}, small=["two"])
    got = h.run(*SAVED, "--model", "one/m", "PROMPT " + "word " * 4000)
    check("a model whose window is too small is passed over", got[0] == 0 and h.went() == ["one", "three"], (got, h.went()))


def switches():
    down = {"one": [error(400, "no such thing")], "two": [reply("from two")]}
    h = Chain("off", rules("two/m", modelFallback="false"), dict(down))
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    check("retry.modelFallback turns it off", got[0] != 0 and h.went() == ["one"], (got, h.went()))
    h = Chain("only-usage", rules("two/m", fallbackOn="usage-limit"), dict(down))
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    check("retry.fallbackOn usage-limit leaves other errors alone", got[0] != 0 and h.went() == ["one"], (got, h.went()))
    h = Chain("usage", rules("two/m", fallbackOn="usage-limit"), {"one": [error(402, "Insufficient balance")], "two": [reply("from two")]})
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    check("and goes on when the money is spent", got[0] == 0 and set(h.went()) == {"one", "two"}, (got, h.went()))
    h = Chain("no-key", rules("anthropic/claude-sonnet-4-5", "two/m"), dict(down))
    h.add_login("anthropic", CLAUDE, "account:acc-claude")
    got = h.run(*SAVED, "--model", "one/m", "PROMPT")
    check("a model without a key is passed over, and so is the login of a Claude subscription", got[0] == 0 and h.went() == ["one", "two"] and h.world.count("api.anthropic.com") == 0, (got, h.went()))
    h = Chain("start", "retry:\n  fallbackChains:\n    groq/openai/gpt-oss-120b:\n      - two/m\n", dict(down))
    got = h.run(*SAVED, "--model", "groq/openai/gpt-oss-120b", "PROMPT")
    check("a provider without a key gives way before the first request", got[0] == 0 and got[1].endswith("from two") and h.world.count("api.groq.com") == 0, (got, h.went()))


def restores():
    """Two prompts of one process: may the second go to the first model again?"""
    for name, more, want in [("restores", {}, ["one", "two", "one"]), ("never", {"fallbackRevertPolicy": "never"}, ["one", "two", "two"])]:
        limited = (429, "application/json", json.dumps({"error": {"message": "Rate limit reached. Please try again in 1ms."}}))
        h = Chain(name, rules("two/m", maxRetries="0", **more).replace("  maxRetries: 2\n", ""), {"one": lambda body: reply("from one") if "PROMPT second" in body else limited, "two": [reply("from two")]})
        got = h.run(*SAVED, "--model", "one/m", "PROMPT first", "PROMPT second")
        # The provider's own tries count as one.
        went = [p for i, p in enumerate(h.went()) if p == "two" or i == 0 or h.went()[i - 1] != p]
        check(name + ": the model of the second prompt", got[0] == 0 and went == want, (got, went))


def reserve():
    chain = "retry:\n  usageAwareFallback: true\n  fallbackChains:\n    default:\n      - two/m\n"
    h = Chain("reserve", chain, {"two": [reply("from two")]})
    h.add_accounts(only=97)
    for _ in range(10):
        h.world.log.clear()
        h.keys.clear()
        got = h.run(*SAVED, "--mode", "json", "--model", CODEX, "PROMPT")
        if h.world.count("chatgpt.com", "/backend-api/wham/usage") == 0:
            break
    told = [json.loads(line) for line in got[1].splitlines() if '"retry_fallback_applied"' in line]
    check("a model whose quota is down to its reserve gives way before the request", got[0] == 0 and h.asked() == [] and h.went() == ["two"], (got, h.asked(), h.went()))
    check("and the reason is told", told and "Usage preflight: available quota is at or below the" in told[0]["reason"], told)


if __name__ == "__main__":
    run_scenarios([goes_on, walks, switches, restores, reserve])
