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
| `google-generative-ai`, `google-vertex`, `google-interactions` | `ai_google` |
| `openai-responses` | `ai_openai` |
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

## Tests

Upstream has no test file for this part alone. The tests here check the key, another key after a refusal, the address, the effort, the failures before a request, and servers that hang before the first event, in the middle and after the last content. The expected errors of the latter come from upstream, run with the same bodies.
