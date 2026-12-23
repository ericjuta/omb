# omb_stats

Usage statistics over session transcripts, and the local dashboard that shows them. Port of upstream `packages/stats` 19.8.11; `PARITY.md` lists the differences.

## How it works

1. **Transcripts**: every session is a JSONL file. `parser.blood` turns the new part of one into rows: requests, user messages, tool calls, approvals, compactions and Spotlight results.
2. **Database**: `sync.blood` stores those rows in `stats.db`, with the offset to go on from. omp uses the same file, so tables, stored states and migrations are upstream's.
3. **Sums**: triggers mark each hour that changed. `rollup.blood` keeps sums by hour and answers every range from them.
4. **Dashboard**: `server.blood` serves a JSON API and the page, on loopback addresses only. `live.blood` syncs in the background and tells open pages when something changed.

The page is upstream's own JavaScript, built into `client/dist` and embedded through `client_data.blood`. See `client/README.md`.

## Using it

Open the database once, and give the connection to each call. A `Database` must be closed.

```blood
let db = omb_stats.open_stats_db()?
defer db.close()
let _ = omb_stats.sync_all_sessions(db, omb_stats.SyncOptions {}, .None, { _ => () })?
omb_stats.refresh_rollups(db)?
let week = omb_stats.get_dashboard_stats(db, .Some("7d"))?
```

- Another task or request opens its own connection with `connect_stats_db()`. Readers do not wait for the sync.
- `omb_wire.encode(week)` gives the JSON of the API.
- Whoever moves or deletes transcripts holds `acquire_stats_sync_lock(path)` meanwhile.
- `read_daily_activity()` reads the database without writing or waiting. It is for the activity map of `/usage`.

## Files

| File | What it has |
|---|---|
| `parser`, `session_files`, `raw_json`, `spotlight_ingest`, `sloppy_history`, `user_metrics`, `side_channels` | reading transcripts |
| `schema`, `db`, `db_ingest`, `chunked_insert`, `pricing` | the database and what requests cost |
| `rollup`, `time_range`, `dashboards`, `summary` | sums, queries, the pages' answers, `omb stats --summary` |
| `sync`, `live`, `server`, `http_server`, `port_conflict` | keeping up to date and serving |
| `trace` | the span tree of a session |
| `spotlight_aggregator`, `spotlight_measures`, `spotlight_bootstrap` | the Spotlight dashboard |
| `gain_aggregator`, `usage_windows`, `frustration`, `frustration_db`, `frustration_questions` | gain, limit windows, the frustration judge |
| `types`, `shared_types` | rows, and the JSON of the API |

## Tests and oracles

The fixtures come from upstream's real code. `oracle/README.md` says how to record them again, and why every run needs a scratch home directory.
