# omb_builtins_files

The in-process utilities that make, change, move and remove files. So far `rm`, `cp` and `mv`; `PARITY.md` lists the others.

A utility is a file with its name: `<name>_utility()` gives its name and options, and `run_<name>(matches, mut host)` runs it and answers the status. `omb_builtins` runs them with `omb_builtins_host.run_utility`, and `rm` with `run_rewritten` and `rewrite_rm`, because `--no-preserve-root` has to be written out.

- `rm` needs the bundle `Changing`, `cp` and `mv` need `Copying`. A program provides `TreeDirs.Live` and what `omb_iso.Kernel` needs beside the services of `omb_builtins_host`.
- `rm` walks trees of the machine through open directories and never through paths, so a directory or link that is exchanged meanwhile is not followed. It keeps about 16 descriptors.
- `cp` and `rm` keep their own stack: a deep tree costs memory and does not end the process.
- `mv` between file systems uses the copy of `cp` (`MoveCopier`) and removes the source only if all of it was copied.

The tests work in `$TMPDIR` (or `/tmp`) and in `/dev/shm`, which has to be another file system. No test may remove a root for real: the refusals are asked with `-i` and without an answer.
