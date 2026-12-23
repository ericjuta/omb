# omb_xfs

Walks, globs, searches in contents, ignore files and file watching for omb, over the filesystems of `omb_vfs`. It gives the same results in the same order as omp's `crates/xfs`. `PARITY.md` lists what differs.

| Namespace | What it has |
|---|---|
| `omb_xfs.walk` | `collect`, `walk`, `ordered`: parallel walks. `Tree`: one entry at a time |
| `omb_xfs.glob` | `glob` and `Selector`, the path globs of omp's tools |
| `omb_xfs.grep` | `grep`, `grep_each` for files and `search` for a text; `Engine` for patterns |
| `omb_xfs.grep_regex` | Rust regex patterns for line searches, with the options `rg` and `grep` need |
| `omb_xfs.grep_searcher` | `Search`: a search of input that comes in pieces, for `rg` and `grep` in a pipe |
| `omb_xfs.watch` | `Watcher`: tells when files change |
| `omb_xfs.exec` | `ordered`, `adaptive`, `fed`: a pool of workers with output in order |
| `omb_xfs.pattern`, `omb_xfs.ignore` | single globs, and `.gitignore` rules |
| `omb_xfs.fs` | `Fs`, `Session`, `File`: opening, listing and reading |

## Use

In `package.blood`:

```blood
ffi: Ffi {}
deps: [Dep { name: "omb_xfs", allow_ffi: true }, Dep { name: "omb_vfs", allow_ffi: true }, Dep { name: "omb_pcre2", allow_ffi: true }]
```

Provide these once, in `main` or in a test. A test of a package can use `omb_vfs.testing.MemFs()` for `omb_vfs.FileSystem.None`.

```blood
let env: std.sys.EnvMap = std.sys.Env.snapshot()
provide {
    std.sys.Host, omb_vfs.Machine, std.tasks.PoolTasks, omb_vfs.FileSystem.None, omb_vfs.ChangeSink.None, omb_pcre2.Pcre2,
    omb_xfs.Context.Live(omb_xfs.Settings { env })
} { .. }
```

Functions then ask for `needs { omb_xfs.Io, omb_xfs.Context }`, and searches in contents for `omb_pcre2.Pcre2` as well.

### Files

```blood
let fs = omb_xfs.fs.Fs.native()
defer omb_xfs.fs.Fs.release(move fs)
let found: Vec<omb_xfs.glob.GlobMatch> = omb_xfs.glob.glob(fs, root, omb_xfs.glob.GlobOptions { pattern: "*.rs", recursive: true, sort_by_mtime: true })?
```

`Fs.new(vfs, root)` takes any `omb_vfs.Fs` and picks the quick way when `root` is on the host.

### Contents

```blood
let engine = omb_xfs.grep.Engine.compile("impl\\s+\\w+ for", false, false)?
defer omb_xfs.grep.Engine.release(move engine)
let r: omb_xfs.grep.GrepResult = omb_xfs.grep.grep(fs, root, engine, omb_xfs.grep.GrepOptions { glob: .Some("*.rs"), before: 1, after: 1, max_count: .Some(100) })?
for m in r.matches { std.os.print("${m.path}:${m.line}: ${m.text}\n")? }
```

`grep_each` hands results to a closure file by file. The closure says whether to go on.

### Walks

```blood
let all: omb_xfs.walk.Collection = omb_xfs.walk.collect(fs, root, omb_xfs.walk.Options { gitignore: true, skip_git: true }, true, { mut w, path, mut facts =>
    if facts.file_type == .Dir && is_boring(path) { .SkipDir } else { .Continue }
})?
for i in 0..all.len() { std.os.print("${all.get(i).path_lossy()}\n")? }
```

The filter runs on several workers at once. `walk` gives what its visitor pushes to a consumer in batches. `Tree` suits tools whose output or decisions depend on the order.

### Input in pieces

```blood
let engine = omb_xfs.grep.Engine.compile("todo", true, false)?
defer omb_xfs.grep.Engine.release(move engine)
let memory = engine.memory()
defer omb_xfs.grep.Memory.release(move memory)
let search: omb_xfs.grep_searcher.Search = omb_xfs.grep_searcher.Search.new(engine, omb_xfs.grep_searcher.Options { after: 1 })
while next_piece() is .Some(piece) {
    if !search.push(engine, mut memory, piece, { event => show(event) })? { break }
}
search.finish(engine, mut memory, { event => show(event) })?
```

The closure gets a `Matched`, a `Context` line or another event as soon as its lines are complete, and says whether to go on. `push` gives false when the search needs no more input.

### Watching

Provide `omb_xfs.watch.Inotify` too, and ask for `needs { omb_xfs.watch.Watching }`.

```blood
let w = omb_xfs.watch.Watcher.start(omb_xfs.watch.Config { roots: [omb_xfs.watch.Root.recursive("/repo/src")], latency: std.time.millis(50) })?
defer omb_xfs.watch.Watcher.release(move w)
while w.next()? is .Some(batch) {
    for i in 0..batch.len() { std.os.print("${batch.get(i).flags} ${std.path.OsPath.from_bytes(batch.get(i).path).to_str_lossy()}\n")? }
}
```

A program with other things to do runs this in a task of its own. Cancelling the scope of that task ends the waiting, and so does the `std.sys.Waker` from `w.stopper()`. `Watcher.wait` takes a time limit, a filter for events and one for directories.

## Good to know

- Paths are bytes. Paths of results are relative to the root, with `/` between parts.
- What is opened ends with `release` or `close`; the compiler insists on it.
- A walk or search ends early when the task scope around it is cancelled, or when a closure says so.
- `Options.cache` keeps listings in the `Context`, and checks each against its directory before use.
- `Engine` is meant to be shared between tasks. Each task takes its own `Engine.memory()`.

## Tests and fixtures

`fixtures/` holds what omp's own code answers for random input. `oracle/` is the Rust program that wrote it, and can also run whole walks and searches to compare. With a link `upstream` in it to a checkout of omp:

```sh
cargo run --release -- search 3 1500 ../fixtures/search.txt
cargo run --release -- select 3 500 ../fixtures/select.txt
cargo run --release -- feed 3 1200 ../fixtures/feed.txt
```
