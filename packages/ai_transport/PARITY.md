# Parity with `packages/ai` (oh-my-pi 19.8.11)

| Upstream | Here |
|---|---|
| `utils/request-compression.ts` | `request_compression.blood` |
| `utils/transport-fetch.ts` | the layer `TransportHttp(provider)`: the user agent and the proxy |
| `utils/proxy.ts` | `provider_proxy.blood`; `omb_http` reads the variables that every program reads |
| `providers/github-copilot-headers.ts`, `github-copilot-billing.ts` | `copilot.blood`; `wrapFetchForCopilotFallback` is `send_to_copilot`, and the identities that worked are in service `CopilotIdentities` |

`wrapFetchForRequestCompression` returns a changed `fetch`; `send_compressed` sends one request. What upstream keeps in module variables is the service `RequestEncodings`.

`request-compression.test.ts` has 12 tests, all ported to `request_compression_tests.blood`. `github-copilot-headers.test.ts` is ported to `copilot_tests.blood`, but for its case with a `Request` object, which only JavaScript has, and with the parts of `github-copilot-ai-credits.test.ts` that no recorded call of a provider shows.

## Differences

- On purpose: bodies to Fireworks Nexus go as gzip. Upstream's rules name no encoding for it, and it sends them plain.
- gzip and Zstandard use the levels of Blood's standard library. The hosts accept any level; the compressed bytes differ from upstream's.
- A body counts with its bytes for the lower limit of 1,024, not with its UTF-16 units.
- Upstream sends the plain body when the compressor fails. This one cannot fail.

## Missing

The rest of upstream's transport: `request-debug`, `sdk-stream-timeout`, and of `transport-fetch` the origin of the last request, which only `connection-prewarm` reads. `tunnel-fetch` is in `ai_agents`. `NODE_EXTRA_CA_CERTS` is read by `omb_http`.
