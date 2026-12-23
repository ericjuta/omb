# omb_builtins_search

`grep`, `rg`, `fd`, `find`, `xargs` and `flock` as utilities that run inside the shell. Port of six modules of upstream's `crates/builtins`. What differs is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) says how a utility runs. The rows of these six in the table of `omb_builtins`:

```blood
// in `utility`
"fd" => .Some(omb_builtins_search.fd_utility()),
"find" => .Some(omb_builtins_search.find_utility()),
"flock" => .Some(omb_builtins_search.flock_utility()),
"grep" => .Some(omb_builtins_search.grep_utility()),
"rg" => .Some(omb_builtins_search.rg_utility()),
"xargs" => .Some(omb_builtins_search.xargs_utility()),

// in `run`
"fd" => omb_builtins_host.run_utility(u, move inv) { move m, mut host => omb_builtins_search.run_fd(m, mut host) },
"find" => omb_builtins_host.run_utility(u, move inv) { move m, mut host => omb_builtins_search.run_find(m, mut host) },
"flock" => omb_builtins_host.run_rewritten(u, move inv, omb_builtins_search.rewrite_flock) { move m, mut host => omb_builtins_search.run_flock(m, mut host) },
"grep" => omb_builtins_host.run_rewritten(u, move inv, omb_builtins_search.rewrite_grep) { move m, mut host => omb_builtins_search.run_grep(m, mut host) },
"rg" => omb_builtins_host.run_rewritten(u, move inv, omb_builtins_search.rewrite_rg) { move m, mut host => omb_builtins_search.run_rg(m, mut host) },
"xargs" => provide { omb_builtins_search.XargsChecks } {
    omb_builtins_host.run_checked(u, move inv) { move m, mut host => omb_builtins_search.run_xargs(m, mut host) }
},
```

They need these services beside those of the other utilities:

| Service | For |
|---|---|
| `omb_xfs.Io`, `omb_xfs.Context` | walks and searches |
| `omb_pcre2.Pcre2` | `grep -P`, `rg -P` |
| `omb_onig.Onig` | `find -regex` and some globs |
| `omb_builtins_search.LockSys` | `flock` |
| `omb_builtins_host.CommandRunner` | commands of `fd -x`, `find -exec`, `flock`, `rg -z` and `xargs` |

`flock` locks the open file of the shell, not a copy: pass the shell's further descriptors in `Invocation.fds`.

## Parts for others

- `Glob` in `globset.blood`: globs as the crate `globset` reads them.
- `Overrides` in `overrides.blood`: include and exclude globs in the order given.
- `FileTypes` in `file_types.blood`: the types of `rg -t`.

## Tests

```sh
scripts/pkg test builtins_search
scripts/pkg test builtins_search -k "rg answers"
```

`fixtures/TOOL.jsonl` holds what upstream answered. `oracle/prepare.py` builds the program that asks it, and `oracle/cases.py` writes the files; both say how at their top. A test prints the cases that differ. Set `OMB_SEARCH_FIXTURES` when the tests do not start in the root of the repository.
