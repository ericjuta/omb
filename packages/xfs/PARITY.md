# omb_xfs parity

Port of `crates/xfs` (omp 19.8.11) for Linux and macOS. The PCRE2 matcher of `grep/pcre.rs` is the package `omb_pcre2`, and Rust's `regex` is `omb_regex_rs`. `grep_regex/` follows the crate `grep-regex` 0.1.15 by Andrew Gallant (Unlicense or MIT).

## Missing

Nothing that works on Linux, except what "Behaviour" and "Tests" name below.

The Windows walker and watcher and `fs/wtf8.rs` are not ported.

On macOS the watcher polls. Inotify, FSEvents and kqueue are unavailable. Scans can miss transient changes and report moves as removals and creations, without access, close or queue overflow events.

macOS has no `O_NOATIME`. Only APFS directory stamps are used for the cache there.

## Shape

| Upstream | Here |
|---|---|
| tokio futures; dropping one stops it | plain calls; cancelling the task scope around one stops it |
| `Stop`, `StopOnDrop`, `Stop::scope` | the same, and `Action.Stop` |
| a stream of batches from a walk | a `consume` closure that says whether to go on |
| `Batch::dir`, `walk::Sink` | `walk_with`, whose `settle` gets the directory |
| process-wide caches and environment | the service `Context`, provided once |
| `GrepOptions::engine`, `GrepOptions::compile` | the engine is a parameter; `Engine.compile` |
| `GrepOptions::sink` | `grep_each` with a closure; false is what a closed receiver was |
| `Engine::Rust(..)`, `Engine::Pcre(..)` | `Engine.rust`, `Engine.pcre`, `Engine.is_pcre` |
| `RegexMatcherBuilder` | `MatcherOptions` |
| `exec::ordered` over a stream | `exec.ordered` over a slice, `exec.fed` with a task that finds the items |
| `WalkError` variants | one struct with the path and the error |
| `Clone`, `Drop` | `share`, `release` |
| `Searcher::search_push` with a `Sink` (omp's changed `grep-searcher`) | `grep_searcher.Search`, `push` and `finish` with a closure that gets each `Event` |
| `Watcher::start` with a sink, `Watcher::channel` | `Watcher.next` and `Watcher.wait`, which a task calls |
| `Config::filter`, `Config::descend` | arguments of `Watcher.wait` and `Watcher.start_where` |

## Behaviour

- A walk that is stopped gives what it had, and does not fail.
- A walk with a consumer, a search and the pools of `exec` use at most 8 workers. Blood 0.0.19 does not compile a `fork` in a loop there. omp's default on a machine of up to 8 cores is not more either.
- `Tree` does not read directories ahead. On a warm cache that is faster on omp's own repository (8.5 ms, upstream 14.2 ms; 7.3 ms with its read-ahead off). On a cold cache or a remote filesystem it may be slower; that was not measured.
- A visitor or worker that traps ends the process. Upstream passes the panic on to the caller.
- The refusal of `O_NOATIME` and what is known about the stamps of a directory are remembered for each session, not for the process.
- There is no way around `statx` for kernels before 4.11.
- `HOME` that is not set is not looked up in the password file.
- `FileOpener` opens a provider's files by their paths. Upstream encodes a name that is already percent-encoded a second time.
- A mount point that is not UTF-8 keeps its exact bytes.
- An inverted search of input in pieces with a limit and context after matches can panic upstream (3 of 18,926 random cases). Here it ends normally.
- `grep_searcher` decodes UTF-8 and UTF-16. For another encoding, decode the input first and turn `bom_sniffing` off.
- Polling with `follow_links` enters each directory once for a root, by the first name that leads there, as inotify does. Upstream's tells paths apart by their spelling only, so that two links to a directory above them give up to 2^40 paths. `Watcher.start_until` takes a cancel that also ends a walk through the directories.
- A `Watcher` has no thread. Changes wait in the queue of the kernel while nobody calls `next`, and polling scans only during a call. Upstream always reads, so its batches may be split differently, and it reports an overflow less often when the program is slow.
- `Config` has no `stat_ambiguous` and `file_ids`, which only macOS uses.
- Like upstream, `ovnfs` asks a daemon only below an NFS or SMB mount of it. A `fuse.ovnfs` mount is walked.
- What PCRE2 10.50 changes for searches is in the `PARITY.md` of `omb_pcre2`.

## Tests

205 upstream:

| | Upstream | Here | |
|---|---|---|---|
| `fs`, mounts, roots | 21 | 21 | |
| `fs/wtf8.rs` | 3 | 0 | Windows names |
| `pattern`, `ignore` | 26 | 26 | |
| `walk` | 46 | 41 | see below |
| `exec` | 6 | 3 | the others are about panics |
| `glob` | 16 | 16 | |
| `grep` | 66 | 66 | |
| `grep/pcre.rs` | 7 | 6 | in `omb_pcre2` |
| `ovnfs` | 3 | 3 | with a daemon made for the test, not a real one |
| `watch` | 11 | 11 | |

Of `walk`, one test covers the three about stopping from inside, from around and by dropping. Not ported: a visitor that panics, a walk dropped before it starts or while it lists the root, the closing of its job queue, and the read-ahead of `Tree`.

25 more tests are those of `grep-regex`. Others are for `exec.fed`, the environment, worktrees, `grep_searcher`, stopping a watch or a daemon's search (once the daemon has the request), and the fixtures.

`fixtures/` has answers of omp's own code for random globs, ignore files, selectors and searches. Larger sets were compared and gave no difference:

| | Cases |
|---|---|
| globs | 40,000 |
| ignore files | 60,000 |
| selectors | 40,000 |
| searches in a text | 40,000 |
| searches of input in pieces | 18,923 |

Whole walks of omp's repository, `/usr/lib` and `/usr/share` list the same entries in the same order. Twelve searches of omp's repository and `/usr/share` give the same results byte for byte, with both engines, limits, context and multiline mode.

## Speed

Median times in ms on a shared machine with 8 cores, with a warm cache. The load changed during the runs, so small differences mean nothing.

| | upstream | here |
|---|---|---|
| list omp's repository, 14,030 entries, with details | 5.2 | 5.0 |
| list `/usr/share`, 65,480 entries, with details | 22.1 | 22.4 |
| list `/usr/lib`, 139,017 entries, following links | 45.7 | 61.6 |
| search omp's repository: `needle` | 27 | 23 |
| `\w+Session\w*\(` | 93 | 32 |
| `fn \w+\(`, 45,507 matches with context | 48 | 61 |
| `todo\|fixme`, any case | 44 | 77 |
| `fn (\w+)\(\)(?= ->)`, with PCRE2 | 114 | 159 |
| search `/usr/share`: `license` | 170 | 168 |
