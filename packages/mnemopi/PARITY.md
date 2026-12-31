# omb_mnemopi parity

Upstream `packages/mnemopi` 19.8.11 (`6259f67`), MIT. Every function of upstream's store, recall, consolidation, graph, facts, extraction, MCP server and command line is here, but for what follows.

## Names

| Upstream | Here |
|---|---|
| `Mnemopi`, `BeamMemory` | `Mnemopi`. `forgetWorking` and `updateWorking` are `forget` and `update`, `factRecall` is `recall_facts`, `get...` loses its `get` |
| `EpisodicGraph`, `TripleStore`, `AnnotationStore`, `VeracityConsolidator` | functions on a connection: `add_graph_edge`, `ingest_memory`, `add_triple`, `add_annotation`, `consolidate_fact` and others |
| `BankManager` | functions that take the data directory: `create_bank`, `delete_bank`, `list_banks` |
| `QueryCache` | `QueryCache` in memory, `StoredQueryCache` in a file |
| `withMnemopiRuntimeOptions` | `RuntimeOptions`, passed on instead of an async scope |
| embedding providers, `fetch`, `setLocalModelInitializer`, the host LLM backend, `allowRemote` and the like | the services `Models` and `ModelParts` |
| promises of background work | jobs: `take_job`, `run_job`, `finish_job` |
| `eventEmitter` | `record_events` and `take_events` |

## Missing

- **Local embedding models.** Upstream runs them with `fastembed` on the ONNX runtime. Here that is an operation of `Models`, and `Models.Requests` and `Models.Absent` refuse it by name. The rest is ported: which model a name means, whether its files are cached, moving a damaged file away. Until something provides it, omp's default embedding model does not work here; hosted ones do.
- The functions on a default instance (`remember(..)`, `setBank` and others of `core/memory.ts`), `orchestrateRecall` (`recall_enhanced` makes the same choice), `mmrRerank` with a similarity of the caller, the `wrapper` tier of extraction. Nothing in omp calls them.
- Annotations, triples and a plugin manager that the caller puts into a memory.

## Differences

- An overlapping write of an embedding is decided by the text it was made from, as upstream does. When jobs run only at `flush_extractions`, vectors are made from the texts of that moment, so upstream's request for a text that was replaced meanwhile is not sent.
- A program can say what its secrets are (`without_secrets` of `ModelParts`). They are taken out of the texts for embeddings, facts and the chat endpoint, and out of what an endpoint says of a refusal, before anything is shortened or logged. Upstream sends and logs them as they are.
- The line of the log about a fact that could not be counted does not name its subject. Upstream's does.
- A key source that has more than one key is asked by `omb_ai`'s rules (`AuthRetry`), as upstream's `withAuth` does. For a catalog model a refused key starts the completion over in this package, and the key goes to `omb_ai.Streams` as text.
- Text is UTF-8. A lone surrogate becomes U+FFFD, also where a cut goes through a pair.
- `run_diagnostics` reports `bun_version` as `none`.
- A tool call takes weights that are numbers; upstream also passes on other values.
- A JSON-RPC message that is no object gets no answer. Upstream's server ends on `null`.
- `mnemopi mcp` keeps `--port` and `--host` unused, as upstream does.
- A command that fails in an unforeseen way prints one line and ends with status 1, without a stack.
- Facts that a model has found in a memory are stored only when the memory is still there and says the same. omp also stores those of a memory that was deleted meanwhile, where only clearing the bank removes them.
- `MNEMOPI_MCP_BANK` is read for every call, so `--bank` lasts as long as the process.
- Two processes that open a new bank at the same moment can both want to turn on WAL. SQLite then refuses one of them at once, without its busy timeout. omb tries that one again up to three times (after 100, 200 and 400 ms). Upstream ends with `database is locked`.

## Tests

`oracle/README.md` tells how upstream is recorded.

- Upstream's suite: 439 tests recorded, counting each case of a table. 411 of them are replayed: 2 MB of calls and answers, and all rows of the stores at the end.
- 28 random tests: 6 with 25 texts for each function that reads text, 14 with 45 steps on a store, 8 with 35 steps on a store with embeddings and extraction.
- The same with six other seeds, outside the repository: 167 of 168 agreed. In the other one a score for words was 0.3392 where upstream has 0.3393. Why is not known. Upstream scales and rounds the ranks of SQLite with the same steps, and Bun's SQLite gave the same ranks as another build for 386 rows. To repeat it, record with `ONLY=random RANDOM_SEED=11` (then 12 to 16) and run `scripts/pkg test mnemopi -k random` after each.
- `memory_tests.blood` has what a replay cannot do.
- `requests_tests.blood` sends requests to a server on loopback: retries, other keys, going offline between two attempts, the time limit. A made-up `omb_ai.Streams` answers for catalog models.
- `process_tests.blood`: two processes create one bank and write 60 memories each at the same time, with changes, deletions and vectors; nothing is lost and no write fails. And a commit from outside at every point of a cached recall where the time is read, after which the next recall has to see it.

Not replayed:

| Test | Why |
|---|---|
| "preserves updated embeddings and skips deleted memories when a rebuild commits", "re-embeds an update when the original vector is ..." (2), "invalidates cached ranking exactly once after a vector commits" (2nd case) | act while a request is under way. The first three have tests of their own |
| "rolls back its own transaction when a mid-update error occurs", "does not leak a fact insert when conflict recording fails", "retries a failed fact backfill on the next polyphonic recall" | replace methods; done here with triggers that fail |
| "keeps a completed resume batch when the next batch times out and retries only missing memories" (19.9.1) | a test of its own. omb never had this fault: its jobs run one after another, and each is stored before the next one asks |
| "invalidates an external commit during a cache hit" | replaces a method; done in `process_tests.blood` with a clock that writes |
| "checks remote authorization on every ... request" (2), "recognizes only complete fastembed@3 models", "stdio skips notifications, ...", "drains pending embeddings on ... before closing the bank" (2), "registers the ... tool surface" | tests of their own |
| "drains embeddings before closing a failing MCP handler's bank", "_serialized_write ...", "preserves proactive links in a caller transaction and later write rollback" | take callbacks that the port does not have |
| "uses the configured data directory and reports current counts in text and JSON" | about `memoryStats`, which is part of the `stats` command here |
| "applies singleton operations to the active bank", "switches banks, ...", "honors the gate and overrides: ..." (3), "uses polyphonic recall instead of Beam callbacks when the gate is on", "returns null without a backend", "swallows backend exceptions", "accepts typed-array-backed custom similarity scoring" | about what is missing |
| `embed-session-budget`, `fastembed-runtime`, `local-embedding-padding`, `corrupt-model-retry` | the ONNX runtime |
| `native-vector-parity` | `omb_natives_text` compares these functions |
| `statement-lifetime`, `loop-phase-coverage` | objects of Bun |

## Speed

A bank of 50,000 made-up memories of 12 words, each with a vector of 64 numbers. Processor time in milliseconds, one run each on a busy machine, so differences below a fifth mean little; `--release` here, Bun 1.5.0 there.

| Step | Upstream | Here |
|---|---|---|
| store 50,000 in batches of 1,000, with vectors | 8,080 | 7,322 |
| open | 93 | 94 |
| store 200 one by one | 8,832 | 8,635 |
| 20 recalls by words | 283 | 328 |
| 20 recalls by words and vectors | 415 | 280 |
| 20 enhanced recalls | 374 | 292 |
| change 100 | 1,348 | 1,352 |
| forget 100 | 1,437 | 1,339 |
| 5 times `stats` | 41 | 37 |
| `sleep` | 596 | 528 |

Only the recall by words was slower, within what one run can tell. It is the first recall after opening the bank, which may be the reason; with 2,000 memories it took half of upstream's time. Upstream ran with the stand-in for `pi-natives` written in TypeScript, so the real one may be faster in the two rows with vectors. The sums of the scores agree to within 0.05 of 45; two runs of upstream differ too, because random ids decide among equals. `oracle/bench.ts` and `bench_tests.blood` have the steps.

Not proven: any real provider, a power loss, more than two processes, and requests over TLS from this package.
