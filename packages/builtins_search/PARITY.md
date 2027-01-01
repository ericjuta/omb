# omb_builtins_search parity

Port of `grep.rs`, `rg.rs`, `fd.rs`, `fd/exec.rs`, `find.rs`, `xargs.rs` and `flock.rs` of `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11) for Linux and macOS.

`find` and `xargs` follow uutils findutils 0.8.0 ([LICENSE-uutils](LICENSE-uutils)). The globs, the overrides and the file types follow the crates `globset` 0.4.22 and `ignore` 0.4.35 ([LICENSE-ripgrep](LICENSE-ripgrep)), the times of `find -printf` the crate `chrono` ([LICENSE-chrono](LICENSE-chrono)). `flock` is written from the manual page of util-linux and from what the program and upstream's tests say; nobody read the code of either. Its help text is that of util-linux's `flock.c`, which is under the MIT licence ([LICENSE-flock](LICENSE-flock)).

## Behaviour

- Commands (`fd -x`, `find -exec`, `xargs`, `flock`, the programs of `rg -z`) run through `CommandRunner`, which the shell provides.
- `grep` and `rg` show what they find in a named file while they search it, and end at the size that the file had when they opened it. Lines that something appends meanwhile are not searched, also when it is the output itself (`rg x f | tee -a f`). Upstream reads to the end and prints after that. Standard input is read to its end, as GNU grep does.
- `rg` searches whatever is named and is no directory: also a pipe (`rg x <(command)`), a FIFO and a device, as ripgrep 15 does. Upstream passes over them without a word. Below a directory both search regular files only.
- `rg --files-without-match` ends with status 1 when it has listed a file and with 0 when it has not, as upstream does. ripgrep 15 does it the other way round.
- `rg -z` searches compressed files one after the other. `--line-buffered` and `rg -z` use one worker.
- `rg -E` with an encoding of more than one byte for a character decodes the input at once, up to 256 MiB. Upstream does it in pieces.
- `find -printf` with a width above 65,535 refuses the format. Upstream panics and reports an internal error.
- `find -regex` that passes the limit of the engine does not match. Upstream panics.
- The place in an error message about a `-P` pattern is mostly one larger, because of PCRE2 10.50. The tests leave it out.
- `flock` asks for a lock that somebody holds again after 1 to 20 ms, so that it can be cancelled.
- macOS rejects `flock` on an anonymous pipe with `ENOTSUP`. The command reports the error and exits with status 65.
- `flock` on a file of a provider, which has no descriptor, fails with status 65.

## Tests

APFS rejects non-UTF-8 file names. On macOS the four affected entries use their printable names; the file contents remain byte-for-byte the same.

`fixtures/` holds what upstream answered, recorded by `oracle/`, for these cases:

| | Cases |
|---|---|
| `grep` | 1,961 |
| `rg` | 2,253 |
| `fd` | 573 |
| `find` | 1,005 |
| `flock` | 1,189 |
| `xargs` | 607 |

Those named after a function are the cases of upstream's test of that name; `find` has those of its `-newermt` and `-daystart` tests under one name each. Upstream's own tests:

| | Upstream | Fixtures | Blood tests | Dropped |
|---|---|---|---|---|
| `grep` | 62 | 58 | 3 | 1 |
| `rg` | 46 | 46 | 0 | 0 |
| `fd` | 9 | 8 | 1 | 0 |
| `find` | 33 | 27 | 5 | 1 |
| `flock` | 24 | 12 | 12 | 0 |
| `xargs` | 36 | 26 | 9 | 1 |

Dropped:

- `grep`: `path_separator_rewrites_the_native_separator_on_windows` is for Windows.
- `find`: `display_root_keeps_non_utf8_name_bytes` tests a helper that is not here; the case `piece_matching_agrees_with_the_regex` has such a name.
- `xargs`: `failing_builtin_yields_123` needs the `cd` of the shell.

The three tests of a limiter that asks the next one are one here, because one struct holds all limits. The five tests in `crates/shell/tests/flock.rs` need the shell.
