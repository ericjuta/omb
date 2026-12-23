# Parity with upstream

Upstream: `packages/ai/src/stream.ts` and `providers/register-builtins.ts`.

## Differences by design

| Upstream | Here |
|---|---|
| provider modules are loaded when first used | all are part of the program |
| `registerCustomApi` at run time | the service `ExtensionApis` |
| `getEnvApiKey(provider)` | the service `ProviderKeys` |
| throws before there is a stream, such as for a missing key | the stream ends with that error |

## Served so far

| API | Package |
|---|---|
| `anthropic-messages` | `ai_anthropic` |
| those of extensions, and `mock` | whoever provides `ExtensionApis` |

Every other API, the transport `pi-native`, and the providers `gitlab-duo`, `synthetic`, `snowflake`, `bedrock-mantle`, `cloudflare-ai-gateway`, `muse-code` and `google-vertex` fail with an error that names them.

## Missing

- Another key after a refusal: `ApiKey.Host` is asked once.
- A limit on parallel requests (`max_in_flight_requests`); the option has no effect.
- Defused markup in the request, healed reasoning in the reply, glyph tokens, and the guard against repetition.
- Finding out whether a model thinks (`thinking-probe.ts`).
- `stream` with a provider's own options; only the general ones are taken.
- Hooks that providers have for their models and requests (`prepareModel`, `prepareRequest`), and providers that are turned off.

## Tests

Upstream has no test file for this part alone. The tests here check the key, the address, the effort and the failures before a request.
