"""Runs agents with different models and accounts at the same time, and reads from the requests whose key each one brought. One
desk answers for the keys of all sessions, so a mistake there would show the key of one provider or account to another.

    python3 agent_keys.py <empty scratch directory> <omb program>

Servers, homes and the closed network are those of `logins.py`.
"""
import re

from fallbacks import *

ROUNDS = 6
# Which provider the model of each agent has. The session at the top works with `one`.
WHO = {"ONE-A": "one", "TWO-A": "two", "TWO-B": "two", "THREE-A": "three", "THREE-B": "three"}
ON_CODEX = ["CODEX-A", "CODEX-B", "CODEX-C", "CODEX-D"]
KIND = {"one": "first", "two": "second", "three": "third"}


def agent(model):
    return "---\nname: %s\ndescription: Works.\ntools: read, bash\nmodel: %s\n---\n\nWork, and say so.\n" % model


def call(name, arguments, at):
    delta = {"role": "assistant", "tool_calls": [{"index": 0, "id": "call_%s" % at, "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}]}
    chunks = [{"id": "c", "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": delta, "finish_reason": None}]},
              {"id": "c", "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}], "usage": {"prompt_tokens": 10, "completion_tokens": 3, "total_tokens": 13}}]
    return 200, "text/event-stream", "".join("data: %s\n\n" % json.dumps(c) for c in chunks) + "data: [DONE]\n\n"


class Crew(Chain):
    """The model says what comes next by what the conversation holds already, so it does not matter in which order they ask."""

    def __init__(self, name):
        super().__init__(name, "", {})
        os.makedirs(self.dir + "/.omp/agent/agents")
        for kind, model in [("first", "one/m"), ("second", "two/m"), ("third", "three/m"), ("coder", CODEX)]:
            with open(self.dir + "/.omp/agent/agents/%s.md" % kind, "w") as f:
                f.write(agent((kind, model)))
        self.seen = []
        self.world.also = self.model

    def model(self, host, method, path, headers, body):
        if not host.endswith(".example.com") or not path.endswith("/chat/completions"):
            return None
        messages = json.loads(body)["messages"]
        first = json.dumps([m for m in messages if m["role"] == "user"][:1])
        found = re.search(r"([A-Z]+-[A-Z]): work", first)
        who = "top" if "PROMPT" in first else found and found[1]
        if not who:
            return reply("391")
        done = len([m for m in messages if m["role"] == "tool"])
        self.seen.append((who, host.split(".")[0], headers.get("authorization")))
        if who == "top":
            if done == 0:
                tasks = [{"name": w.title().replace("-", ""), "agent": KIND[p], "task": w + ": work"} for w, p in WHO.items()]
                tasks += [{"name": w.title().replace("-", ""), "agent": "coder", "task": w + ": work"} for w in ON_CODEX]
                return call("task", {"context": "# Goal\nWork.", "tasks": tasks}, "top")
            return reply("Noted.")
        if done < ROUNDS:
            return call("bash", {"command": "sleep 0.%d; echo %s %d" % (1 + done % 3, who, done)}, "%s_%d" % (who, done))
        return reply(who + " is done.")


def agents():
    h = Crew("agents")
    h.add_accounts(first=10, second=10)
    # A model that the provider's list lacks cannot be used, and the agent would work with the session's.
    h.world.models = listed(CODEX.split("/")[1])
    got = h.run("-p", "--yolo", "--tools", "read,bash,task,wait", "--model", "one/m", "PROMPT")
    check("the session ends well", got[0] == 0, got)
    asked = {w: [(p, key) for who, p, key in h.seen if who == w] for w in ["top", *WHO]}
    for who, provider in {"top": "one", **WHO}.items():
        want = (provider, "Bearer key-" + provider)
        enough = 2 if who == "top" else ROUNDS + 1
        check("%s asks its own provider with its key, and nobody else" % who, len(asked[who]) >= enough and set(asked[who]) == {want}, asked[who])
    texts = "".join(r["body"] for r in h.world.log if r["host"] == "one.example.com" and "PROMPT" in r["body"])
    check("the results of all come to the session", all(w + " is done." in texts for w in WHO), [w for w in WHO if w + " is done." not in texts])

    # The accounts of one provider: which of them a session gets is omb's choice, but token and account belong together, and nobody else sees them.
    codex = [r for r in h.world.log if r["host"] == "chatgpt.com" and r["path"].startswith("/backend-api/codex/responses")]
    of_token = {"Bearer " + access_token(0, "acc-" + n, n + "@example.com"): "acc-" + n for n in ("first", "second")}
    pairs = [(of_token.get(r["headers"].get("authorization")), r["headers"].get("chatgpt-account-id")) for r in codex]
    check("requests to Codex bring a token with its own account", len(pairs) >= len(ON_CODEX) and all(a and a == b for a, b in pairs), pairs)
    sessions = {}
    for r, (account, _) in zip(codex, pairs):
        # The body is compressed, but each session names itself.
        sessions.setdefault(r["headers"].get("session-id"), set()).add(account)
    check("each agent on Codex stays with one account", None not in sessions and len(sessions) == len(ON_CODEX) and all(len(a) == 1 for a in sessions.values()), sessions)
    check("none of them works with another provider", not any(who in ON_CODEX for who, _, _ in h.seen), h.seen)
    strange = [(r["host"], r["path"]) for r in h.world.log if r["host"] != "chatgpt.com" and any(t in json.dumps(r["headers"]) for t in of_token)]
    strange += [(r["host"], r["path"]) for r in h.world.log if not r["host"].endswith(".example.com") and "key-" in str(r["headers"].get("authorization"))]
    check("no key goes to another server", not strange, strange)


if __name__ == "__main__":
    run_scenarios([agents])
