# omb_compaction_remote parity

Port of upstream `packages/agent/src/compaction` at 19.8.11: the requests of `compaction-v2-streaming.ts` and `openai.ts`, `bedrock.ts` and `azure-openai-endpoint.ts`. What needs no request is in `omb_compaction`.

## Another shape

| pi-agent-core | omb_compaction_remote |
|---|---|
| `requestCompactionV2Streaming`, `requestOpenAiRemoteCompaction` | `compact_natively`, with the way in `NativeAsk` |
| `requestRemoteCompaction` | `ask_endpoint` |
| `buildCompactionV2Request` and frozen prefixes | inside `compact_natively` |

## Not as upstream

- When a native history exists and nothing native can go on from it, upstream may summarize its placeholder. omb fails, because the history would be lost.
- The log names only the server and the path of an address, and keys are taken out of the first 500 characters of the answer. Upstream logs the whole address, with a password or key in it, and the whole answer.
- As upstream, an endpoint ending in `/chat/completions` gets the key and the headers of the session's model, on whatever host it is. Any other endpoint gets neither. A redirect to another origin is refused by `omb_http`, because the request has a body.
- Without a `CodexCompactionContext`, Codex' own transport also says when the turn began. That comes from `omb_ai_openai`; a session always gives the context.

## Missing

- Headers that a model looks up for each request. omb's models only have fixed ones.
- The compaction of a Claude subscription is not ported on purpose.

## Tests

`fixtures/requests.txt` is recorded with Bun 1.5.0 by `oracle/requests.ts`: 252 whole runs of upstream's `compact` for 13 models, whose requests are answered by the script. `replay_tests.blood` runs them again and compares each request, with its address, headers and body, then the cost and the result. The models stand for OpenAI, Azure, Codex, LiteLLM, OpenCode, Bedrock, a gateway with a model or an endpoint of its own, and two without a compaction. In 69 runs a turn of the session comes first, and 14 use Responses Lite. 195 end with a native history, 20 with a summary in words, and 37 fail. Random ids count by their order, and the time at which a turn began is left out.

`transport_tests.blood` has the choice between WebSocket and HTTP, the signature for AWS, and Azure's variables. The connections themselves are tested in `omb_ai_openai`.

Upstream's `remote-compaction.test.ts` has 110 tests. They are covered by the recordings here and in `omb_compaction`, not ported one by one.

Not proven: a compaction by a real server.
