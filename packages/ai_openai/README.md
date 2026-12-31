# omb_ai_openai

Requests to OpenAI's APIs and to the many hosts that speak them: Chat Completions, Responses over HTTP and WebSocket, Azure OpenAI, and Codex with a ChatGPT login.

```blood
let out = omb_ai.AssistantMessageEventStream.new()
omb_ai_openai.stream_openai_responses(model, context, options, omb_ai.StreamSignals.of(signal), out)
```

| `model.api` | Call |
|---|---|
| `openai-completions` | `stream_openai_completions` |
| `openai-responses`, `openrouter` with a Responses model | `stream_openai_responses` |
| `azure-openai-responses` | `stream_azure_openai_responses` |
| `openai-codex-responses` | `stream_codex_responses` |

A call returns when the reply is complete or has failed; read `out` in another task to follow it. It never raises: a failure is the last event of `out`, as `error_message` and `stop_reason` of the message.

Any other host with the Responses API is a model with `api: openai-responses` and its own `base_url`: requests go to `<base_url>/responses` with `Authorization: Bearer <key>`.

The key is `options.api_key`. For Codex it is the access token of the login. `simple_openai_options(model, options)` turns the general options of a turn, such as `reasoning`, into those of these APIs; the calls expect that it was used.

Codex has more entry points. `prewarm_codex` opens the connection before the first request. `codex_compaction_events` asks for a compaction. `codex_transport_details` says how a session's requests went out.

## Services

| Service | In omb | In tests |
|---|---|---|
| `Memory`, `ResponsesMemory`, `CodexMemory`, `SocketPool` | `.Live()`: what a session learned about an endpoint, its stored responses, its Codex lanes, its WebSockets. Provide one of each for the whole program | the same |
| `CodexDevice` | `CodexDevice.Live(<install id>)` | the same, with a made-up id |
| `KimiDevice` | the device headers of `omb_ai_auth` | a layer with fixed headers |
| `omb_catalog.CodexClient` | the live version of the Codex client | `CodexClient.Fixed("0.172.0")` |
| `omb_ai_transport.RequestEncodings` | `RequestEncodings.Live(enabled)`, off with `PI_REQUEST_COMPRESSION=0` | `RequestEncodings.Live(false)` |
| `omb_http.Http`, `omb_http.WebSockets`, `omb_ai.StreamHost`, `omb_ai.RequestDumps` and the others | see their packages | layers that answer from a list |

For the standard Responses API, `openai_compaction_events` asks for a compaction over a WebSocket; it returns `false` when the request has to go over HTTP, which the caller sends.

A session is named by `StreamOptions.provider_session`. Without a name nothing is remembered, and no connection is kept.

To end a session, call `release` or `close` of the memories. `SocketPool.release` returns connections that the caller closes.

## Where things are

| Files | What |
|---|---|
| `completions`, `completions_params`, `completions_convert`, `completions_chunks` | Chat Completions: one call, its body, its messages, its reply |
| `responses`, `responses_*` | Responses: one call, its body and input, its reply, stored responses, resuming, WebSocket |
| `azure_responses` | Azure |
| `codex`, `codex_*` | Codex: one call, its body, headers, connection, reply, steering and compaction |
| `policy`, `reasoning_fallback`, `stable_effort` | how a host is asked to reason, and what follows when it refuses |
| `thinking_replay` | leaving out signed thinking of Claude that a gateway refuses |
| `history_items`, `input_repair`, `response_ids` | items that go back to a server |
| `http`, `request_error`, `timeouts`, `limits` | sending, errors and time limits |
| `simple` | general options |

`PARITY.md` compares it with upstream and lists what is missing.
