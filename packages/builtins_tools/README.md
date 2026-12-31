# omb_builtins_tools

`free`, `shuf`, `split` and `xxd` as utilities that run inside the shell. Upstream has none of them. They follow procps-ng 4.0.4, GNU coreutils 9.4 and xxd 2023-10-25: options, names, messages and statuses. What differs, and what is left to the programs on `PATH`, is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) explains how a utility runs. The rows in `omb_builtins` are in `../builtins/extras_tools.blood`.

| File | What is in it |
|---|---|
| `free.blood` | `/proc/meminfo` as a table |
| `shuf.blood` | the draw, the lines to draw from |
| `split.blood` | the options of `split`, `rewrite_split` for `-30`, the names and the files |
| `split_run.blood` | the ways to cut |
| `xxd.blood` | the options of `xxd`, `rewrite_xxd` for its one-dash words, the dumps |
| `xxd_revert.blood` | `xxd -r` |
| `common.blood` | numbers, opening an input, messages |

## Rules

- No command writes to the file it reads. `shuf -o` is the exception that is meant: it has read all by then.
- `split`, `xxd` and `shuf -n` do not grow with the input. `shuf` without `-n` holds all lines, and `split -n` puts what comes from a pipe into a temporary file.
- Random numbers come from the system, and a number below `n` is drawn without a preference for small ones.
