# omb_stats parity

Ports upstream `packages/stats` (`@oh-my-pi/omp-stats`) at 19.9.1. Fixtures were recorded with Bun 1.5.0 (SQLite 3.54.1).

## Shape

| upstream | omb_stats |
|---|---|
| one module-wide connection, `initDb`, `closeDb` | every function takes the connection; `open_stats_db()` once, `connect_stats_db()` for each other user |
| `syncAllSessions({ onProgress, workers, files })` | `sync_all_sessions(db, options, stop, on_progress)`; `on_progress` cannot end the sync, `stop` can |
| `withStatsSyncLock(path, fn)` | `acquire_stats_sync_lock(path)` and `release` |
| `sync-worker.ts`, `spotlight-worker.ts`, their smoke tests | nothing: parsing runs in the task pool, the Spotlight dashboard on its own connection |
| `StatsLive`, the view caches, the close handler, the active servers | services with layers |
| `setStatsJudgeProvider` | the service `StatsJudge` |
| the client built on demand, or from an archive in the binary | `client_data.blood`, made by `client/build` |

## Missing

- **Judge**: `omb_ai` has no judge client yet. `StatsJudge.None` says that there is none, and the page shows what it shows in upstream's standalone program. The run itself (rate limits, retries, cost, cancel) is ported and tested with a scripted judge.
- **Auth broker**: `AuthBrokerClient` is not ported. Limit windows come from `agent.db`. With a broker in the settings, `UsageBroker.WithoutClient` logs what is missing, and upstream's own fallback reads `agent.db`.

## Differences on purpose

- **Loopback only.** The server refuses to listen on any other address. Upstream allows `--host 0.0.0.0`.
- **Stopping an old dashboard** needs more proof than upstream asks for: one process must hold every listening socket of the port, it must belong to this user, and `stats` must be a whole argument of its command. A pidfd holds it while its facts are read again. A newer dashboard is never stopped.
- **Limits of the server**: 64 connections at a time, 48 of them event streams (one more gets 503), 16 KiB of head, 100 headers, 64 KiB of body, 10 s for a request. Chunked request bodies and unusual methods get 501. A malformed `Host` gets 400.
- **An open page that falls 256 events behind** is disconnected and connects again.
- **The last server that stops** also ends a sync and a judge run. A Spotlight build that has begun runs to its end first.
- **Order of a sync.** Transcripts are stored in the order they were found, also when several are parsed at once. Upstream stores whichever worker ends first, so its row ids depend on timing.
- **Reading `agent.db`** creates no `-wal` or `-shm` file beside it.
- A failed write of verdicts ends a judge run. Upstream asks and pays for the same texts again.
- Agent types that neither program writes count as `main`.
- The dashboard looks at the transcripts of the last day every second while a page is open, as in omp. With more than 2000 of them omb looks less often (5000: every 2.5 seconds), so that it takes about one percent of a processor at most.

## Differences of the language

- Half of a surrogate pair, where a text is cut inside an emoji, becomes U+FFFD. It counts as 1 character in `args_chars`, where upstream counts its escape as 6.
- Fields of a wrong type are stored as an SQLite column would convert them. Arrays and objects count as missing; upstream fails the sync when it binds one.
- `range=constructor` and other names of JavaScript's `Object` mean 24 hours. Upstream answers 500.
- JSON nested deeper than 1,000 levels is skipped.
- A relative sessions directory starts at `/`.
- A `model` in a transcript that is no text becomes a label of the trace. Upstream fails the trace.
- Sessions with equal times are listed by name, projects of the gain page by bytes.
- Lookups of an entry pass over lines that are no objects.

Only Linux is ported. macOS's serial sync and Windows paths of processes are left out.

## Upstream tests

Ported with their module: agent-type, ai-credits, behavior-backfill, dashboard-schema-migration, db-cost, db-open-lock, db-range, errors-range, fork-dedup, frustration, gain-aggregator, incremental-tail, live-external-writes, live-full-sync-schedule, live-watcher, local-day-buckets, parser-large-session (20,000 lines instead of 700,000), parser-malformed-entries, parser-model-usage, priority-premium-requests, provider-stats, reply-links, rollup, server-embedded-client, server-host-guard, server-port-conflict, side-channels, spotlight, spotlight-measures, stats-cli, sync-serial, tool-approvals, tool-stats, trace-builder, trace-etag, user-metrics.

Dropped:

| Test | Reason |
|---|---|
| client-number-format, client-range, client-view-models, model-color-consistency, trace-lane-axes, trace-scale | they test the page's JavaScript, which is upstream's own, byte for byte |
| the cases of sync-serial and incremental-tail about `Worker` and `Bun.file().bytes()` | there are no workers |
| embedded-client-archive | it tests upstream's build script; `client_data_tests` checks the embedded files |
| the bind to `0.0.0.0` in server-port-conflict | that address is refused |
| the case that replaces `Bun.JSONL.parseChunk` | there is no such function; lines of 3 MB are tested instead |
| the cases of sync-serial for macOS | another platform |
| three server cases of spotlight ("off the server thread" and the worker's end) | there is no worker; the server's own tests cover one build at a time and the stop |

## Compared with upstream's real code

Every comparison is byte for byte, with times, paths and ids replaced where `oracle/README.md` says so. The committed samples run with the tests; the larger runs were made once.

| What | Committed | Larger run |
|---|---|---|
| tables after two syncs, and about 600 answers of the server to made-up sessions, in three time zones, with a scripted judge and broker | all of it | |
| 22 databases of older versions, before and after opening | all of it | |
| parsing random transcripts, whole and in parts | a sample | 4,600 transcripts, 10,000 user messages |
| storing random batches, and every query over the sums | 1,475 answers | 269,477 answers |
| traces of random session trees | 73 cases | 3,000 trees, 1,500 snapshots, 197 lists |
| the Spotlight dashboard over random tables | 120 answers | 408 answers, 18.7 MB |
| limit windows, project lists, model rows of the judge | 780 cases | |
| the page | the bytes of upstream's own build | loaded once in Chromium with all 12 views and no errors |

Storing 85,404 requests took 10.7 s, and 14.2 to 14.5 s in upstream, on a busy host. A Spotlight dashboard over 194 MB took 5.5 to 26 s, and 16.5 to 27 s in upstream.

Not compared: the order in which Bun writes response headers, progress events between the first and the last of a sync, and a real judge, broker or older dashboard.

- The page takes `route` beside the token behind the `#`, the part of the dashboard to begin with. `/trace` uses it.
- Unlike omp, `omb stats` binds only to `127.0.0.1` and requires a random token in API request headers and single-use tickets for the event stream.
