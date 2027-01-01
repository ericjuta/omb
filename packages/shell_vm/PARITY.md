# Parity with upstream

Upstream: `crates/shell/src/bash/{engine,invocation}.rs`, `ir/**`, `trace/{nodes,syntax}.rs` and `vm/**` but for the builtins, history and prompts. Linux only.

## Written independently

Foreground signal notices and `_` follow the bash manual and probes of installed bash 5.3.15. No bash job-control source was read. Notices use the observed terminal status, not the requested cancellation signal, and retain the enclosing stderr after command-local redirections end.

Parts of upstream follow the sources of GNU bash or glibc. Those were not opened, but for what the next paragraph says, and their behaviour was written from the bash manual, POSIX, upstream's test modules and the output of bash 5.3.15:

- expansion (`expand`, `param`, `arith`, `fields`, `transform`, `assign`, `ansi`, the tilde), file names (`glob`), brace expansion (`brace`), which words of a command are assignments (`ir_words`);
- `FUNCNAME` and its like (`callstack`), computed variables (`specials`), the generator of `RANDOM` (`random`), the order of associative arrays (`assoc_order`);
- the command line (`invocation`), the job table (`jobs`), what a process holds (`proc`).

By mistake one session read upstream's `vm/proc.rs`, and the first 300 lines of `invocation.rs`, before it was known that they are on the list. Two other sessions, which saw neither these files nor what the first session had declared after them, wrote what they cover:

- one `invocation` and `jobs`, from upstream's test module, the manuals and the output of bash and zsh;
- one `proc`, and in `kernel` and `probe` the types of questions, answers and failures, from how the other files of this package use them and from the output of bash 5.3. What the first session had written in their place was withdrawn before it was ever committed. The second one knew its names from their uses in the other files, chose others for most, and changed the uses.

Read and ported: upstream's own `ir/{mod,asm}.rs`, `ir/lower.rs` but for its ANSI-C strings and word classes, `trace/**`, `vm/{locale,mode,pattern,probe,quote,api}.rs`, `vm/state.rs` from line 200 on but for lines 1836 to 1960, `vm/{fsprobe,fdprobe}.rs`. The zsh emulation in `mode` follows zsh (`LICENSE-zsh`).

Of the scheduler and the commands, upstream's functions that name a source of bash, or a function of it, were not opened either: running a process for a while, reading the next command, leaving loops, functions and the shell, starting and ending jobs and coprocesses, waiting for children, process substitutions, starting traps, delivering signals, the simple command and its lookup, and the first values of a shell. Their files here say so at the top. The rest of `vm/{mod,exec,command,redir,cond,signals,orphans}.rs` was read and is ported by its behaviour.

The session that wrote the scheduler had seen upstream's versions of three things before it was clear that they are on the list: the text of `time`, the `RETURN` trap and how often a `CHLD` trap runs. Another session that never opened upstream wrote them (`hooks.blood`), from the manual and the output of bash.

## Taken from 19.9.1

The comparisons below are with 19.8.11. What 19.9.1 changed since in these files was gone through, and this is here. Some of them are in functions that were not opened, see above: of those only the lines that the commits change were read, and what stands here was written over this engine and compared with bash 5.3.

- `4b1047f97b` and `1666bd12f1`: a job that is a subshell runs it itself, so `kill $!`, its traps and `wait` meet the subshell. The number of a pipeline is that of its last command, also when that is no program; `kill` of it finds nobody once that command has ended. A number reaches one process, and `%1` the whole job. `!` before a job changes nothing but that `set -e` lets the job fail, and `lastpipe` does not hold for it. `CONT` lets a stopped process go on also when it is trapped.
- `180ba0581b`, `b846829188` and `ddb8b7ec60`, for hosts with `end_orphan_jobs`: what a subshell or a job left running is judged also when the job was one that the host tracked, once that has ended. The reader of a `>( .. )` and a coprocess read on to the end of their input, unless they loop and never looked at it. A trap that is due or runs is finished first.

  One thing is not upstream's. A signal that ends a job goes on to what the job waited for (`Shell.pass_on`): in `{ server | tee log; :; } &`, upstream's `kill $!` leaves both programs running, as bash does, with nothing left to name them. Here they get the signal too, and so do the traps of a subshell in the job. Jobs that the job started itself do not.

- `6e0d1cca`, `86cc3cb4`, `4e697e6e`, `7587c2f1` and `1e6fb2c3`: a copy of a shell knows the jobs of that shell (`elsewhere.blood`, written from upstream's tests and the descriptions of its types). Those that still run are left out of `jobs`; `jobs %1` shows one with `(from another session)`, and `wait`, `fg`, `bg`, `kill %1` and `disown` say that it runs in another session. One that has ended is a job of the copy, which can wait for it. The copy's own jobs are numbered after all of them.

  Three things are not upstream's. `kill` of such a job's process number is refused, as of every process that the shell did not start. How a signal ended such a job is shown by its status (`Exit 143`), not in words. And a job whose shell has gone has ended with status 137.

## Checked against bash 5.3

- `fixtures/expand.txt`: 3,594 scripts, 3,000 of them generated, with expansions of every operator over strings, arrays and parameters, under 8 values of `IFS` and 5 options.
- `fixtures/run.txt` and `fixtures/run_signals.txt`: 4,158 scripts, most of them generated, with control flow, functions, pipelines, jobs, traps, redirections and signals, under 9 options. Output, status and the line numbers of messages have to match, and nothing may stay open. 4,038 do; `fixtures/run_skips.txt` lists the other 120 with a reason for each.
- `fixtures/job_control.txt`: 118 scripts about `set -m`, jobs that stop and go on, `jobs`, `fg`, `bg`, `disown`, `suspend`, `wait`, and what bash says about commands that a signal ended. All match but one: after `disown -r` bash marks no job as the current one. Scripts whose answer changes from run to run in bash are not among them.
- `fixtures/builtins.txt`: 466 scripts about every builtin that is here, `set -x`, prompts, name references, lists, errors in subscripts and traps while `read`, `select` and `mapfile` wait, in a directory with links. About 220 of them are those of upstream's suites. All match but the two that `run_skips.txt` lists.
- `hooks_tests.blood`: about 45 more scripts about `time` and traps.
- `real_tests.blood`: every 40th script of `run.txt` again, on this machine's files and programs. All 3,424 that are not in `run_skips.txt` were run so once, on 2026-12-24, and none differed.
- `fixtures/invocation.txt` and `fixtures/jobs.txt`: command lines, and job numbers and marks after random events.

## Differences from bash

- In the word of `${x-word}` a list without quotes, such as `$@`, is joined with spaces and then split. bash does so too, but with an `IFS` that has a blank and another character, or with an operator (`${x-${@#a}}`) and an `IFS` without a space, it splits at other places than this does.
- `case` and `[[ ]]` join `${@#p}` with spaces. A here-string joins every changed list like an assignment does; bash joins those of `${a[@]^}` and `${a[@]:0}` with spaces.
- `${x:=word}` of a readonly variable leaves `$?` at 1; bash sets 2.
- With an empty `IFS`, bash 5.3 leaves a byte 1 before the spaces inside of the elements of `${a[*]#p}`. This does not.
- Results of file name expansion are sorted by bytes. bash sorts by `LC_COLLATE`, which is the same in `C` and `C.UTF-8`.
- `%?b` finds a job by a later command of its pipeline; bash finds none there.
- `$'\u..'` in Big5, GBK, GB18030, Shift JIS and EUC locales gives the escape and not the character. Upstream encodes it; bash asks `iconv`.
- Lists of options printed for `+o`, and with `POSIXLY_CORRECT` in the environment, were not compared.
- Not covered by a comparison: a bash on a network connection, which reads `~/.bashrc`; the text of version banners; the file of `--debugger`.

Of the commands (see also `fixtures/run_skips.txt`):

- Notices of an interactive shell about its jobs (`[1] 4711`, `[1]+  Done ..`) are missing.
- `jobs -l` prints one line for a pipeline, with the number that `$!` gives, and `jobs -p` prints that number. bash prints a line for each command, and the number of the first.
- In a notice, commands of a pipeline that no signal ended have the engine's number, not that of their program. `(core dumped)` is never said. When a signal ends the only program of a function in the background, the notice names the program; bash names the function.
- Jobs inside of the engine end at once when `kill` ends them. A `wait` that follows directly still finds them, as in bash, where they would only be about to end.
- `suspend -f`, and `kill -STOP $$`, stop the main shell until somebody else lets it go on, as in bash.
- Lines of messages inside of `$( )` with several lines are those of the script. bash counts from the end of the command, and sometimes further.
- An assignment in the redirection of a program, as in `cat <<< ${x:=5}`, stays in the shell. bash does it in the process it makes for the program, and it is lost.
- `time` rounds without bash's slip, which prints 0.989703 s under `%1R` as `0.:`.
- `return` in a `RETURN` trap ends the function; bash starts the trap again without end. `break` in a `CHLD` trap leaves the loop at once; bash runs one more command before. In a `RETURN` trap that a `return` in a loop started, `break` prints a message.
- With `set -e` a syntax error in a sourced file prints a second line that bash leaves out.
- An `EXIT` trap that ends with a plain `exit` after an error that ended the shell keeps the status of the error.
- An `EXIT` trap of the main shell ends with the script that it was set in, because the next script stands for a new `bash -c`; upstream does the same.
- Programs do not get the variable `_`, in which bash gives them their own path.
- `kill` refuses process 1, group 1 and everything below. bash would signal them.
- `read` and `select` give up a line of more than `EngineConfig.input_limit` bytes with a message and status 1, as upstream does.
- `printf '%(..)T'` prints dates of any length; bash prints nothing when one has more than about 128 bytes. `%.-3d` is an invalid format here.
- `printf` refuses a field that is larger than `EngineConfig.input_limit`; bash prints it.
- The lists that `declare`, `export`, `readonly` and `set` print leave the computed variables out, such as `BASHPID` and `BASH_ARGC`. `declare -p` with their name shows them.
- `declare -F` with `extdebug` prints the name without line and file.
- `shopt` remembers these, but they change nothing yet: `array_expand_once`, `assoc_expand_once`, `autocd`, `bash_source_fullpath`, `cdspell`, `checkhash`, `checkwinsize`, `gnu_errfmt`, `huponexit`, `noexpand_translation`, `globasciiranges` and `extquote` when off, `compat31` to `compat44`, and those about history, completion, prompts and mail. The same holds for `set -b`, `-h` and `-H`.
- `--help` is no option of a builtin.
- With `assoc_expand_once`, `let 'a[""]=1'` works; in bash the quotes are an error there. The option also has no effect on `declare`, as in bash.
- In `"${x["{1,2}"]}"` the braces stand between quotes here. bash takes them for unquoted and expands them.
- In `[[ a[1<(2)] -eq 1 ]]` the `<(` begins a process substitution, and not a comparison.
- `set -x` shows a `PS4` whose expansion runs a command, or fails, as it is written. The value of a list in `declare a=(..) b=$(..)` is shown after all words were expanded.
- Some assignments cannot wait for a command: those of `cd`, `getopts`, `mapfile`, `printf %n`, `select`, `wait -p` and `{name}>`. When the variable is an integer one, or a reference to an element, and its value or subscript leads to a `$(..)`, they print `NAME: cannot run the command that this assignment needs`, give a status other than 0, and leave the variable as it was. bash runs the command.
- The elements of an integer list are all evaluated before one is stored. A value that reads or changes another element of the same list, as in `declare -ai c=(1 2); c+=('c[0]++')`, sees and changes the list of before, and its change is lost; bash stores one element after the other.
- With `PS4=$'\xff\xfe'` bash 5.3.15 aborts; this does not.
- `mapfile` gives up at `EngineConfig.input_limit` bytes, as `read` does. The line before that one is stored, also with a callback; upstream leaves it out then.
- In a directory that is gone, `cd .` fails and `cd ..` goes to the parent by its name. bash says so and stays, with `..` as its directory.

## Snapshots

`snapshot.blood` is written over `vm/frames.rs`. Its `Shell::restore` is one of the functions that were not opened; what it does is from the tests, the comments of `bash/snapshot.rs` and the reports' types.

- The bytes differ from upstream's, and neither reads the other's.
- The stored frames and each unit have a checksum. Upstream checks the tables of a decoded unit instead, and trusts the rest.
- Upstream refuses frames of any other build. Here a number, `LAYOUT_VERSION`, tells versions apart, so that snapshots last over builds that change nothing in them.
- Unit blobs that nothing names any more are removed; upstream keeps all.
- A restore reads the code of all functions at once, not at their first call.
- The deadline of a read with a timeout starts again. Descriptors of zsh's `multios` are lost, and so are taps on pipes.
- `Host.unit_started` is not told again: a restored shell has no units that the host tracks.

## Other shapes

| Upstream | Here |
|---|---|
| `Arc<Unit>` in caches, weak references | `UnitRef` into `Units`; the owner marks and sweeps |
| `Cx` with store, host and engine | `Kernel` and `Root`, and services |
| state that notices a changed store by its epoch | `Root.reload` |
| scopes read on demand, masks of what a scope binds, `Seen` | the store answers directly |
| zsh fields of `Vproc` and `Scratch` | kept by the layer of `Dialect` under the `vpid` |
| the syntax kept on a unit for traces (`trace_syntax`) | `unit_syntax` makes it again |
| `FuncText`, printed on first use | `definition_text` |
| probe results cached in `Scratch` | the log of `Expansion`, or the caller |
| a static list of `zsystem flock` locks | the service `FileLocks`: shells see each other's locks when they run under one layer |
| `PATHEXT`, drives and console line ends | not there: Windows |

`ParamIr.beside_list` is new: whether `$*` stands beside a list such as `"$@"`, where bash splits `"$@${a[*]#p}"`.

- The code of a process is a stack of frames with the state of the operation that was interrupted (`Work`), and not a stack of handlers that call each other.

## Refused until later slices

- Builtins other than `:` `true` `false` `break` `continue` `return` `exit` `eval` `.` `source` `exec` `command` `builtin` `echo` `wait` `trap` `kill` `read` `cd` `pwd` `umask` `test` `[` `printf` `let` `shift` `declare` `typeset` `local` `export` `readonly` `unset` `set` `shopt` `alias` `unalias` `type` `hash` `enable` `getopts` `mapfile` `readarray` `pushd` `popd` `dirs` `times` `ulimit` `caller` `jobs` `fg` `bg` `disown` `suspend`: they answer with status 2 and a message that names them.
- `enable -f` and `-d`: no builtin is loaded from a file. Status 1 and a message.
- `read -e` and `-E` on a terminal, which need a line editor: status 2 and a message. Elsewhere they work. So do `-s`, `-n`, `-N` and `-d` on a host without `Terminal`.

- `set -r`, `-t` and `-v`, and their long names: status 2 and a message, so that no script goes on without what it asked for.
- zsh code: `Dialect.None` refuses it. The zsh parser is not in `omb_shell_syntax` yet either.

## Not here yet

- Interactive shells: their notices, prompts and line editor. Startup files.
- With `set -m` only a program that the main shell runs by itself, and one that `fg` brings back, get the terminal. In bash a pipeline or a subshell in front gets it too; here its programs stop when they read from it. `bash -c` inside of a script goes to `PATH`.
- `cmd >fifo &`: opening the FIFO holds the number of the program up, so `$!` is the number of the job.
- The event `CmdExpanded` leaves its assignments and redirections empty, and `read` and `cd` do not tell of what they assign.
- The probes of the history, of zsh's completion dump and of `zftp`: with those builtins.
- Restricted shells, history and prompts: E7.

## Limits

10,000 processes in one shell and 1,000 subshells inside of each other end a script with `fork: retry`. Descriptors above 65,535 are refused. Upstream has other numbers or none.

## Tests

The first slice has 91 tests upstream; 85 are ported, some joined or as rows of a table.

- In `omb_shell_base`, with the code: `quote` 2.
- Dropped: `probe` 3 and `fsprobe` 1, for Windows (`PATHEXT`, drives, `\r\n` of a console, Win32 errors).
- Changed: `autoload_defers_nested_functions` uses bash grammar instead of zsh's; `paths_join_like_bash` tests inner helpers that do not exist here, only its unescaping is left; `code_points_encode_like_u32cconv` lacks two Big5 characters; `edit_var_in_the_store` lacks `Seen`; whether text was printed yet, and whether a unit has `trace_syntax`, cannot be asked.
- `vm/arith.rs`'s tests are in `omb_shell_base`.

`builtin_suites_tests.blood` also feeds the builtins odd operands and input.

The scheduler's suites (`lineage`, `events`, `skeleton`, `mem_fds`, `control`, `cancel_traps`, `cancel_latency`, `host_hooks`, `restore_fidelity`) have 60 tests. 58 are ported, as 28 in `suites_tests.blood`, 12 in `snapshot_tests.blood` and 2 in `builtin_suites_tests.blood`:

- Where upstream reads with `read` or `while read`, those in `snapshot_tests.blood` read with `. /dev/stdin`.
- `cancel_latency` 2 print how long a cancel takes. That is not measured; its scripts are cancelled in "cancel at any point runs the traps once and leaves nothing".
- The `sh -c` inside of `lineage` is a function here, because a nested shell is not there yet.

Also in `builtin_suites_tests.blood`: `read_timeout` 2 and `stdin_script` 4, all of them, and of the 5 of `input_limit` those about `$(<file)`, `read` and `mapfile`. Its parts about zsh and a `bash` inside of a script wait for these.

The scripts of the suites `getopts` 5, `vars` 51, `expand` 53, `executor` 14 of 16, `errexit` 6, `trap`, `kill`, `procsub`, `startup_vars` and the bash part of `test_chain_depth` are in `oracle/builtin_cases.txt`, and what they have to do is what the bash here answers. Not among them:

- `executor`: the two about a host's fallback and about commands that a host leaves to `PATH`;
- `expand`: one whose files are in `/dir`;
- `kill`: signals of macOS;
- `kill -l RTMAX-30`: bash 5.3.15 calls it invalid, upstream and this engine say 34;
- `vars`: two bare `declare -p`, whose list names the machine; computed variables are not in it here;
- `coproc_jobs`: those whose order bash leaves open.

The suite `orphan_jobs`, and the tests of `session` about jobs that a signal ended, are in `orphan_tests`, but for their scripts in zsh.

All 12 tests of the suite `jobs` are in `jobctl_tests`; the two that came with 19.9, and those of `kill` about jobs, are in `kill_tests`.

New are `expand_tests` with its fixture, the fixtures of `invocation` and `jobs`, and the tests of `fsreq` and `fdreq`; upstream tests the last two only through zsh's builtins.

### The test kit

`testing*.blood` stand for upstream's `testkit`: `host`, `memfs`, `rng`, `golden`, and the scripted parts of its suites. Natives, programs and callouts are enums of behaviours, because closures cannot be stored.

- Closer to Linux than upstream's: links inside a path are followed, permission bits decide who may open and search, directories have sizes and link counts, duplicates share their position, FIFOs have two ends that meet, and process substitutions get one. `fixtures/kit_errno.txt` holds what Linux answers to 112 operations (`oracle/kit_errno.py`, on tmpfs).
- Latency counts polls, not milliseconds on a thread, and an operation that is late happens when it answers, so giving it up leaves no trace.
- `cat` refuses a file that is its own output, `/dev/zero` is there, and programs open `/dev/fd/N` and `/dev/stdin` as Linux does.
- Extended attributes and `Fs.lock_fd` refuse, as upstream's do.
- `echo` was compared with bash 5.3, `cat` with coreutils. `head`, `tr` and `sleep` take only the options their comments name.
- Not ported: `program::write`, which writes real programs for tests with real processes.
- `conformance` is not ported. In `omb_shell_base` nothing checks these of its store-only parts: the order of elements after `SetElem`, `AppendElem`, `DelElem` and `InsertElem`; that a refused fine-grained change leaves every value alone; `SetScalar` and `AppendScalar` on values that are no scalars; a scan of each of the 14 tables; `ZshOpt` and `ZshAlias` records; independent blobs; that only `bump_epoch` moves the epoch. Its parts that run a shell on a store need the snapshots.
