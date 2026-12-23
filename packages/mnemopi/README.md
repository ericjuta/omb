# omb_mnemopi

The memory engine of omp: it keeps what an agent learns in an SQLite file and finds it again by words, by vectors, by age and by weight. A port of upstream `packages/mnemopi` at 19.8.11 (`6259f67`). `PARITY.md` says what differs.

```blood
let m = Mnemopi.open("/work/memory.db", MemoryOptions { session_id: "bank-a" })?
defer m.close()
let id = m.remember("The deploy host is alpha-7", RememberOptions { source: .Some("user"), importance: .Some(0.8) })?
for r in m.recall_enhanced("where do we deploy", 5)? { log.info("${r.score} ${r.content}") }
m.flush_extractions()
```

`Mnemopi` is upstream's `Mnemopi` and `BeamMemory` in one. It owns its connection and must be closed.

| To | Call |
|---|---|
| open | `Mnemopi.open(path)`, `open_bank(name)`, `on(connection, path)`; `into_db` gives the connection back |
| store | `remember`, `remember_batch`, `update`, `forget`, `invalidate`, `get`, `context` |
| find | `recall`, `recall_enhanced` (synonyms, intent, variety, cache, polyphonic), `recall_facts`, `polyphonic_recall`; `format_context` for a prompt |
| tidy up | `sleep`, `sleep_all_sessions`, `degrade_episodic`, `health`, `consolidation_log` |
| look inside | `stats`, `working_stats`, `episodic_stats`, `memoria_stats`, `polyphonic_stats`, `run_diagnostics` |
| move data | `export`, `import_from` |
| serve | `run_mcp_server`, `handle_tool_call`, `run_cli` |

## Work in the background

Upstream embeds texts and extracts facts in the background of its event loop. Here that work waits as jobs, because only one task may use a connection:

```blood
while m.take_job() is .Some(job) {
    let result = run_job(job)   // asks the model; may run in another task
    m.finish_job(result)        // writes; on the task that owns the memory
}
```

`flush_extractions` does all of it at once. A job that is never run loses nothing: the next open finds memories without a vector.

## What the program provides

- `Models` sends requests, runs providers and completions, and decides what is allowed.
  - `Models.Requests` sends them: to endpoints for embeddings and chat with `omb_http`, to catalog models with `omb_ai.Streams` (`omb_ai_stream.ProviderStreams`). It takes the program's own part from `ModelParts`: sources of keys, whether a request is allowed now, providers and completions of its own. `ModelParts.Plain` adds nothing.
  - `Models.Absent` refuses all of it: recall then works by words alone, and facts come from patterns.
- `State.Live` holds what upstream keeps in module variables: the cache of embedded queries, the defaults of `configure_recall_features`, counts of extractions. One for the process.
- `omb_utils.Env`, `Os`, `Dirs`, `LoopPhases` and `logger.Logger`.

`RuntimeOptions` carries the choices for models; what is `.None` comes from the `MNEMOPI_*` variables.

## Tests

`suite_tests.blood` replays upstream's own test suite: `oracle/suite.ts` runs it on upstream's code, writes down every call a test makes, every answer and what each store holds at the end, and the replay does the same calls here and compares. `random.jsonl.gz` is made the same way from random work. `oracle/README.md` tells how to record again.
