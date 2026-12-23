# omb_xfs

Walks, globs, searches in contents and ignore files for omb, over the filesystems of `omb_vfs`. It gives the same results in the same order as omp's `crates/xfs`. `PARITY.md` lists what differs and what is still missing.

| Namespace | What it has |
|---|---|
| `omb_xfs.walk` | `collect`, `walk`, `ordered`: parallel walks. `Tree`: one entry at a time |
| `omb_xfs.glob` | `glob` and `Selector`, the path globs of omp's tools |
| `omb_xfs.grep` | `grep`, `grep_each` for files and `search` for a text; `Engine` for patterns |
| `omb_xfs.grep_regex` | Rust regex patterns for line searches, with the options `rg` and `grep` need |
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
for m in r.matches { print("${m.path}:${m.line}: ${m.text}") }
```

`grep_each` hands results to a closure file by file. The closure says whether to go on.

### Walks

```blood
let all: omb_xfs.walk.Collection = omb_xfs.walk.collect(fs, root, omb_xfs.walk.Options { gitignore: true, skip_git: true }, true, { mut w, path, mut facts =>
    if facts.file_type == .Dir && is_boring(path) { .SkipDir } else { .Continue }
})?
for i in 0..all.len() { print(all.get(i).path_lossy()) }
```

The filter runs on several workers at once. `walk` gives what its visitor pushes to a consumer in batches. `Tree` suits tools whose output or decisions depend on the order.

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
```
