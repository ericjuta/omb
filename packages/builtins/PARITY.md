# Parity of omb_builtins

Port of `extras.rs`, `basename.rs`, `cat.rs`, `combine.rs`, `dirname.rs`, `errno.rs`, `hostname.rs`, `ifne.rs`, `isutf8.rs`, `nproc.rs`, `printenv.rs`, `sleep.rs`, `sponge.rs`, `tee.rs`, `ts.rs`, `uname.rs`, `which.rs`, `whoami.rs` and `yes.rs` in upstream's `crates/builtins` (omp 19.8.11), for Linux x86_64 and macOS arm64. MIT, as upstream and as the uutils coreutils 0.8.0 most of these files come from.

## Different on purpose

- **`cat -s` keeps the first blank line after a line that came in two parts.** Upstream takes the end of such a line for a blank one and drops the real one after it. That happens between two files when the first has no line end (`a`, then an empty line), and wherever a read ends within a line, so upstream's output depends on how a pipe is filled. GNU `cat` 9.4 keeps the line too. Two of the recorded cases show this, and the test names them.

## Missing

- The table has 63 utilities: the 18 of this package, 27 of `omb_builtins_text`, 6 of `omb_builtins_search`, 3 each of `omb_builtins_clean`, `omb_builtins_files`, `omb_builtins_list` and `omb_builtins_stream`. The others join as their packages are done; until then their names are unknown here, and `run` refuses them with status 127.
- `lacks_option` of `sort` and `uniq` does not know the shell's `_POSIX2_VERSION`, which decides whether `sort +1` and `uniq +5` are old options.

## Tests

The files above hold 147 tests upstream. All are ported, most of them joined by utility, but `test_windows_separators_and_drive` in `dirname.rs`, which is for Windows.

`every recorded command line does what upstream's does` compares status, both outputs and the files left behind with upstream's for 1674 command lines.

Not proven:

- `hostname`, `uname`, `whoami`, `errno -l` and `nproc` without variables answer from the machine. On macOS, `uname` and `hostname` use `uname(2)`, `nproc` uses `sysconf`, and `errno` uses Darwin numbers and descriptions.
- `ts` without `-s` or a fixed format prints the time of the run. Only its form is checked.
- `ifne` ran against a runner of the test, not against the shell.
