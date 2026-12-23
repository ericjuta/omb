# Oracle of the stats server

Runs the stats server of oh-my-pi 19.8.11 over made-up sessions and records what it stores and answers. The tests of the Blood port compare with `../fixtures/api/`.

## Running it

Never run it with your own home directory: upstream code opens the databases it finds there. Start it from outside with a clean environment; it refuses otherwise.

```sh
S=$(mktemp -d)
env -i PATH="$PATH" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h \
  OMP=<oh-my-pi checkout> bun packages/stats/oracle/record.ts
```

It needs Bun 1.5.0 and no installed packages. Add names to make only some recordings: `main live failing judge broker empty hosts legacy zone`. Two runs write the same bytes.

- `record.ts` writes the sessions, copies upstream's packages to a new directory under the system's temporary directory, and starts each recording as a process of its own. Each has a clean environment, a new home directory and a time zone.
- `clock.ts` is loaded first in every process and worker. It ends the process unless `os.homedir()` is the scratch home, stops the clock, and makes `Math.random` repeat.
- `scenario.ts` holds the recordings. Before anything opens a database, it checks that the sessions, `stats.db` and `agent.db` are in the scratch home.
- `sessions.ts` and `state.ts` make the input, `legacy.ts` the old databases, `http.ts` sends requests over a plain socket.
- `upstream.ts` copies upstream and stands in for the native addon (a file lock within the process, nothing else) and for `ws`. It fills `embedded-client.generated.txt` with the files of `client/`, as released builds do. No other upstream code is changed.

Everything in `answers/`, `tables/`, `legacy/` and `state/` is packed with gzip: `answers/gain.jsonl` below is the file `answers/gain.jsonl.gz`.

## Input: `../fixtures/api/`

| File | What it holds |
|---|---|
| `files.json` | `files`: every session file in the order of its birth, with its mtime in nanoseconds. `changes`: what happens before the second sync. |
| `sessions/` | The session tree before the first sync. |
| `changes/` | For each change with content, the bytes to append, or the whole new file. |
| `state/agent.sql` | `usage_history` of `agent.db`. |
| `state/snapcompact-savings.jsonl` | Goes beside `stats.db`. Holds `<ROOT>`. |
| `state/judge.json` | What the scripted judge answers. |
| `state/broker.json` | What the scripted auth broker answers, by script. |
| `client/` | The page that is served. |

To lay out the tree, create the files one after the other, each with a later birth time than the last: a sync reads files in that order within an age group. Then set the mtimes. Changes:

- `append` adds to the file, `overwrite` writes the same inode anew, `replace` renames a new file over the old one, `create` makes a file, `touch` only sets the mtime, `delete` removes the file.

The clock of the first sync is 1793910030250 (2026-11-05T20:20:30.250Z), that of the second an hour later. The zone is `America/New_York`, whose clocks changed on 2026-11-01. Sessions are synced with one worker, because with more the ids of rows depend on which worker is first.

## Recordings: `../fixtures/api/`

`answers/*.jsonl` has an answer on each line: `request`, `now` (the clock), `status`, `reason`, `headers`, `body`. A request has `path` and `query` (encode each value with `encodeURIComponent` after putting the real root in), or `target`, sent as it is.

| File | What it holds |
|---|---|
| `versions.json` | Versions of SQLite, Bun, ICU and Unicode. |
| `schema.jsonl` | `sqlite_master` of a new `stats.db`. |
| `sync.jsonl` | For each sync its result, the number of requests, the rollups that wait, and every progress event. |
| `sync-empty.jsonl` | The same for a home without sessions. |
| `summary.txt`, `summary-empty.txt` | What `omp stats --summary` prints, without colors. |
| `tables/first-sync.jsonl` | Every table after the first sync. |
| `tables/first-rollup.jsonl` | The rollup tables after `refreshRollups`. |
| `tables/second-sync.jsonl`, `tables/second-rollup.jsonl` | The same after the changes. The first leaves out the rollup tables, except the marks. |
| `tables/empty.jsonl` | Every table of a new database. |
| `tables/verdicts.jsonl` | `frustration_verdicts` after the judge's runs, sorted. |
| `answers/overview.jsonl` | `/api/stats`, `/api/stats/overview`, for no range and every range. |
| `answers/models.jsonl` | `/api/stats/model-dashboard`, `/models`, `/costs`, for the same. |
| `answers/folders.jsonl` | `/api/stats/folders`, `/timeseries`, for the same. |
| `answers/tools.jsonl`, `answers/errors.jsonl`, `answers/frustration.jsonl` | `/api/stats/tools`, `/errors`, `/frustration`, for the same. |
| `answers/providers.jsonl` | `/api/stats/providers`, and `/provider-windows` for ranges and providers. |
| `answers/gain.jsonl` | `/api/stats/gain` for ranges and projects. |
| `answers/spotlight.jsonl` | `/api/stats/spotlight` for ranges and agents, `/api/stats/spotlight/session`. |
| `answers/sessions.jsonl`, `answers/traces.jsonl` | `/api/sessions`; `/api/session/trace` of 13 files. |
| `answers/parameters.jsonl` | Wrong and missing parameters, `/api/stats/recent`, `/api/request/<id>`, `/api/session/entry`, `If-None-Match`, methods, the action header, `/api/close`, files of the page. |
| `answers/first-before-rollup.jsonl`, `answers/second-before-rollup.jsonl` | Answers between a sync and its rollup: with 159 hours waiting, which are missing, and with 16, which are read directly. |
| `answers/second.jsonl` | Every endpoint after the second sync, without a range and for `7d`. |
| `answers/live.jsonl` | `/api/status`, `/api/sync`, `/api/events`. `events` is the number of events read before the connection was closed. |
| `answers/failing.jsonl` | Syncs that fail because of one line, and `/api/status` after that. |
| `answers/judge.jsonl` | `/api/frustration/*` with judges that cannot be had, hang, always fail, and answer by `state/judge.json`. The other recordings have no judge. |
| `answers/broker.jsonl` | `/api/stats/provider-windows` with the scripted broker, and what the broker was asked. The other recordings have no broker. |
| `answers/empty.jsonl` | Every endpoint without sessions. |
| `answers/hosts.jsonl` | The guard on `Host`, with `OMP_STATS_ALLOWED_HOSTS` set as in `scenario.ts`. `<PORT>` is the port of the server. |
| `answers/zone-*.jsonl` | Endpoints with days and hours in `Asia/Kolkata`, half an hour off, and `America/Santiago`, where 2026-09-06 has no midnight. Without the sessions of `--repo--`. |
| `legacy/base.sql` | A database over the files that `BASE_FILES` in `legacy.ts` matches. |
| `legacy/<name>.sql` | An older database: whole for `first-release`, `caps-words`, `yelling-sentences` and `no-credits`, else statements to run on `base.sql`. |
| `legacy/<name>.jsonl` | What became of it: the tables that changed when it was opened, schema entries that differ from `schema.jsonl`, the result of a sync, the tables that changed by that, and the overview. |

Tables are written as a line with `table`, `columns` and the number of rows, then a line for each row. The first value of a row names the SQLite type of each value by its first letter (`i`nteger, `r`eal, `t`ext, `n`ull). Rows are in rowid order, those of tables without rowids in key order. The order of rows in `meta` has no meaning.

## What is replaced

- `<ROOT>`: the home directory. Sessions are in `<ROOT>/.omp/agent/sessions`.
- `<INO>`, `<BIRTH>`: `ino` and `birthtimeMs` in `parser_state`. In `legacy/base.sql`, put in those of the row's file, else the sync takes every file for a new one.
- `<STACK>`: a JavaScript stack trace in an error.
- `<PORT>`: in requests only.
- Headers `date`, `connection`, `content-length`, `transfer-encoding` and `keep-alive` are left out. A `content-length` was checked against the body.
- `cut`, on answers of Spotlight over 1 MB: points of `share` before `from` are left out of `body`. `points` is their number, `bytes` and `sha256` are of the whole body with `<ROOT>` in it.

mtimes are not replaced: they are set, so ETags are the same everywhere.

## Not recorded

- Syncs with several workers, because of the ids.
- The progress events of `/api/events`, which depend on time. Of a sync only its first and last state are recorded.
- Ranges that are names every JavaScript object has, such as `constructor`: upstream answers those with status 500.
- Hosts that do not parse as a URL, such as `1.2.3.4.5`: Bun answers those itself.
- Which process may take over a port (`port-conflict.ts`).
- The page from `dist/client`, which only a checkout serves.

`sides.ts` records usage windows, project paths and frustration rows for `../sides_oracle_tests.blood`. It opens no database. Start it the same way:

```sh
S=$(mktemp -d)
env -i PATH="$PATH" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h TZ=UTC \
  OMP=<oh-my-pi checkout> bun packages/stats/oracle/sides.ts > packages/stats/fixtures/sides/cases.jsonl
```

`parser.ts` runs the transcript parser over made-up transcripts, with damaged entries and cut anywhere, for `../parser_oracle_tests.blood`. It opens no database. Start it the same way; the numbers are the seed, the transcripts and the user messages:

```sh
S=$(mktemp -d)
env -i PATH="$PATH" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h TZ=UTC \
  OMP=<oh-my-pi checkout> bun packages/stats/oracle/parser.ts $S 3 40 150 > packages/stats/fixtures/parser/cases.jsonl
```

`spotlight.ts` records dashboards for `../spotlight_aggregator_tests.blood` and `../spotlight_measures_tests.blood`: those that upstream's own Spotlight tests ask for, and those of made-up tables. It opens databases, and checks first that they are in the scratch home. Start it the same way:

```sh
S=$(mktemp -d)
env -i PATH="$PATH" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h TZ=UTC \
  OMP=<oh-my-pi checkout> bun packages/stats/oracle/spotlight.ts
```

`random.json.gz` and `reruns.json.gz` come out the same each time. `upstream-tests.json.gz` holds the times of the run, because upstream's tests use the clock.

`db.ts` stores made-up parse results through upstream's database code and records every table and every query of `rollup.ts`, for `../db_oracle_tests.blood`. It opens databases, and checks first that they are in the scratch home. `$S` must be under the temporary directory. Start it the same way; the arguments are where to write, the time zone, the first seed, how many seeds, and the size:

```sh
S=$(mktemp -d)
env -i PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h TZ=UTC \
  OMP=<oh-my-pi checkout> bun packages/stats/oracle/db.ts packages/stats/fixtures/db America/New_York 1 1 1
```

A larger recording (size 4) in another directory is replayed with `OMB_STATS_DB_ORACLE=<directory>`. `--bench <file>` writes about 100,000 requests and prints how long upstream takes to store them.
