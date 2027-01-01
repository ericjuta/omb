# Parity with upstream

| | |
|---|---|
| Port of | `src/web/{read,http-session,x,response-body}.ts`, `src/web/scrapers`, `src/tools/fetch.ts`, `src/utils/{markit,markit-cache}.ts`, `src/web/search` and `src/mcp/json-rpc.ts` of `packages/coding-agent`, omp 19.9.1. The searches were recorded with 19.8.11, and `src/web/search` has changed since only by what stands below |
| Same as upstream | heads, notes and errors of pages; the rules for redirects, cookies and retries; the order of readers; for searches the requests, results, texts and errors of the recorded cases |

## Same as upstream, though one might expect otherwise

- No address is refused for being the own machine, a private network or link-local, neither at first nor after a redirect. Upstream has no such rule, and the agent reads local development servers this way.

## Differences

- On purpose: a redirect to another origin takes along only harmless headers such as `Accept` and `User-Agent`. omp drops `Authorization`, `Cookie`, `Host`, `Proxy-Authorization` and `Referer` and sends the rest.
- On purpose: a login of SearXNG goes only with the address that it was set with. The user's goes only to the address in the user's own settings. A project's goes only to the address that the project names, and that address counts only after the user's yes. Until the yes, the user's address is in use with the user's login, and the project's login is not sent. omp sends whatever login is set to whatever address is set.
- `run_jq` counts lines over whole results: a run that stops has its last result complete, unless it met the limit of 5 MB.
- Errors of a filter (`?q=`) name the address. Upstream writes the JSON to a temporary file and names that.
- A filter gets at most 1 GB for its values, and each text it makes of one has to fit in there too: `tojson` of a small value that holds the same array many times over ends in an error. `env` and modules are refused there.
- Of what a filter writes to standard error only the last megabytes are kept, and of one text there its two ends of 512 KB. Of a longer text the report counts too few bytes as left out.
- The place of upstream's process-wide `sharedHttpSession` is the layer `Cookies.Memory`.

Searches:

- Where an answer has a member of the wrong type and JavaScript would throw a `TypeError`, the member mostly counts as absent.
- A negative or fractional code in an answer stays in the message and is not stored as a status.
- Names of routes in `only` go before those in `order` for OpenRouter, whatever their order in the settings.
- A key of a Codex login is renewed by the rules for keys, which ask at most twice.
- `public` waits for engines that it stopped before it returns.
- Text cut in the middle of an emoji loses the whole emoji; upstream keeps half of it.
- Answers of MCP servers have a limit of 50 MB.
- An excerpt that the result has cut stands whole in one file of the session, and the result names its lines (`local://<id>.log:<from>-<to>:raw`). Known secrets are placeholders there. No page is fetched for it. `omb search` has no session, so it saves nothing.
- At the cost limit (`session.maxCost`, `--max-cost`) only engines to which no key goes are asked (a SearXNG or Firecrawl of your own too), and once omb ends none. Reading a page through Parallel, Firecrawl or Jina does not ask the limit, as in omp: omb does not know what a page costs. omp asks all of them at the limit too, and what a search costs counts there only once the session is opened again.
- With `models.offline` no page is read through Parallel, Firecrawl or Jina: its address goes to nobody but its own server. omp still asks them.
- A login of Perplexity that a key given for the run hides is not found, and a Stencil account that was refused lately still counts as available for Parallel until the search itself skips it. Both need `ModelAuth.peek` and `accounts`, which `ca_models` does not have yet.

## Missing

| What | Needs |
|---|---|
| pages that need a browser: the note says that omb has none yet | a browser package (`web/browse.ts`) |
| GitLab's token from `glab`; tokens from variables work | the package for `utils/gitlab.ts` |
| Google, Ecosia and Mojeek when they answer with a check for robots: the search goes on with the next engine | a browser package |
| search engines of extensions (`getProviderWebSearch`) | `ca_exthost` |
| the passages of long excerpts that omp shows in sessions of its Spotlight experiment (19.9.1) | that experiment, which omb does not have |
| a video behind an address for models that see videos; recordings are loaded for models that hear, and both for `:transcript` | models that get a video as one, see `ca_files` |
| fees for each search, as in upstream, are not in the price | |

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
| `test/{epub,pptx,xlsx}-converter.test.ts` | 3, 1, 3 | in `omb_documents` |
| `test/pdf-converter.test.ts` | 2 | in `omb_pdf_media` |
| `test/mcp-json-rpc.test.ts` | 8 | `search_keyless_tests.blood`; that a stream is let go is seen by its time limit |
| `test/web/search/query.test.ts`, `query-pipeline.test.ts` | 11, 8 | `oracle/queries.json`, `oracle/cases/engine.jsonl` |
| `test/web/search/default-chain.test.ts` | 13 | `oracle/cases/engine.jsonl` |
| `test/web/search/abort-and-timeout.test.ts` | 13 | `oracle/cases/engine.jsonl` and `search_replay_tests.blood`; the two that look at `AbortSignal` objects became searches that a time limit ends |
| `test/web/search/tool-provider-override.test.ts` | 11 | `oracle/cases/engine.jsonl`, `search_replay_tests.blood` |
| `test/web/search/full-excerpts.test.ts` (19.9.1) | 4 | `excerpts_tests.blood`. Dropped: another directory behind `local://` than that of the session, which only a program around omp can set. That sources outside of the query's `site:` are not saved follows from the replayed searches: they are gone before |
| `test/web/search/extension-provider-search.test.ts`, `spotlight-passages.test.ts` (19.9.1) | 2, 7 | not ported: about what is missing |
| `test/web/search/read-limited-text.test.ts` | 3 | `search_keyed_tests.blood` |
| `test/tools/web-search-browser-headers.test.ts` | 1 | `search_scraped_tests.blood` |
| `test/tools/web-search-{kagi,kimi,sofya,tavily}.test.ts`, `test/web/search/{tavily,ollama}.test.ts` | 9, 4, 12, 4, 6, 8 | `search_keyed_tests.blood`. Stored logins of Kimi are given as keys for the run; the limit of Kagi is a server that stalls |
| `test/tools/web-search-{exa,firecrawl,keenable,parallel,tinyfish}.test.ts` | 18, 11, 11, 13, 8 | `search_keyless_tests.blood`. `fetchExaTools` is not used by a search and not ported; the queue of two Exa searches is tested as two in a row |
| `test/tools/web-search-{duckduckgo,mojeek,public,searxng}.test.ts`, `test/web/search/{duckduckgo,hackernews}.test.ts` | 3, 4, 6, 9, 2, 6 | `search_scraped_tests.blood`. Dropped: that Mojeek never looks for a key, a spy on an object |
| `test/tools/web-search-codex.test.ts`, `test/web/search/{codex-broker,openai,openrouter,anthropic}.test.ts` | 17, 1, 9, 5, 16 | `search_models_tests.blood`. Two of Anthropic about the shape of a Claude Code login became tests that it is refused; dropped: spies on `AgentStorage.open` and `oauth.access` |
| `test/tools/web-search-{gemini,xai}.test.ts`, `test/web/search/{perplexity,xai,zai}.test.ts` | 13, 19, 22, 6, 2 | `search_grounded_tests.blood`. Dropped: two of Gemini about members that no caller sets; the parts of `XAI_BASE_URL` for chat and pictures, which belong to those packages |

## Recorded searches

`oracle/search.ts` runs upstream's search with a scripted `fetch`, a fixed clock and random numbers of 0, for every line of `oracle/cases/*.jsonl` and `oracle/queries.json`. It writes `search.jsonl`, `queries.jsonl` and `tool.json` to the directory in its argument; copy them to `fixtures/`. Run it from this package's `oracle/` in an environment that has only `PATH`, `HOME` and the XDG directories, all in a scratch directory, with upstream's `node_modules` in reach, and with `bun --no-install`: when a package is missing, Bun otherwise downloads the published one, which may be of another version. Requests that go out together (`public`, `hackernews`, and the two to Hacker News in the engine's case for its site) are compared without their order.
