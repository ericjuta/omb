# omb_http

The HTTP client of omb. It behaves as Bun's `fetch` and `WebSocket` do for omp: the same bytes on the wire, the same limits, and errors with the same names, codes and texts, which omp's retry rules read. `PARITY.md` lists what matches and what is missing.

```blood
fn model_list(key: str, signal: omb_utils.Signal) -> str needs { omb_http.Http } fails { omb_http.FetchError } {
    let headers = omb_http.Headers.of([("Authorization", "Bearer $key")])
    let r = omb_http.Http.send(omb_http.Request { url: "https://api.example.com/v1/models", headers }, signal)?
    r.into_text(signal, 4_000_000)?
}
```

Provide the layers once, at the program's root, and let every task share them: `Http.Live` keeps the open connections. The C services (`Native`) go in a `provide` of their own, outside the layers that use them.

```blood
provide { std.tasks.PoolTasks, omb_utils.Env.Of(environment), omb_openssl.Native, omb_http.Native } {
    provide { omb_http.Tls.Live, omb_http.Resolver.Live } {
        provide { omb_http.Http.Live, omb_http.Http2.Live, omb_http.WebSockets.Live } {
            provide { omb_http.HttpFetches, omb_http.BrowserDownloads } { run() }
        }
    }
}
```

- `Response` is linear. Read it to its end with `into_text` or `into_bytes`, or `close` it. Both take a limit, which counts decompressed bytes.
- `chunk` gives the next bytes. Nothing is read ahead, so a slow reader slows the server down.
- For server-sent events, give `omb_utils.SseReader` the closure `{ => r.read(signal)? }`.
- For retries, `attempt` is the `send` of `omb_utils.fetch_with_retry`, and `peek_text` its `body_text`.
- A limit on a whole request is the signal's: `signal.within(ms)`. `idle_timeout_ms` limits silence (5 minutes unless set), `head_timeout_ms` the wait for the headers.
- `header_style: .Exact` writes headers as given, as `node:https` does. The other style is `fetch`'s.
- `FetchError.kind` tells errors apart. `FetchError.info` turns one into the `ErrorInfo` of `omb_utils`' retry rules.
- In tests, write a layer of `Http` that gives `Response.of` or `Response.streaming`.

`Http2` is for the one provider that needs HTTP/2 (Cursor): a request on a connection of its own, whose body can go on while the response comes in. `fetch` stays with HTTP/1.1, as Bun's does.

`WebSockets` and `Http2` have one receiver and any number of senders for each connection. A signal that fires during `next` leaves the connection open.

Use it from another package:

```blood
deps: [Dep { name: "omb_http", allow_ffi: true, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }]
ffi: Ffi {}
```

A program that provides the layers also needs `Dep { name: "omb_openssl", allow_ffi: true }`.

## Redirects

`Request.redirect` is `.Follow` unless a request says otherwise. Another origin then gets only harmless headers, and a request with a body, or other than `GET` and `HEAD`, ends with an error that names the new origin for the settings. No sender has to name its secrets; only headers that a user configured are named, in `user_headers`, so that a harmless name does not take them along. Who follows redirects by hand, with `.Manual`, asks `next_hop` for the next request.

## TLS

TLS is the OpenSSL 3 of the system (`omb_openssl`), 1.2 and 1.3. `Tls.Live` is the only layer of TLS there is: Blood's own client, which is unaudited, is not part of this package, so a program cannot provide it by mistake. Without OpenSSL on the system, secure requests fail with a message that asks for it. Nothing takes its place.

- `Request.tls` has more authorities, a client certificate and ciphers. There is no way to skip the check of the server.
- A client certificate is not shown to a proxy or, after a redirect, to another origin. Requests with different settings never share a connection.
- To tell the user at the start of a program, ask `omb_openssl.missing()`.

## C sources

`shim.c` decodes brotli and deflate, and looks up host names on a thread of its own, so that a request can be cancelled meanwhile. A lookup that was given up goes on until the system answers; at most 64 run at once, and one more fails with `EAI_AGAIN`. The two directories hold unmodified files of the releases, decoders only:

| | Downloaded | SHA-256 | Licence |
|---|---|---|---|
| `brotli-1.2.0/` | <https://github.com/google/brotli>, tag `v1.2.0` | `816c96e8e8f193b40151dad7e8ff37b1221d019dbcb9c35cd3fadbfe6477dfec` | MIT (`LICENSE`) |
| `zlib-1.4/` | <https://zlib.net/fossils/zlib-1.4.tar.gz> | `02dd159783677a749c04adbdd02b55b8a2bcc7e054f51b76b549199a916ad584`, as zlib.net publishes it | zlib (`LICENSE`) |

`-DZ_PREFIX` puts `z_` before zlib's names, so that another copy of zlib in the same program does not clash.
