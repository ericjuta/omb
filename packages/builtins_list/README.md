# omb_builtins_list

`date`, `ls` and `sort` as utilities that run inside the shell. Port of those files of upstream's `crates/builtins`. What differs is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) says how a utility runs. The rows in the table of `omb_builtins`:

```blood
// in `utility`
"date" => .Some(omb_builtins_list.date_utility()),
"ls" => .Some(omb_builtins_list.ls_utility()),
"sort" => .Some(omb_builtins_list.sort_utility()),

// in `run`; `version` is the shell's `_POSIX2_VERSION`
"date" => omb_builtins_host.run_rewritten(move u, move inv, { argv => .Ok(omb_builtins_list.rewrite_date(argv)) }) { move m, mut host => omb_builtins_list.run_date(m, mut host) },
"ls" => omb_builtins_host.run_rewritten(move u, move inv, { argv => .Ok(omb_builtins_list.rewrite_ls(argv)) }) { move m, mut host => omb_builtins_list.run_ls(m, mut host) },
"sort" => {
    let old = omb_builtins_list.old_sort_keys(inv.argv, version)
    omb_builtins_host.run_rewritten(move u, move inv, { argv => omb_builtins_list.rewrite_sort(argv, version) }) { move m, mut host => omb_builtins_list.run_sort(m, old, mut host) }
},
```

They need the services of `DateNeeds`, `LsNeeds` and `SortNeeds`. `omb_builtins`' `uptime` also uses `ClockSys` for the clock that counts from boot and for `getloadavg`. `date --set` sets the clock of the machine if the process may do that: never test it with a date.

## Where things are

| File | What is in it |
|---|---|
| `date.blood` | the sources of dates and the messages |
| `date_format.blood` | flags and widths such as `%_10m` |
| `date_bsd.blood` | `-v`, `-j -f`, and `-I` without `=` |
| `ls.blood` | the walk over operands and directories |
| `ls_config.blood` | what options and environment ask for |
| `ls_entry.blood` | one file, and the order of files |
| `ls_show.blood` | names, long lines, columns |
| `ls_colors.blood` | the colours of names |
| `sort.blood` | options, files, temporary directory |
| `sort_keys.blood` | keys, fields and the order of two lines |
| `sort_numbers.blood` | numbers of `-n`, `-h` and `-g`, and months |
| `sort_engine.blood` | sorting in memory, temporary files, merging, `-c` |
| `sort_memory.blood` | how much memory a round may take |
| `sort_debug.blood` | `--debug` |

## Oracle

`fixtures/TOOL.jsonl` holds what upstream answered. The program that asks it is the one of [omb_builtins](../builtins/README.md); `oracle/cases.py` writes the cases and joins the answers, and says how at its top.
