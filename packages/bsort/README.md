# omb_bsort

Sorts lines in memory: `sort_lines(data, order, workers)`, then `next` and `piece` give the sorted text in pieces of up to 512 KiB. `omb_builtins_list` is its only user. Its `sort` keeps the command line, the reading, the memory limit, the temporary files and the merging, and hands a filled buffer to this package when the order is one that both have.

The engine is that of Blood's own program `apps/bsort`, at 0.0.28 (`c3b7430d145e`), under its MIT licence (`LICENSE-blood`). It is copied because Blood offers `bsort` as a program and not as a library.

| File | From | Changes |
|---|---|---|
| `key.blood`, `compare.blood`, `general.blood`, `radix.blood`, `radix/` | the same names | the namespace |
| `types.blood` | the same name | without the types of the command line; `Options` has only what the engine reads |
| `gather.blood` | the parts of `engine.blood` that copy sorted records into a buffer | the namespace |
| `lib.blood` | written for omb | |

Left out are `main`, `cli`, `io`, `external` and the rest of `engine`: files, temporary files, output and the command line.

With a new Blood, compare the copied files with its `apps/bsort` and take over what was mended there.

`lib.blood` offers only the orders that were compared with those of `omb_builtins_list`: text as bytes with `-b`, `-d`, `-f` and `-i`, and `-n`. Months, versions, `-g`, `-h` and `-R` are in the copied files, but GNU's rules there differ from omp's.
