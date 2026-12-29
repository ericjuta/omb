# omb_builtins_files

The in-process utilities that make, change, move and remove files: `chmod`, `cp`, `dd`, `df`, `du`, `ln`, `mkdir`, `mktemp`, `mv`, `readlink`, `realpath`, `rm`, `rmdir`, `stat`, `touch` and `truncate`.

A utility is a file with its name: `<name>_utility()` gives its name and options, and `run_<name>(matches, mut host)` runs it and answers the status. `omb_builtins` runs them with `omb_builtins_host.run_utility`. `chmod`, `mktemp`, `rm` and `stat` need `run_rewritten` and their `rewrite_<name>`, because clap would read some of their words wrongly. `realpath` needs `run_checked` below `provide { RealpathChecks }`. `table_tests.blood` has the call for each.

- Each file names the bundle its `run_` needs, such as `Changing`, `Copying`, `Looking` or `Blocks`. A program provides `TreeDirs.Live` and what `omb_iso.Kernel` needs beside the services of `omb_builtins_host`.
- `rm` walks trees of the machine through open directories and never through paths, so a directory or link that is exchanged meanwhile is not followed. It keeps about 16 descriptors.
- `cp` and `rm` keep their own stack: a deep tree costs memory and does not end the process.
- `mv` between file systems uses the copy of `cp` (`MoveCopier`) and removes the source only if all of it was copied.

The tests work in `$TMPDIR` (or `/tmp`). On Linux the side directory is in `/dev/shm`, which has to be another file system. On macOS both directories are temporary siblings. Tests that require a second writable file system are separate from ordinary file operations. No test may remove a root for real: the refusals are asked with `-i` and without an answer.
