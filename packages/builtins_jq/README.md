# omb_builtins_jq

`jq` as a utility that runs inside the shell: jq 1.8.2's command line, its inputs, its output and its statuses. Port of upstream's `crates/builtins/src/jq.rs`. The language itself is [omb_jaq](../jaq/README.md). What differs is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) says how a utility runs. The row in the table of `omb_builtins` is in `../builtins/extras_jq.blood`:

```blood
inv.argv = omb_builtins_jq.rewrite_jq(inv.argv)
omb_builtins_host.run_utility(move u, move inv) { move m, mut host => omb_builtins_jq.run_jq(m, mut host) }
```

jq reads its arguments itself, in order, as jq's `main` does: `rewrite_jq` puts a `--` first, so that clap hands every word through, and `omb_builtins.lacks_option` rewrites them the same way. The utility needs `JqNeeds`. The program provides `omb_jaq.CMath` and `omb_onig.Onig` where it starts, as `omb` does in `main.blood`.

## Where things are

| File | What is in it |
|---|---|
| `jq.blood` | the utility, the run of a program (`real_main`, `process`, the bound variables), the output, and the two layers of `omb_jaq`: `Host.Jq` (inputs, environment, standard error, time zone, cancellation) and `Modules.Jq` |
| `jq_cli.blood` | the command line, option by option |
| `jq_read.blood` | the inputs: standard input read as values are asked for, or the operands as one stream, in jq's chunks |
| `jq_session.blood` | what a run shares with its filter, and the linker: library directories, `~/`, `$ORIGIN`, `modulemeta` |
| `jq_suite.blood` | `--run-tests` |
| `jq_help.blood` | `jq --help` |

`omb_jaq`'s `dump.blood` writes values as jq's `jv_dump_term`: the layouts, `-S`, `-a` and the colors of `JQ_COLORS`.

## What it reaches

A program reads the operands, `--rawfile`, `--slurpfile` and `-f` files, the modules and data files it imports, and `~/.jq` of the shell's `HOME`, all through the shell's file system and resolved against the shell's working directory. It reads the shell's exported environment (`env`, `$ENV`). It writes to standard output and standard error only. It starts no program and opens no connection.
