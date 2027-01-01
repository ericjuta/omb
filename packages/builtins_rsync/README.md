# omb_builtins_rsync

`rsync` between directories of one machine, as a utility that runs inside the shell. It follows rsync 3.5.1: which files are copied and deleted, modes and times, messages and statuses. There is no protocol. It runs only where `PATH` has no `rsync`. Other machines, and every option that is not in the table, are refused before anything is read or written. [PARITY.md](PARITY.md) has the differences.

[omb_builtins_host](../builtins_host/README.md) explains how a utility runs. The row in `omb_builtins` is in `../builtins/extras_tools.blood`.

| Options | |
|---|---|
| What is kept | `-a -r -l -p -t -g -o -D -H -d -R -x -m -O`, `--devices`, `--specials`, and the `--no-` forms |
| What is told | `-v` once, `-i`, `-n`, `-q`, `-h`, `--stats` |
| Which files | `-u -c -I --size-only --existing --ignore-existing --max-size --min-size --exclude --include --exclude-from --include-from` |
| Deleting | `--delete --delete-before --delete-during --delete-after --max-delete --remove-source-files` |
| Others | `--mkpath`; without effect: `-z -W -s --partial` |

| File | What is in it |
|---|---|
| `options.blood` | the command line |
| `rules.blood`, `wildmatch.blood` | what is excluded |
| `list.blood` | reading the sources |
| `target.blood` | the target as open directories |
| `receive.blood` | what is made and copied |
| `remove.blood` | what is deleted |
| `output.blood` | names, numbers, the letters of `-i` |
| `rsync.blood` | whether it is for `PATH`, the target, the end |

## Rules

- All sources are read before anything is written. After an error in one of them nothing is deleted.
- A file is written under a hidden name beside its place, and gets its name when its bytes, mode and time are complete. An error or a cancel leaves the old file.
- Everything in the target is reached from its open directory, step by step and never through a link (`target.blood`). So nothing outside can be written, changed or deleted, also when a link takes the place of a directory during the run. A link in the place of a directory is replaced. Only the target itself may be named by a link.
- When a source directory is the target, is in it, or has it inside, nothing is done.
- With `--remove-source-files` a source goes only when its copy stands under its name and is another file, and when it has not changed since the list was made.
- The memory of a copy is 256 KiB. The list has every name.
