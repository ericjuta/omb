# Parity with upstream

Upstream: `packages/ai/src/stream.ts` and `providers/register-builtins.ts`.

## Differences by design

| Upstream | Here |
|---|---|
| provider modules are loaded when first used | all are part of the program |
| `registerCustomApi` at run time | the service `ExtensionApis` |
| `getEnvApiKey(provider)` | the service `ProviderKeys` |
| throws before there is a stream, such as for a missing key | the stream ends with that error |
| a provider that does not react to its abort signal is left behind | the error is passed on at once, but `stream_simple` returns when the provider's task has ended |
| the result of a request that the caller stopped is empty | it keeps what was written: omb's agent loop reads the same message, where upstream's has the text from earlier events |

## Served so far

| API | Package |
|---|---|
| `anthropic-messages` | `ai_anthropic` |
| `bedrock-converse-stream`, `kiro-api` | `ai_aws` |
| `google-generative-ai`, `google-vertex`, `google-interactions`, `ollama-chat` | `ai_google` |
| `openai-completions`, `openai-responses`, `openrouter`, `azure-openai-responses`, `openai-codex-responses` | `ai_openai` |
| those of extensions, and `mock` | whoever provides `ExtensionApis` |

Every other API, the transport `pi-native`, and the providers `gitlab-duo`, `synthetic`, `snowflake`, `bedrock-mantle`, `cloudflare-ai-gateway`, `muse-code` and `google-vertex` (for other APIs than its own) fail with an error that names them.

## Silence

A reply that falls silent ends with upstream's errors: `Provider stream timed out while waiting for the first event` and `Provider stream stalled while waiting for the next event`, both marked as transient and as a timeout, so that the agent may send the request again. The limits are 15 minutes, 5 for `google-interactions`, or what the request, the model or `PI_STREAM_IDLE_TIMEOUT_MS`, `PI_OPENAI_STREAM_IDLE_TIMEOUT_MS` and `PI_STREAM_FIRST_EVENT_TIMEOUT_MS` say. Anthropic and Kiro have limits and errors of their own, as upstream. APIs of extensions are not watched, as upstream. A reply that is whole but whose connection stays open fails too, as upstream.

## Missing

- A limit on parallel requests (`max_in_flight_requests`); the option has no effect.
- Defused markup in the request, healed reasoning in the reply, glyph tokens, and the guard against repetition.
- Finding out whether a model thinks (`thinking-probe.ts`).
- `stream` with a provider's own options; only the general ones are taken.
- Hooks that providers have for their models and requests (`prepareModel`, `prepareRequest`), and providers that are turned off.
- Looking up the newest Codex release in the background (`refresh_codex_client_version`): `CodexVersion` only reads the last record.

## Tests

`wire_tests` sends 25 requests through `omb_http` and a socket and compares the request line and all headers with upstream's, in its order and with the length of the body. `fixtures/wire.txt` has upstream's, which `oracle/wire.ts` recorded: OpenAI and hosts that speak its APIs, Azure, Codex over HTTP, Gemini, Interactions, Ollama, Bedrock with a bearer token, GitHub Copilot and Z.ai. The addresses are `http`, through a proxy on loopback, so TLS is not compared, nor are WebSockets, Kiro, Vertex and signed requests to AWS. A login of Codex and random ids are written as names. Anthropic's own address is left out, because omb sends fewer headers there on purpose.


Upstream has no test file for this part alone. The tests here check the key, another key after a refusal, the address, the effort, the failures before a request, and servers that hang before the first event, in the middle and after the last content. The expected errors of the latter come from upstream, run with the same bodies.
