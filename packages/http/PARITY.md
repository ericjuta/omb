# omb_http parity

This package has no upstream counterpart: omp gets HTTP from Bun. It matches what Bun 1.5.0 does for the callers in upstream's `packages/utils`, `ai`, `catalog` and `coding-agent` at 19.8.11. The behaviour was recorded by running Bun against scripted servers on loopback; the tests hold the results.

It implements `HttpFetch` and `BrowserDownload` of `omb_utils` (`HttpFetches`, `BrowserDownloads`).

## Missing

- **WebSocket compression** (`permessage-deflate`). Bun offers it; a server may not insist on it.
- **Request bodies that are streams.** Upstream passes one on in the MCP HTTP session only, where the body can also be read first.
- `s3:`, `file:`, `data:` and `blob:` URLs. No caller fetches one.

## Matched

| Behaviour | Notes |
|---|---|
| Request line and headers | Order, case, defaults, sorting and joining as Bun's `fetch`, its `User-Agent: Bun/1.5.0` included, because services see that from omp; or exactly as given, as `node:https` (`HeaderStyle`) |
| URLs | WHATWG parsing, non-ASCII hosts through `omb_idna`, credentials in the URL as `Authorization: Basic` |
| Header checks | Names and values that would break the request are refused with Bun's texts |
| Request bodies | `Content-Length`, `FormData` and `URLSearchParams` byte for byte; an early answer to a long upload is given |
| Response heads | 1xx skipped, lines that end in LF only, 400 headers and heads of 200 KB, values read as Latin-1 |
| Body framing | Length, chunked with extensions and trailers, until close; `Transfer-Encoding` wins; conflicting lengths refused; none for `HEAD`, 204 and 304 |
| Streaming | Each piece as it comes; the server is slowed down by a slow reader |
| Codings | gzip with several members, zlib and bare deflate, brotli, zstd (window up to 128 MiB); flushed parts come out at once; junk after the end is ignored; a coding cut short ends silently; a broken one fails with Bun's codes |
| Cancelling | During lookup, connect, TLS, sending, waiting and reading; the connection is closed |
| Timeouts | Silence (5 minutes, or `timeout: false`), and the signal's own deadline; plus one for the headers alone |
| Redirects | `follow`, `manual`, `error`; method and body as browsers do within an origin; at most 126. On purpose stricter than Bun towards another origin: only the headers listed in `redirect.blood` go along (`Accept`, `User-Agent` and the like; Bun drops `Authorization`, `Cookie`, `Host` and `Proxy-Authorization` and sends the rest), none that a user configured for a server, and a request with a body, or other than `GET` and `HEAD`, ends with an error that names the new origin. The way back brings nothing back. From `http` to `https` on the same host, both at the usual port, counts as the same origin; the other way does not |
| Reuse | Up to 64 unused connections for 5 minutes; a `GET` that finds its connection closed is sent again, a `POST` is not |
| Proxies | `http_proxy`, `https_proxy`, `all_proxy`, `no_proxy` in either case, or one for each request; whole URLs for `http:`, tunnels for `https:`; proxies behind TLS; `Basic` credentials |
| TLS | 1.2 and 1.3 by OpenSSL; chain, dates, purpose and host name; authorities of the system, of `NODE_EXTRA_CA_CERTS` and of the request; client certificates; choice of ciphers. `packages/openssl/PARITY.md` has the details |
| Errors | `ECONNREFUSED`, `ECONNRESET`, `ENOTFOUND`, `EAI_AGAIN`, certificate codes, `TimeoutError`, `AbortError` and the rest of `ErrorKind`, with Bun's texts |
| HTTP/2 | What Cursor's `node:http2` client needs: duplex bodies, trailers, `h2` by ALPN or without TLS, Node's error codes and texts, `h2 is not supported` for a server without it. One request for each connection. Compared with a `node:http2` server and two public ones |
| WebSocket | Handshake bytes, subprotocols, proxies, headers of an accepted and a refused upgrade, ping and pong, close codes, error texts |

## Differences

- An error names the server and the path of an address. Bun's `.. fetching "<address>"` and `WebSocket connection to '<address>' failed` have the whole of it, also a password and a key in the query. A key that is part of the path is still shown.
- **Only the public internet.** A request with `public_only` goes to no address of this machine or of a local network, whatever name leads there: the addresses that were looked up are judged, and the connection goes to those. So with each redirect. Behind a proxy only the name can be judged. Bun has nothing like it.
- **Limits.** A caller can cap a body in decompressed bytes. Bun has no such option; upstream counts by hand.
- **Response heads** over 4 MB are refused.
- **Methods.** A method that is not a token is refused; Bun sends `GET` instead.
- **Sending again** after a closed connection is for `GET`, `HEAD` and `OPTIONS`. Bun was checked for `GET` and `POST` only.
- **The handshake** is OpenSSL's and looks like it. omp imitates Claude Code's and Node's in places; omb does not.
- **Client certificates** are not shown to another origin after a redirect. Bun keeps them.
- **Messages** of failed handshakes also have the cause, and unusable settings a message of their own.
- **Preconnect.** Upstream warms connections with `fetch.preconnect`. A request does the same here.
- **DNS.** Every connection asks the system; Bun caches answers for 30 seconds. Addresses are tried in the system's order, 250 ms apart. The system may go on with a lookup after its request was given up; more than 64 at once fail with `EAI_AGAIN`.
- **WebSocket messages** over 128 MiB are refused with code 1009. `next` gives pings and pongs too.
- **`BrowserDownload`** passes a decoded body on, as upstream's `fetch` does.

## What callers rely on

- `packages/ai`: event streams that arrive piece by piece, `timeout: false` with their own watchdogs, `redirect: "error"` and `"manual"` in OAuth and usage requests, retries by error code and text (`isRetryableError`), `retry-after` headers, proxies by provider, form uploads for images and speech, WebSockets for Codex and GitLab, HTTP/2 for Cursor.
- `packages/utils`: range requests with a cap (`ar/source.ts`), resumed browser downloads, `NODE_EXTRA_CA_CERTS`.
- `packages/catalog`: whole answers within a time limit.
- `packages/coding-agent`: redirects by hand with credential rules of its own (web reader, MCP), size caps, form uploads, WebSockets that send while they receive (live voice, collab).

Event streams are parsed by `omb_utils.SseReader`; this package only feeds it.

## Tests

All tests are ours and use loopback only: 54 of them. They cover cancelling and timing out during lookup, connecting, TLS, sending, waiting and reading; truncated bodies; bodies that expand without end; and refused certificates. The servers in them speak TLS by Blood's own implementation or by OpenSSL, so the client is tested against both. All pass under AddressSanitizer, once the memory that Blood's thread pool keeps for good and the log of the test server are left out.
