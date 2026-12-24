# Parity with upstream

| | |
|---|---|
| Port of | `src/web/{read,http-session,x,response-body}.ts`, `src/web/scrapers`, `src/tools/fetch.ts`, `src/utils/{markit,markit-cache}.ts` of `packages/coding-agent`, omp 19.8.11 |
| Same as upstream | heads, notes and errors of pages; the rules for redirects, cookies and retries; the order of readers |

## Same as upstream, though one might expect otherwise

- No address is refused for being the own machine, a private network or link-local, neither at first nor after a redirect. Upstream has no such rule, and the agent reads local development servers this way.

## Differences

- Errors of a filter (`?q=`) name the address. Upstream writes the JSON to a temporary file and names that.
- A filter gets at most 1 GB for its values. `env` and modules are refused there.
- The place of upstream's process-wide `sharedHttpSession` is the layer `Cookies.Memory`.

## Missing

| What | Needs |
|---|---|
| pages that need a browser: the note says that omb has none yet | a browser package (`web/browse.ts`) |
| GitLab's token from `glab`; tokens from variables work | the package for `utils/gitlab.ts` |

## Tests

| Upstream | Cases | Here |
|---|---|---|
| `test/web/http-session.test.ts` | 13 | `http_session_tests.blood`, `live_tests.blood`; the codings other than gzip are tested in `omb_http` |
| `test/web/x-reader.test.ts` | 1 | `reader_tests.blood` |
| `test/utils/markit-cache.test.ts` | 5 | `reader_tests.blood` |
| `test/tools/fetch-alternates.test.ts` | 4 | `fetch_tests.blood` |
| `test/tools/fetch-binary-dispatch.test.ts` | 10 | `fetch_tests.blood`; HTML in other encodings is tested in `omb_web` |
| `test/tools/fetch-jina-stall.test.ts` | 8 | `fetch_tests.blood` |
| `test/tools/fetch-raw-mode.test.ts` | 12 | 7 in `fetch_tests.blood`. Dropped: four about lines (`:12:raw`, `:11-13,26-28`, tails, artifacts in the same lines) and the note on a repeated read, which belong to `ca_files`; the three about which of two bodies was cut, which replace `HttpSession` and test `omb_web`'s reader |
| `test/tools/fetch-trafilatura.test.ts` | 21 | 16 in `fetch_tests.blood`. Dropped: five that run `glab` (login, renewal, failure, deadline, shared refresh), for the package that will |
| `test/tools/read-pdf-line-range.test.ts` | 2 | the cache in `reader_tests.blood`; lines of a PDF belong to `ca_files` |
