# Parity of omb_builtins

Port of `extras.rs`, `basename.rs`, `cat.rs`, `combine.rs`, `dirname.rs`, `errno.rs`, `hostname.rs`, `id.rs`, `ifne.rs`, `isutf8.rs`, `nproc.rs`, `printenv.rs`, `sleep.rs`, `sponge.rs`, `tee.rs`, `ts.rs`, `uname.rs`, `uptime.rs`, `which.rs`, `whoami.rs` and `yes.rs` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64 and macOS arm64. MIT, as upstream and as the uutils coreutils 0.8.0 most of these files come from.

## Different on purpose

- **`cat` refuses a nonempty input that is also its redirected output.** Like GNU `cat`, it checks both opened files, including hard-link aliases. It accepts the empty file after output redirection truncates it. The upstream builtin does not have this check.
- **`cat -s` keeps the first blank line after a line that came in two parts.** Upstream takes the end of such a line for a blank one and drops the real one after it. That happens between two files when the first has no line end (`a`, then an empty line), and wherever a read ends within a line, so upstream's output depends on how a pipe is filled. GNU `cat` 9.4 keeps the line too. Two of the recorded cases show this, and the test names them.

- **`uptime` reads the login records of glibc on x86-64 only.** Upstream also models macOS's `utmpx` file. omb builds for Linux x86-64, where the records are 384 bytes with a 32-bit time.

## Missing

The [upstream extra registry](https://github.com/can1357/oh-my-pi/blob/6259f67/crates/builtins/src/extras.rs#L34-L147) registers 98 names on Linux with its default features. `start` is Windows-only. The local registry implements 96 of those names, and ten that upstream does not have: `gzip`, `gunzip`, `zcat`, `zstd`, `unzstd`, `zstdcat`, `free`, `shuf`, `split` and `xxd`. New names are added at the end of `NAMES`, so the number a shell gives a utility stays the same. The rooms of the CLI's shell worker (the default `embedded-process` engine) use all 106; the in-process `embedded` engine keeps them on `PATH` (see `omb_shell_host/PARITY.md` for why, for jobs in the background and for byte environments). Thirteen of them start commands (`awk`, `entr`, `env`, `fd`, `find`, `flock`, `ifne`, `open` and `xdg-open`, `rg`, `watchexec`, `xargs`, and `sort` its compressor), as subshells of the room.

- **`perl`: the installed one runs, by decision** (2026-12-31). Upstream's is an interpreter of 60,800 lines without tests, as much as all other utilities together, and falls back to the installed `perl` itself.
- `say` is missing. It speaks through the program's own speech, which omb does not have yet, else through `spd-say` or `espeak`.
- `ast-grep lsp`, `completions` and unknown options go to an installed `ast-grep` (`omb_builtins_ast`).
- `direnv` does here only what cannot run an `.envrc`: `version`, `status`, `dotenv`, `dump`, `hook` and `help`. The installed one does the rest, so that what omb asks about an `.envrc` holds (`omb_builtins_direnv`).
- `urlmap` is no utility but a tool of upstream's shell; it maps URL paths, which the shell here does not have.

`run` refuses names that are not registered with status 127. The list excludes separate shell tools such as `nohup` and `setsid`. `ps`, `top`, `lsof`, `pgrep`, `pkill` and `pidwait` live in `omb_builtins_proc`, `jq` in `omb_builtins_jq`, `tar` in `omb_builtins_tar`, and `gzip` and `zstd` with their other names in `omb_builtins_pack`, and `free`, `shuf`, `split` and `xxd` in `omb_builtins_tools`, `file` in `omb_builtins_file`, `rsync` in `omb_builtins_rsync`, `ast-grep` and `sg` in `omb_builtins_ast`, `open` and `xdg-open` in `omb_builtins_open`, and `direnv`, `entr`, `fswatch` and `watchexec` in packages of their names, each with its own `PARITY.md`.
- `lacks_option` is true for every call of `file`, so that an installed one answers, which may know newer kinds of files; the one here runs where `PATH` has none.
- `file` and `rsync` run only where `PATH` has no program of that name. The list is `AFTER_PATH` in `extras.blood`. When `rsync` leaves it, `lacks_option` looks at the places named: whether one is on another machine, or one directory inside the other.
- `lacks_option` takes the shell's working directory for `tar`, which gives archives of the compressions it does not have to the system's `tar`, by their first bytes, and what root extracts (see `omb_builtins_tar/PARITY.md`).
- `lacks_option` of `sort` and `uniq` does not know the shell's `_POSIX2_VERSION`, which decides whether `sort +1` and `uniq +5` are old options.

## Tests

The files above hold 174 tests upstream. All are ported, most of them joined by utility, but those for other systems: `test_windows_separators_and_drive` in `dirname.rs`, and the three of `uptime.rs` for macOS. `uptime`'s user count has no function of its own here; the report-line tests check it.

`every recorded command line does what upstream's does` compares status, both outputs and the files left behind with upstream's for 1674 command lines.

`oracle/replay.py` runs one common case for each registered name through Bash + system utilities and through the omb shell + a standalone Blood dispatcher. It compares stdout, stderr, status, file bytes, kinds, permissions and symlink targets. With the b24 build e140o, 59 cases matched. The 10 names without a system comparator on `/usr/bin:/bin` were `combine`, `errno`, `fd`, `ifne`, `isutf8`, `md5`, `rg`, `sd`, `sponge` and `ts`. `uptime` there is procps-ng's, so its case is checked against GNU's answer instead (`OTHER_SYSTEM`, shared with the CLI replay). A match covers only that case. This replay does not test the production native-task bridge or shell-backed command runner.

`../omb/oracle/utility_replay.py` runs the same corpus through the real CLI in both embedded modes. PATH sentinels and `type -t` distinguish native dispatch from fallback; the in-process mode must answer from `PATH` for every name. On the b25 host the build of `jq`'s commit (`--dev --opt=1`) matched all 73 installed comparators among the 85 enabled names, among them `awk`, `env`, `find`, `flock` and `xargs` starting programs through the room. Ten others have no installed program and `uptime` and `top` have one of another implementation; those twelve are checked against explicit output/effect fixtures, not called system-parity matches. On 2026-12-31 a build with `free`, `shuf`, `split`, `xxd` and `rsync` matched all 85 installed comparators among 98 names; twelve are the same as before, and `file` is for `PATH`. Since then `rsync` is for `PATH` too. Its pure regression tests reject arbitrary status-zero output, hidden fallback, changed bytes/modes and incomplete captures, and cover scratch reuse under a restrictive parent umask.

The `uptime` on the replay's `PATH` of the b25 host is procps-ng 4.0.4. It takes no FILE operand and takes the boot time from `/proc/uptime`, while upstream's builtin and omb, like GNU, take the boot record of the login records (2 s apart on that host). `../omb/oracle/utility_replay.py` therefore checks `uptime -p /nonexistent/utmp` against GNU's fixed answer, not against that program; the ported upstream tests check the report. Its `top` is procps' too, which has no `-r`; `top -r 0` is checked against upstream's own refusal of zero rows, and the ported tests check the snapshots. Its `lsof` is 4.95, which writes what `-V` did not find to standard output, where upstream writes it to standard error; the replay checks `lsof -p` of a missing process, silent in both, and the ported tests check `-V`.

Not proven:

- `hostname`, `uname`, `whoami`, `errno -l` and `nproc` without variables answer from the machine. On macOS, `uname` and `hostname` use `uname(2)`, `nproc` uses `sysconf`, and `errno` uses Darwin numbers and descriptions.
- `ts` without `-s` or a fixed format prints the time of the run. Only its form is checked.
- In this replay `ifne` ran against a runner of the test; `omb_shell_host`'s tests run it, and the other launchers, against the room.
