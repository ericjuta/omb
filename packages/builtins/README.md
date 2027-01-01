# omb_builtins

Every utility that runs inside the shell, by its name. `NAMES` lists them. Those of [omb_builtins_clean](../builtins_clean/README.md), [omb_builtins_files](../builtins_files/README.md), [omb_builtins_file](../builtins_file/README.md), [omb_builtins_list](../builtins_list/README.md), [omb_builtins_pack](../builtins_pack/README.md), [omb_builtins_rsync](../builtins_rsync/README.md), [omb_builtins_search](../builtins_search/README.md), [omb_builtins_stream](../builtins_stream/README.md), [omb_builtins_text](../builtins_text/README.md) and [omb_builtins_tools](../builtins_tools/README.md) are joined here, and the small ones are in this package: `basename`, `cat`, `combine`, `dirname`, `errno`, `hostname`, `id`, `ifne`, `isutf8`, `nproc`, `printenv`, `sleep`, `sponge`, `tee`, `ts`, `uname`, `uptime`, `which`, `whoami`, `yes`. Port of `extras.rs` and those files of upstream's `crates/builtins`. What differs is in [PARITY.md](PARITY.md).

## Run one

```blood
if omb_builtins.utility(name) is .Some(u) && !omb_builtins.lacks_option(name, words) {
    let inv = omb_builtins_host.Invocation.new(words, cwd, omb_vfs.Fs.native(), move stdio)
    let status = omb_builtins.run(move inv)
}
```

`words` holds the name first, as bytes. `run` blocks, so call it on a task of its own; `inv.with_cancel` ends it early.

- `utility(name)` tells what a utility is. With `runs_commands` it needs `inv.commands`, with `is_process` it is a process builtin.
- `lacks_option` tells that the words ask for an option only the program of that name on `PATH` may have. Run that program then.
- `run` answers 127 for a name that is none here.
- Call `std.sys.Process.ignore_sigpipe()` once at the start of the program. Otherwise a reader that goes away ends it.

## Add a utility

Write it as [omb_builtins_host](../builtins_host/README.md) shows. Then add its name to `NAMES` and its two rows: to `extras.blood` for one of this package, else to the file of its package (`extras_clean.blood`, `extras_files.blood`, `extras_list.blood`, `extras_pack.blood`, `extras_search.blood`, `extras_stream.blood`, `extras_text.blood`, `extras_tools.blood`). A utility that rewrites its arguments has a third row in `rewritten`.

`run` needs the services of `Extras`. `omb_xfs.Context` among them wants settings: give it an empty environment, as the tests do, because a utility never reads the environment of the process.

## Oracle

`fixtures/utilities.jsonl` holds 1674 command lines and what upstream's own utilities did with them. To record it again, set the program up with `oracle/prepare.py`, which says how to build it, then:

```sh
python3 oracle/cases.py cases > cases.jsonl
scripts/offline ORACLE_SCRATCH=SCRATCH HOME=SCRATCH/home small-oracle < cases.jsonl > answers.jsonl
python3 oracle/cases.py join cases.jsonl answers.jsonl FIXTURES
```

`oracle/main.rs` says how to start `small-oracle`: with `scripts/offline`, and a `HOME` in a scratch directory. It ends at once otherwise. The same run records `dates.jsonl` for `omb_builtins_host`.

### Replay against installed Bash

Build the standalone dispatcher from a private package workspace. Then run the replay with a built `omb`:

```sh
export OMB_WS=$(mktemp -d)
scripts/pkg check builtins
cp packages/builtins/oracle/replay.blood.in "$OMB_WS/builtins/packages/builtins/replay.blood"
(cd "$OMB_WS/builtins" && "$HOME/.cache/omb/blood" build omb_builtins.replay.main --dev -o "$OMB_WS/dispatch")
scripts/offline python3 packages/builtins/oracle/replay.py /path/to/omb "$OMB_WS/dispatch" "$OMB_WS/report.json"
```

The harness puts test dispatchers on omb's `PATH` only. It checks that every case reaches its dispatcher. Bash uses `/usr/bin:/bin`. The JSON report contains both results, including any differences. It does not change how the shipping shell resolves commands.

Use `--gate` to fail the replay if a case with a system comparator differs. The dispatcher preserves raw argument bytes. Its utility API uses a text environment, so it refuses non-UTF-8 environment entries instead of replacing bytes.
