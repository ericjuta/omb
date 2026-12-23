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
| embedding providers, `fetch`, `setLocalModelInitializer`, the host LLM backend, `allowRemote` and the like | the service `Models` |
| promises of background work | jobs: `take_job`, `run_job`, `finish_job` |
| `eventEmitter` | `record_events` and `take_events` |

## Missing

- **Local embedding models.** Upstream runs them with `fastembed` on the ONNX runtime. Here that is an operation of `Models`, and `Models.Absent` refuses it by name. The rest is ported: which model a name means, whether its files are cached, moving a damaged file away. Until something provides it, omp's default embedding model does not work here; hosted ones need only a layer that sends requests.
- **A layer that sends requests.** `Models.Absent` stands in until `omb_ai` can send them.
- The functions on a default instance (`remember(..)`, `setBank` and others of `core/memory.ts`), `orchestrateRecall` (`recall_enhanced` makes the same choice), `mmrRerank` with a similarity of the caller, the `wrapper` tier of extraction. Nothing in omp calls them.
- Annotations, triples and a plugin manager that the caller puts into a memory.

## Differences

- An overlapping write of an embedding is decided by the text it was made from, as upstream does. When jobs run only at `flush_extractions`, vectors are made from the texts of that moment, so upstream's request for a text that was replaced meanwhile is not sent.
- Text is UTF-8. A lone surrogate becomes U+FFFD, also where a cut goes through a pair.
- `run_diagnostics` reports `bun_version` as `none`.
- A tool call takes weights that are numbers; upstream also passes on other values.
- A JSON-RPC message that is no object gets no answer. Upstream's server ends on `null`.
- `mnemopi mcp` keeps `--port` and `--host` unused, as upstream does.
- A command that fails in an unforeseen way prints one line and ends with status 1, without a stack.
- `MNEMOPI_MCP_BANK` is read for every call, so `--bank` lasts as long as the process.

## Tests

`oracle/README.md` tells how upstream is recorded.

- Upstream's suite: 439 tests recorded, counting each case of a table. 411 of them are replayed: 2 MB of calls and answers, and all rows of the stores at the end.
- 28 random tests: 6 with 25 texts for each function that reads text, 14 with 45 steps on a store, 8 with 35 steps on a store with embeddings and extraction.
- The same with six other seeds, outside the repository: 167 of 168 agreed. In the other one a score for words was 0.3392 where upstream has 0.3393. The rank that SQLite gives was most likely off in its last digit, just at a rounding edge; why is not known. To repeat it, record with `ONLY=random RANDOM_SEED=11` (then 12 to 16) and run `scripts/pkg test mnemopi -k random` after each.
- `memory_tests.blood` has what a replay cannot do.

Not replayed:

| Test | Why |
|---|---|
| "preserves updated embeddings and skips deleted memories when a rebuild commits", "re-embeds an update when the original vector is ..." (2), "invalidates cached ranking exactly once after a vector commits" (2nd case) | act while a request is under way. The first three have tests of their own |
| "rolls back its own transaction when a mid-update error occurs", "does not leak a fact insert when conflict recording fails", "retries a failed fact backfill on the next polyphonic recall" | replace methods; done here with triggers that fail |
| "invalidates an external commit during a cache hit" | replaces a method; not tested here |
| "checks remote authorization on every ... request" (2), "recognizes only complete fastembed@3 models", "stdio skips notifications, ...", "drains pending embeddings on ... before closing the bank" (2), "registers the ... tool surface" | tests of their own |
| "drains embeddings before closing a failing MCP handler's bank", "_serialized_write ...", "preserves proactive links in a caller transaction and later write rollback" | take callbacks that the port does not have |
| "uses the configured data directory and reports current counts in text and JSON" | about `memoryStats`, which is part of the `stats` command here |
| "applies singleton operations to the active bank", "switches banks, ...", "honors the gate and overrides: ..." (3), "uses polyphonic recall instead of Beam callbacks when the gate is on", "returns null without a backend", "swallows backend exceptions", "accepts typed-array-backed custom similarity scoring" | about what is missing |
| `embed-session-budget`, `fastembed-runtime`, `local-embedding-padding`, `corrupt-model-retry` | the ONNX runtime |
| `native-vector-parity` | `omb_natives_text` compares these functions |
| `statement-lifetime`, `loop-phase-coverage` | objects of Bun |

Not proven: speed against upstream, a bank larger than a few thousand rows, two processes writing at once, and any real provider.
