# omb_http parity

This package has no upstream counterpart: omp gets HTTP from Bun. It matches what Bun 1.5.0 does for the callers in upstream's `packages/utils`, `ai`, `catalog` and `coding-agent` at 19.8.11. The behaviour was recorded by running Bun against scripted servers on loopback; the tests hold the results.

It implements `HttpFetch` and `BrowserDownload` of `omb_utils` (`HttpFetches`, `BrowserDownloads`).

## Missing

- **TLS 1.2.** Blood's client speaks TLS 1.3 only. A server without it fails with `EPROTO` and a message that says so. This is a gap for users behind older corporate gateways and self-hosted endpoints.
- **Client certificates.** Upstream sends one to Anthropic Foundry gateways (`CLAUDE_CODE_CLIENT_CERT`, `CLAUDE_CODE_CLIENT_KEY`). Blood's client has none.
- **Choice of ciphers** (`CLAUDE_CODE_TLS_CIPHERS`, and the Node-like handshake of the Cowork transport). The handshake is Blood's, so a server that recognises clients by their handshake sees neither Bun nor Node.
- **WebSocket compression** (`permessage-deflate`). Bun offers it; a server may not insist on it.
- **Request bodies that are streams.** Upstream passes one on in the MCP HTTP session only, where the body can also be read first.
- `s3:`, `file:`, `data:` and `blob:` URLs. No caller fetches one.

### An OpenSSL layer is recommended before a release

`Tls.Live` refuses expired, self-signed, misnamed and unknown certificates (tested), and reached every public server with TLS 1.3 that was tried. But it is not audited, Blood's own notes list 21 certificate chains of the x509-limbo suite that it accepts and should not, and the first two gaps above cannot be closed in this package. A layer of `Tls` over the system's OpenSSL, with a pair of memory BIOs for each connection, closes all of them. Nothing else has to change.

## Matched

| Behaviour | Notes |
|---|---|
| Request line and headers | Order, case, defaults, sorting and joining as Bun's `fetch`, `User-Agent: Bun/1.5.0` included; or exactly as given, as `node:https` (`HeaderStyle`) |
| URLs | WHATWG parsing, non-ASCII hosts through `omb_idna`, credentials in the URL as `Authorization: Basic` |
| Header checks | Names and values that would break the request are refused with Bun's texts |
| Request bodies | `Content-Length`, `FormData` and `URLSearchParams` byte for byte; an early answer to a long upload is given |
| Response heads | 1xx skipped, lines that end in LF only, 400 headers and heads of 200 KB, values read as Latin-1 |
| Body framing | Length, chunked with extensions and trailers, until close; `Transfer-Encoding` wins; conflicting lengths refused; none for `HEAD`, 204 and 304 |
| Streaming | Each piece as it comes; the server is slowed down by a slow reader |
| Codings | gzip with several members, zlib and bare deflate, brotli, zstd (window up to 128 MiB); flushed parts come out at once; junk after the end is ignored; a coding cut short ends silently; a broken one fails with Bun's codes |
| Cancelling | During lookup, connect, TLS, sending, waiting and reading; the connection is closed |
| Timeouts | Silence (5 minutes, or `timeout: false`), and the signal's own deadline; plus one for the headers alone |
| Redirects | `follow`, `manual`, `error`; method and body as browsers do; `Authorization`, `Cookie`, `Host` and `Proxy-Authorization` dropped for another origin; at most 126 |
| Reuse | Up to 64 unused connections for 5 minutes; a `GET` that finds its connection closed is sent again, a `POST` is not |
| Proxies | `http_proxy`, `https_proxy`, `all_proxy`, `no_proxy` in either case, or one for each request; whole URLs for `http:`, tunnels for `https:`; proxies behind TLS; `Basic` credentials |
| Certificates | Chain, dates and host name; authorities of the system, of `NODE_EXTRA_CA_CERTS` and of the request |
| Errors | `ECONNREFUSED`, `ECONNRESET`, `ENOTFOUND`, `EAI_AGAIN`, certificate codes, `TimeoutError`, `AbortError` and the rest of `ErrorKind`, with Bun's texts |
| HTTP/2 | What Cursor's `node:http2` client needs: duplex bodies, trailers, `h2` by ALPN or without TLS, Node's error codes and texts, `h2 is not supported` for a server without it. One request for each connection. Compared with a `node:http2` server and two public ones |
| WebSocket | Handshake bytes, subprotocols, proxies, headers of an accepted and a refused upgrade, ping and pong, close codes, error texts |

## Differences

- **Limits.** A caller can cap a body in decompressed bytes. Bun has no such option; upstream counts by hand.
- **Response heads** over 4 MB are refused.
- **Methods.** A method that is not a token is refused; Bun sends `GET` instead.
- **Sending again** after a closed connection is for `GET`, `HEAD` and `OPTIONS`. Bun was checked for `GET` and `POST` only.
- **Certificates.** A chain without a known authority is always `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, and a server's certificate that is an authority itself `DEPTH_ZERO_SELF_SIGNED_CERT`; OpenSSL knows more cases. Codes that Blood's client has and OpenSSL lacks are `CERT_REJECTED`.
- **Preconnect.** Upstream warms connections with `fetch.preconnect`. A request does the same here.
- **DNS.** Every connection asks the system; Bun caches answers for 30 seconds. Addresses are tried in the system's order, 250 ms apart.
- **WebSocket messages** over 128 MiB are refused with code 1009. `next` gives pings and pongs too.
- **`BrowserDownload`** passes a decoded body on, as upstream's `fetch` does.

## What callers rely on

- `packages/ai`: event streams that arrive piece by piece, `timeout: false` with their own watchdogs, `redirect: "error"` and `"manual"` in OAuth and usage requests, retries by error code and text (`isRetryableError`), `retry-after` headers, proxies by provider, form uploads for images and speech, WebSockets for Codex and GitLab, HTTP/2 for Cursor.
- `packages/utils`: range requests with a cap (`ar/source.ts`), resumed browser downloads, `NODE_EXTRA_CA_CERTS`.
- `packages/catalog`: whole answers within a time limit.
- `packages/coding-agent`: redirects by hand with credential rules of its own (web reader, MCP), size caps, form uploads, WebSockets that send while they receive (live voice, collab).

Event streams are parsed by `omb_utils.SseReader`; this package only feeds it.

## Tests

All tests are ours and use loopback only: 49 of them. They cover cancelling and timing out during lookup, connecting, TLS, sending, waiting and reading; truncated bodies; bodies that expand without end; and expired, self-signed, misnamed and unknown certificates.

By hand, `Http.Live` fetched 12 public sites over TLS 1.3 with compressed bodies and redirects (example.com, GitHub, Google, Wikipedia, PyPI, npm, Mozilla, kernel.org, Debian, Let's Encrypt and others). `*.badssl.com`, which speaks TLS 1.2 only, could not be reached.
