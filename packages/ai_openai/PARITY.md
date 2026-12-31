# omb_ai_openai parity

Ports the OpenAI family of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `providers/openai-completions.ts`, `openai-responses.ts`, `azure-openai-responses.ts`, `openai-codex-responses.ts` and the directory `openai-codex/`, `openai-shared.ts`, `openai-configuration-update.ts`, `openai-responses-session.ts`, `utils/openai-http.ts`, `utils/responses-websocket-connection.ts`, `openrouter-headers.ts`, and the part of `streamSimple` for these APIs.

A request has the same address, headers and JSON text as upstream's for the same call. Events, messages, retries and what a session learns are the same too, but for what follows.

## Another shape

| pi-ai | omb_ai_openai |
|---|---|
| `providerSessionState` | services `Memory`, `ResponsesMemory`, `CodexMemory` and `SocketPool`, keyed by `StreamOptions.provider_session` |
| callbacks in the options | service `omb_ai.StreamHost` |
| `configureProviderStoreResponses`, `configureCodexAccessPrograms`: defaults of the process | the host sets `store_responses` and `codex_access_programs` in the options |
| `fetch` in the options | service `omb_http.Http` |
| `configureCredentialRedaction`, `withCredentialRedaction` | `StreamOptions.redact_credentials` |
| the installation id read from a file | `CodexDevice.Live(<id>)` |
| `wrapFetchForCopilotFallback`, `wrapFetchForRequestCompression` | `omb_ai_transport` |
| the proxy of a provider | for HTTP the layer of `omb_http.Http` that the caller binds; for WebSockets `omb_ai_transport.provider_proxy` |

## Differences

- On purpose: for Fireworks Nexus the charge is `usage.cost` of the answer, tier included, when it has one. Upstream takes the list price, so that its `auto` costs nothing.
- On purpose: an answer of Fireworks Nexus itself (`https://api.fireworks.ai`) that names another model than the one asked for, or none, is an error. A router such as `auto` may pick any.
- An unused WebSocket is closed when somebody next looks at it, not by a timer.
- A Codex connection that rested for more than 30 s gets a ping and has 2 s for a pong. Upstream pings in the background.
- A Codex lane is lent to one call at a time, its waits between attempts included. Another request of the same lane goes over HTTP meanwhile.
- From 19.9.x: when a gateway for Chat Completions answers 400 because Claude's signed thinking belongs to another conversation, the request goes out once more without it, and later requests of the conversation leave it out (`e459aa50f`, `d54060aae`). On purpose, unlike 19.9.1: all signed thinking of the refused request goes at once. 19.9.1 first keeps what stands before the message that the error names, and may need two repeats for that (`af60ace44`). Also on purpose: the repeat asks the host first, so that the cost limit and a stop hold for it, the refusal is found in OpenRouter's `metadata.raw` too, and the log names the model and the address but has nothing of the answer.
- From 19.9.x: Azure does not repeat an HTTP error that the transport has repeated or has declined to (`abf5f1e04`). An error in the stream is still repeated once.
- The result of a call whose id has nothing before the `|` stays with it in Chat Completions. Upstream sends `No result provided` in its place.
- `summary_index` above 100000 is refused: upstream makes an array of that length.
- Messages of a WebSocket wait in the network's buffers, not in a queue of 4096, so the queue can't overflow. The variable for its size does nothing.

## Missing

- The debug output of `PI_REQUEST_DEBUG` and `PI_CODEX_DEBUG`.
- The choice between Chat Completions and Responses for a model with `api: openrouter`, `defuseToolMarkup`, and the keys from the environment: the dispatcher has them.

## Tests

Most of upstream's tests look at the request that a call sends, or at what an answer becomes. `oracle/record-preload.ts` wraps upstream's providers and writes down every call that its tests make: model, context, options, each request with its answer, and the events and message. `calls_tests.blood` makes the same calls and compares all of it. Random ids, the length of a wait and the start time of a Codex turn stand for each other, header names are compared without their case, and members of an object may come in any order only in events and messages, not in requests.

| Fixtures | What | Made by |
|---|---|---|
| `completions.txt`, `responses.txt`, `azure.txt`, `codex.txt` | 533, 285, 14 and 151 calls of all of upstream's tests that use these APIs | `record-preload.ts`, `calls.ts` |
| `*_random.txt` | 407 random calls, many with damaged answers or refusals | `generate.ts`, `calls.ts` |
| `*_shapes.txt` | 386 calls for upstream's tests of single functions: how each kind of server is asked to reason (`openai-compat-policy`), changes of effort (`openai-configuration-update`), call ids and calls without results (`openai-codex`, `openai-codex-call-id-length`) | `shapes.ts`, `calls.ts` |

The head of each script has its command. `OMB_OPENAI_CALLS=<file>` replays another recording. `OMB_OPENAI_PROGRESS=<path>` leaves an empty file for each call, which shows where a run stands.

Written by hand, because a recording can't show it:

| Tests | Upstream |
|---|---|
| `socket_tests` | `openai-responses-websocket`, `responses-websocket-connection` |
| `wire_tests` | none: a turn with reasoning, a tool and a refusal in between, and a reply of Chat Completions, through `Http.Live` and a server on loopback |
| `codex_tests`, `codex_steering_tests` | the WebSocket cases of `openai-codex-stream`, `openai-codex-live-steering`, `openai-codex-responses-lite` |
| `codex_parts_tests` | the rest of `openai-codex` and `openai-codex-call-id-length` |
| `stream_tests` | `openai-first-event-timeout`, `openai-stream-socket-retry`, `openai-stream-terminal-close`, `openai-responses-stream-retry`, `openai-completions-stream-retry-budget`, `openai-transport-retry-delay-cap`, and of 19.9.x `azure-openai-responses-stream-retry-budget` |
| `thinking_replay_tests` | of 19.9.x `openai-completions-prefix-binding-retry`, but for the case with two repeats; and the cost limit, a stop, the log and OpenRouter |

Not ported:

| Test | Reason |
|---|---|
| `openai-responses-websocket`: overflow of the queue; two requests that overlap in time | there is no such queue; the lending of connections is tested without them |
| `openai-first-event-timeout`: Ollama; the case that counts timers | another package; JavaScript only |
| `openai-stream-terminal-close`: a late `[DONE]` that must still be read | the reading is ported, but no test looks at it |
| `openai-codex-usage`, `openai-codex-reset`, `openai-codex-refresh-reason`, the login cases of `openai-codex` | `omb_ai_auth` |
| `auth-gateway-openai-*` | the gateway |
| `openai-codex-zstd`, `request-compression` | `omb_ai_transport` |
| `openai-completions-dotted-tool-names`, two cases of `openai-codex-stream` | they fail under the recorder, for reasons of its environment |
