# Parity of omb_builtins

Port of `extras.rs`, `basename.rs`, `cat.rs`, `combine.rs`, `dirname.rs`, `errno.rs`, `hostname.rs`, `ifne.rs`, `isutf8.rs`, `nproc.rs`, `printenv.rs`, `sleep.rs`, `sponge.rs`, `tee.rs`, `ts.rs`, `uname.rs`, `which.rs`, `whoami.rs` and `yes.rs` in upstream's `crates/builtins` (omp 19.8.11), for Linux x86_64. MIT, as upstream and as the uutils coreutils 0.8.0 most of these files come from.

## Different on purpose

- **`cat` refuses a nonempty input that is also its redirected output.** Like GNU `cat`, it checks both opened files, including hard-link aliases. It accepts the empty file after output redirection truncates it. The upstream builtin does not have this check.
- **`cat -s` keeps the first blank line after a line that came in two parts.** Upstream takes the end of such a line for a blank one and drops the real one after it. That happens between two files when the first has no line end (`a`, then an empty line), and wherever a read ends within a line, so upstream's output depends on how a pipe is filled. GNU `cat` 9.4 keeps the line too. Two of the recorded cases show this, and the test names them.

## Missing

The [upstream extra registry](https://github.com/can1357/oh-my-pi/blob/6259f67/crates/builtins/src/extras.rs#L34-L147) registers 98 names on Linux with its default features. `start` is Windows-only. The local registry implements 63 of those names. The CLI embedded rooms use 54 non-launching utilities as foreground tasks (see `omb_shell_host/PARITY.md` for job-control and byte-environment fallback). Eight utilities that run shell commands (`awk`, `env`, `fd`, `find`, `flock`, `ifne`, `rg`, `xargs`) still use `PATH`. `sort` also uses `PATH`, because `--compress-program` can launch a helper and does not yet use the shell runner.

| Missing from the local registry | Names |
|---|---|
| Implemented in `omb_builtins_files` but not registered (13) | `chmod`, `dd`, `df`, `du`, `ln`, `mkdir`, `mktemp`, `readlink`, `realpath`, `rmdir`, `stat`, `touch`, `truncate` |
| No local extra-command entry point (22) | `ast-grep`, `direnv`, `entr`, `file`, `fswatch`, `id`, `jq`, `lsof`, `open`, `perl`, `pgrep`, `pidwait`, `pkill`, `ps`, `rsync`, `say`, `sg`, `tar`, `top`, `uptime`, `watchexec`, `xdg-open` |

`run` refuses names that are not registered with status 127. The list excludes separate shell tools such as `nohup` and `setsid`.
- `lacks_option` of `sort` and `uniq` does not know the shell's `_POSIX2_VERSION`, which decides whether `sort +1` and `uniq +5` are old options.

## Tests

The files above hold 147 tests upstream. All are ported, most of them joined by utility, but `test_windows_separators_and_drive` in `dirname.rs`, which is for Windows.

`every recorded command line does what upstream's does` compares status, both outputs and the files left behind with upstream's for 1674 command lines.

`oracle/replay.py` runs one common case for each of the 63 registered names through Bash + system utilities and through the omb shell + a standalone Blood dispatcher. It compares stdout, stderr, status, file bytes, kinds, permissions and symlink targets. On the b23 host, 53 cases matched. The 10 names without a system comparator on `/usr/bin:/bin` were `combine`, `errno`, `fd`, `ifne`, `isutf8`, `md5`, `rg`, `sd`, `sponge` and `ts`. A match covers only that case. This replay does not test the production native-task bridge or shell-backed command runner.

`../omb/oracle/utility_replay.py` runs the same corpus through the real CLI in both embedded modes. PATH sentinels and `type -t` distinguish native dispatch from fallback. The first optimized build matched all 47 installed comparators among the 54 enabled names. The other seven are checked against explicit output/effect fixtures, not called system-parity matches. Its pure regression tests reject arbitrary status-zero output, hidden fallback, changed bytes/modes and incomplete captures, and cover scratch reuse under a restrictive parent umask.

Not proven:

- `hostname`, `uname`, `whoami`, `errno -l` and `nproc` without variables answer from the machine. Their tests check the form, not upstream's bytes.
- `ts` without `-s` or a fixed format prints the time of the run. Only its form is checked.
- `ifne` ran against a runner of the test, not against the shell.
