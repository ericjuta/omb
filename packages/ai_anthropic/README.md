# omb_ai_anthropic

Requests to Anthropic's Messages API, and to the many hosts that speak it: gateways, GitHub Copilot, Kimi, Z.AI, MiniMax, Vertex and others.

```blood
let out = omb_ai.AssistantMessageEventStream.new()
omb_ai_anthropic.stream_anthropic(model, context, options, omb_ai.StreamSignals.of(signal), out)
```

`model` is an `omb_catalog.Model` whose `api` is `anthropic-messages`. The call returns when the reply is complete or has failed; read `out` in another task to follow it. It never raises: a failure is the last event of `out`, as `error_message` and `stop_reason` of the message.

The key is `options.api_key`, else what the environment has for Anthropic. A token of a Claude subscription (`sk-ant-oat`) is used in Claude Code's request shape, as omp does.

`simple_options(model, options)` turns the general options of a turn, such as `reasoning`, into those of this API. `stream_anthropic` expects that it was called.

A service that wraps this API in a form of its own, as Bedrock does, implements `MessagesTransport` and calls `stream_messages_over`.

## Services

| Service | In omb | In tests |
|---|---|---|
| `Memory` | `Memory.Live()`: what a session learned about an endpoint, and its message threads. Provide one for the whole program; end a session with `Memory.close` | the same |
| `ImageFit` | `ImageFit.Live()`, which makes images smaller that are too large | `ImageFit.Unchanged` |
| `omb_ai_transport.CopilotIdentities` | `CopilotIdentities.Live()`: which client identity each GitHub Copilot login accepts | the same |
| `omb_ai_transport.RequestEncodings` | `RequestEncodings.Live(enabled)`, off with `PI_REQUEST_COMPRESSION=0` | `RequestEncodings.Live(false)` |
| `omb_http.Http`, `omb_ai.StreamHost`, `omb_ai.RequestDumps` and the others | see their packages | layers that answer from a list |

A session is named by `StreamOptions.provider_session`. Without a name nothing is remembered.

## Where things are

| Files | What |
|---|---|
| `stream`, `recover`, `events`, `response` | one call: attempts, what each kind of refusal changes, and the reply |
| `client`, `headers`, `betas`, `endpoint` | the address, the key and the headers |
| `params`, `convert`, `thinking`, `controls`, `tool_schema`, `prompt_cache`, `threads` | the body |
| `transport` | the same API inside another service |
| `session`, `replay_keys`, `signature` | what is kept between requests |
| `user_profiles` | the user profile API |

`PARITY.md` compares it with upstream and lists what is missing.
