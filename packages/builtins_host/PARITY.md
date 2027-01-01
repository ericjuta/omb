# Parity of omb_builtins_host

Port of `host.rs`, `openfile.rs`, `stdio.rs`, `speech.rs` and the shared modules of upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64. MIT, as upstream.

## Different on purpose

- Upstream has synchronous and asynchronous utilities and process builtins. Here all block the task they run on. The asynchronous ones keep their output in memory until `flush_output`, as upstream does.
- Upstream drops the body of a cancelled asynchronous utility. Here the body ends itself: `flush_output`, `sync_output` and reads fail with `omb_vfs.cancelled`.
- `CommandRunner` is a service, and an invocation names its runner by `RunnerId`. Signals go through an operation instead of a channel. The runner owns no thread of the host: `wait` blocks.
- `SpeechHost` is a service; its `None` layer answers `Unconfigured`.
- `Fd` has one open form. `omb_vfs.File` already tells a machine's descriptor from a provider's file.
- `ShellPaths.descriptors` lists only the open streams and numbered files of the invocation. It uses the same targets as `resolve`, including `omp-descriptor://N` for a provider file. It does not scan the host's descriptor table.
- `ShellPaths.listing_target` checks the target of a user link with `Host.whose` before `ls` follows it. The link itself still has its original name and text. Paths through a private descriptor are unavailable. For a terminal sequence of slashes and `.` components, `ls` can ask again about the descriptor alone. It still requires a directory. No open, `..` or real child lookup gets this exception.
- Lines into a pipe or socket, and in the shell into a file: upstream writes each one by itself, a system call for each line of `seq`, `sed`, `awk`, `cut` or `jq`. Here a utility that says what its output is made from (`Input.feeding`) writes the lines of one read together, before its next read. So whoever waits for a line has it before the utility waits for more input, runs a command or opens a FIFO. `seq`, which waits for nothing, fills a buffer of 64 KiB, as do `awk` in `END` and `sed` on a regular file. A program that computes for long between two lines of one input shows them later than upstream does. Terminals and devices still get each line at once. Lines that waited when a utility is cancelled go out if there is room for them, up to 64 KiB; standard error in the same file stays behind the lines before it.
- Two writers never exist for one merged stream; a `StreamWriter` is always a shared, locked one.
- The width for help texts comes with the invocation (`help_width`). Upstream's clap asks the terminal of the process.
- `OpenFile`, `StreamWriter` and the like are released by hand; upstream drops them.

- Durations are nanoseconds in a `u64`. What is longer than 584 years is `FOREVER`; upstream reaches 2^64 seconds.
- macOS has six locale categories. The extra GNU categories are absent and do not affect `LC_ALL`.
- The signs of numbers (`Host.numeric_symbols`) come from the C library's locale, upstream's from CLDR.
- `exec_room` takes the environment the command gets and reads the stack limit itself. Upstream asks `sysconf` and uses the environment of the process.
- `fsmeta` and most of `file_backup` are in `omb_uucore` (`display_permissions`, `MetadataTimeField.of`, `backup_path`).
- `parse_date` knows the 20 abbreviations with a fixed offset, no others. Upstream's second list, the names of its bundled time zones, is empty on Linux: neither `pi-natives` nor anything else there turns on jiff's `tzdb-bundle-always`. So `10:30 CUBA` is an error in both.

- macOS has no `oom_score_adj` for a child process.
- `ChildEnv.start` gives the program the utility's own standard error. Upstream always puts a pipe between, which a thread empties. Only a utility without a descriptor there (a provider's file) needs something between: a file without a name, passed on by `wait`. What a program that outlives its parent writes to that file after `wait` is lost; upstream waits for it.
- The program's input and output are the null device unless given. Upstream leaves those of the process.
- Whether the out-of-memory killer picks programs first is part of the invocation (`raise_oom_score`), not of the process. It holds for what a utility starts itself; the shell decides about its own programs.

## Missing

- **Panic containment.** A trap ends the whole process: Blood cannot catch one. Upstream turns a panic into `NAME: internal error` and status 1.
- **Collation.** Upstream orders text outside the C locale by ICU's root collation. Here `sort` and `comm` compare bytes in every locale; `Host.collation_failed` still tells when the system lacks the locale.
- `deep` and `stack` guard the recursion of `awk` and `perl`. They come with those: a computation that has to go deep continues in a new task every so many levels.

## Written without upstream's source

`read_brace` (what a `{` of an extended pattern opens) and `unit_suffix` (the unit behind a `--block-size` number) follow functions of glibc and gnulib upstream. They were written by someone who had seen none of these sources, from POSIX XBD 9.4.6, the manuals of grep and coreutils, the output of grep 3.11, sed 4.9 and coreutils 9.4, and upstream's test modules.

## Tests

The one test of `oom.rs` is ported. Upstream has 20 tests in `host.rs`, 3 in `stdio.rs` and 4 in `openfile.rs`. All are ported, some joined, but one: `resolves_msys_and_tmp_aliases_to_native_locations`, which is for Windows. The two that guard a single-threaded runtime against blocking (`pipe_read_to_end_waits_for_a_later_writer`, `stdin_pipe_read_waits_for_a_later_writer`) check here that a read waits for its writer.

Of the shared modules, the tests of `duration` 1, `root_guard` 2, `locale` 2, `block_size` 4 and `bre` 29 are ported, those of `bre` joined. `time_zone`, `atomic_write`, `exec_line`, `quoting_style`, `file_backup` and `date_parser` have none upstream; theirs are new. `fixtures/dates.jsonl` holds what upstream's own `parse_date` answers for 4150 texts, in three zones with one fixed time as now for each; `packages/builtins/oracle` records it.
