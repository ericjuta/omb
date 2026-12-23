# Parity with `packages/ai` (oh-my-pi 19.8.11)

| Upstream | Here |
|---|---|
| `utils/request-compression.ts` | `request_compression.blood` |

`wrapFetchForRequestCompression` returns a changed `fetch`; `send_compressed` sends one request. What upstream keeps in module variables is the service `RequestEncodings`.

`request-compression.test.ts` has 12 tests, all ported to `request_compression_tests.blood`.

## Differences

- gzip and Zstandard use the levels of Blood's standard library. The hosts accept any level; the compressed bytes differ from upstream's.
- A body counts with its bytes for the lower limit of 1,024, not with its UTF-16 units.
- Upstream sends the plain body when the compressor fails. This one cannot fail.

## Missing

The rest of upstream's transport: `request-debug`, `sdk-stream-timeout`, `transport-fetch`, `tunnel-fetch` and `proxy`.
