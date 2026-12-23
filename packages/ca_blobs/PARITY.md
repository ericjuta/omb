# omb_ca_blobs parity

Slice B8 of upstream `packages/coding-agent` at 19.8.11. So far only what sessions need: `src/session/blob-store.ts`.

## Differences

- Data that is not valid base64 is decoded as Node's `Buffer` does it: other characters are skipped, and decoding ends at the first `=`.
- A session's code gets `std.sys.IoError` where upstream throws.
- There is no cache of data that was read.

## Missing

- `noteBlobSourceFile` and `terminalBlobFiles`: they serve the images of the terminal interface.
- `lazyImageDataSync`: it serves the pictures of `snapcompact`.
- The rest of the slice: the broker that uploads images, provider files, image and audio budgets, sharing, export.

## Upstream's tests

| File | Tests | Ported | Left out |
|---|---|---|---|
| `session/blob-store` | 5 | 3 | the two tests of `terminalBlobFiles` |
| `session/blob-store-ref-validation` | 3 | 3 | |
| the other 28 files | 226 | 0 | they test parts of the slice that are missing |

Beyond them the tests make each file operation of a write fail in turn, and let two tasks store the same data at once.
