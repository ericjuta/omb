# Parity with upstream

Upstream: `crates/shell/src/{host,session}.rs`, what keeps a session in `shell.rs`, and the tools `nohup`, `setsid`, `timeout`, `time` and the call side of `git`. None of these files follows a source of bash. 

## Where the shell deletes, overwrites or signals

| What | Where | Test |
|---|---|---|
| `>`, `>\|`, `&>` empty a file, with `noclobber` only `>\|` | `omb_shell_vm`, `redirect` | the comparison below, which also compares all files; `run_tests` |
| `kill` in a script | `host`, `signal_own` | "the shell signals nobody that it did not start", "a group is the shell's own though it changes while the shell looks, and a stranger in it is refused", "kill reaches a child that starts while the shell looks who is in the group" |
| A stopped command: `TERM`, a second later `KILL`, to the programs that it started and what descends from them | `room`, `hall.stop_and_wait`, `omb_shell_sys.Spawner` | "a stopped command takes along what it started, but not older jobs"; in `omb_ca_exec` "embedded: nothing is left of a command that is stopped while it starts" |
| A service that is stopped: the shell of its process gets `TERM` alone, and gives one `TERM` to each program that it runs, `nohup`'s and `setsid`'s too, to all that descends from them, and to what else is in the session that it leads. It never sends a `KILL` for it | `process`, `Hall.stay`, `room.ask_all` | "a service that is stopped has time for its traps, and a closed terminal ends a command at once" |
| A closed shell: the same for all its jobs, but for those of `nohup` and `setsid` | `room`, `keep_room` | "background work goes on between commands and ends with the shell" |
| A shell that is left (`Hall.leave`) stays until its jobs have ended. When the program ends (`Hall.end`), they go on without it, but for stopped ones | `room`, `Spawner.let_go` | "jobs of a shell that is left go on, also when the program ends" |
| A shell in a process of its own (`far`): at `close` its process has seven seconds to stop its command and end, then gets `TERM`, a second later `KILL`. The signal goes to the process group of the worker, which leads a session of its own, by its number; nobody else can take that number while omb has not reaped the worker. A stopped command that has not ended after `TERM`, `KILL` and half a second more ends its worker the same way at once. A worker that has still not been reaped after `KILL` (a second after a stop, five seconds after a close) stays on a list: each later command, close or stop tries again without waiting, and when the hall ends (`Hall.end`, or the end of `Hall.serve` and `serve_shells`) omb waits for it up to five more seconds. A process that ends well has closed its shell as one of omb's own process is closed, and what has left its jobs, such as a server that a command started, goes on. When the process died or was killed, what its shell started ends too, but for `nohup` and `setsid`: each program of it carries `OMB_SHELL_PROCESS=<omb>.<process>.<shell>`, and all processes with that entry get `TERM`, a second later `KILL` (`omb_shell_sys.end_marked`) | `far`, `FarCell.finish`, `far_clean_ended` | "what a far shell started ends when its process is killed from outside, also what ignores TERM", "stopping a command reaps an unresponsive shell worker", "a worker that outlives its reap is reaped by a later cleanup or at the end", "a server that a command left goes on after a close that ended well, and ends when the process is killed"; in `omb_shell_sys` "what carries the marks ends, whenever it began, but for the spared and the others" |
| When a command kills its parent shell worker, the worker ends but omb stays up. This matches omp with an installed bash. | `far` | |
| `timeout` at the deadline: its signal to its command and all below it, after `-k` a `KILL` to the programs of the command and their groups and sessions. At the end of its command, in time or not, a `KILL` to what that left in these groups and sessions, but for programs that pass over `HUP` (what `nohup` started), what the shell's own `nohup` and `setsid` started, and what has a session of its own; with `--foreground` nothing | `timed`, `end_leftovers` | "timeout ends its command and what that leaves running" |
| `fg`, `bg` and `kill` let a stopped job go on; stopped jobs end with their command or the shell, as others do | `omb_shell_vm`, `jobctl` | "real programs stop, go on, and end with their command or the shell" |

The shell never removes, renames or changes the mode of a file by itself: programs such as `rm` do. The operations for it (`fsreq`) serve zsh's modules, which are not there. It leaves no temporary files.

Whom it may signal: a process whose session or ancestor is a program that this shell started. A program is known by its number and its start time, and each signal goes through a pidfd. Everybody else gets `Operation not permitted`: other shells of the same omb, omb itself and its parents, groups with a member that is not the shell's, and 0, 1 and -1. `kill -0` only asks, and may ask for anybody. Upstream refuses only itself and what is above it. An installed bash refuses nobody.

`$$` is a number above every process number of Linux, so that `/bin/kill $$`, `pkill -P $$` or a script with an old number in a file reach nobody. Upstream's is the number of omp itself. In the shell `kill $$` works as in bash. A program that looks for process `$$` does not find it: `tail --pid=$$` ends at once.

## Compared with bash

On 2026-12-24 all 4,726 scripts of `omb_shell_vm`'s `run`, `run_signals`, `builtins` and `job_control` fixtures, those of upstream's suites among them, ran in a hall and in the installed bash 5.3, on real files and with real programs, in a network and a process namespace of their own. Output, status and every file they left were compared. They agree, but for this:

- The scripts of `run_skips.txt` whose output differed here too: 46 only in their output, most of them in line numbers inside of `$( )`, and two in a file as well.
- Texts with process numbers that four scripts leave in a file.
- Two scripts with programs that send themselves `TSTP`: they go on. Each program leads a session of its own, as upstream's do, and in one without a terminal Linux passes over `TSTP`, `TTIN` and `TTOU` where nobody catches them. `STOP` stops them. bash starts programs in its own session, where all four do; so does the shell of a whole process.
- In some runs, scripts that leave a job behind that still writes. bash lets it finish; closing the hall's shell ends it.
- Three compare otherwise than they were recorded: two set `extglob` on the line that needs it, because a hall takes no options, and one prints times.

A command with a builtin takes 0.4 ms from call to answer, one with a program 4 ms (debug build, busy host).

## The shell of a whole process

`process` is `exec/shell-process-worker.ts` with the arguments of `shell-process-protocol.ts`. `oracle/shell_process.py` runs it as a real process, on pipes and as the leader of a pseudo-terminal, and passed on 2026-12-24 with omb itself, but for one case: `^C` while a pipeline was starting. That was fixed afterwards, and tests in the process cover it. bash gives the same answers in its terminal cases, but that an interrupt ends bash by the signal, and this shell with 130 or 131, as upstream. When no program is in front, an interrupt ends the command and the `TERM` trap runs, not the one for `INT`, as upstream.

- `--cwd` with a URL is refused, and `urlmap` in the script of `--source` is no command yet: there are no URL paths.
- `nohup`, `setsid` and `nice` are the programs of the machine, which fit a shell with a terminal. Upstream has its own `nohup` and `setsid` there too.
- `^C` follows the rule of the bash manual (3.7.6): the shell waits for the program in front. If the program died of the interrupt, the shell acts on it before anything else runs, with its trap or by ending with 130; if it ended in another way, it took the interrupt for itself. Upstream looks 250 ms later whether the program is gone, and what follows it may have run by then. That look stays as a second one, for programs that end by themselves after an interrupt, and for scripts without a program in front.
- Jobs that the command leaves in the background go on when the process ends. A terminal that closes then sends them `HUP`.
- A `TERM` alone is the stop of a service, as in 19.9 (`9c77e1e69e`, `95556b7f86`, `4c2c1a0454`; the rest is 19.8.11). Everything that runs then gets one `TERM`, a script before the program that it waits for. What traps start later gets none. The process ends once all of it is gone, however long that takes: whoever stops the service has to send `KILL` when the time is up. Before, the process here ended with its script, which cut off the traps of jobs.
- `HUP`, also after a `TERM`, ends the process as soon as its script is over, traps included. A stop of the user's terminal command sends both, so it takes no longer than before. What still runs a second after the `HUP` gets a `KILL`, as upstream's does. What was started to outlast the terminal goes on, as with bash: a program that ignores `HUP`, as behind `nohup`, and one with a session of its own, as behind `setsid`. Upstream ends those too.
- `timeout` is the machine's, and passes the `TERM` on itself, so its command gets two.

## What is omb's and not the shell's

On macOS the `/dev` paths below work without `/proc`. The shell checks whether a child catches or ignores `INT`; macOS does not expose the blocked mask of another process.

The shell runs inside of omb, but its scripts find what a bash of its own would show them, whichever way a path is written (`omb_vfs.Host.Apart`; tests: "what the program around the shell has open is not the shell's" and `apart_tests` in `omb_vfs`). Compared with bash on 2026-12-24, on a terminal, with a session file, a socket, pipes and a variable of the program around it:

| Path | The shell |
|---|---|
| `/dev/fd/N`, `/dev/stdin`, `/dev/stdout`, `/dev/stderr`, `/proc/{self,thread-self,$$,omb's pid}/fd/N`, also through links, `//`, `..` and after `cd` | its own descriptor `N`, else "No such file or directory" |
| `/proc/self/environ` | the variables that the shell was opened with |
| `/proc/self/mem`, and writing to anything below `/proc/self` | "Permission denied"; bash may |
| `/proc/self/cwd` | "Permission denied"; bash has its own directory there |
| `/dev/tty` | "No such device or address", but for the shell of a whole process |

Upstream knows the plain spellings of the descriptors only, by their text. What stays:

- The tests of `[` and `[[` ask the shell's descriptors in every spelling, but for `[ -L ]`, which asks the system.
- Utilities that omb runs itself, such as `stat`, `realpath` and `readlink`, find the shell's descriptors by every way to the directory (`/proc/$$/fd/N`, `d/N`); `realpath` and `readlink` name one `omp-descriptor://N`. Through a link to one of them `cat` fails, and `stat -L` and `realpath` tell of omb's.
- Built-in `ls /proc/$$/fd` lists the open numbers passed to the utility, including `exec` redirections. `/proc/self/fd`, `/proc/thread-self/fd`, `/dev/fd` and links to the directory give the same list. `-l` names a borrowed file `omp-descriptor://N`. `-L` asks that file for its metadata. A real child's `/proc/PID/fd` remains the child's.
- Globs of `/proc/self/fd/*` still use omb's numbers. `/proc/self/{comm,status,maps,exe}` are omb's too.
- `$BASHPID` of a subshell is no process, so nothing is below `/proc/$BASHPID` there.
- The user's terminal opens by its name (`/dev/pts/N`), for reading too. `/dev/console` needs root.
- A program that the shell starts runs as the same user and can read `/proc/$PPID/environ`, which is omb's. Both are so with the installed bash as a child of omb.

### Which descriptors `ls` sees

Compared on Linux with bash 5.2.21 and GNU `ls` 9.4 (`descriptor_listings` in `native_utilities_tests`). Each bash script continues after `ls` so that `$$` still names the shell. With only 0, 1 and 2 open at the start:

| Script | Built-in `ls` | bash and `/bin/ls` |
|---|---|---|
| `exec 87<f; ls -1 /proc/$$/fd; :` | 0, 1, 2, 87 | 0, 1, 2, 87 |
| `exec 87<f; ls -1 /proc/$$/fd 87<&- 6<f; :` | 0, 1, 2, 6 | 0, 1, 2, 87 |
| `(exec 87<f; ls -1 /proc/$$/fd); :` | 0, 1, 2, 87 | 0, 1, 2 |

The built-in uses the current invocation after redirections, as for a numbered operand. It has no separate table for the parent named by `$$`. It does not show an extra descriptor for reading the directory, which GNU `ls` shows for `/proc/self/fd`. An explicit `/bin/ls` or a fallback to `PATH` runs outside this view. A synthetic `$$` has no kernel directory there (status 2). A real PID names the actual process.

`descriptor_trees` checks explicit operands and directory entries with `-l`, `-L`, `-F` and `-d`. A link to a descriptor stays a link without dereferencing. Following it uses the shell's own target. Terminal slashes and `.` components require a directory, so `ls -Ld d/87/.` preserves that spelling for a directory and reports “Not a directory” for a regular file. This lookup does not permit `..` or a child name after the descriptor and does not change file opens. On Linux `ls -RL` lists an open directory through its pinned file. It prints the spelling from the script for each alias, lists duplicate descriptors separately and stops a link back to an ancestor with status 2. A descriptor for `/proc/self/fd` still gets the shell's list. The host's raw descriptor number never goes to the utility.

## Other differences from upstream

- A shell whose command ends waits up to 1.3 seconds for programs that ignore `TERM`, so that none is left when the caller goes on. Upstream does it in the background.
- `exec 5>file` and the like last from command to command, as upstream; so do traps, but for `EXIT`, which ends with the command it was set in.
- `nohup --version` and `setsid --version` name omp's version.
- `nice` is one of the shell's own commands; omp runs the program. It starts the program of that name, never a function or a utility of the shell, whose work would keep the shell's priority. Without a command, with a negative number, which needs a right, and with what GNU refuses, the `nice` on `PATH` runs. A command that the caller judges, such as `git`, is asked about behind every form of `nice`, also with `nohup`, `setsid` or a utility like `env` and `xargs` between them. The shell starts it then, without GNU's warning when a higher priority was not allowed.
- At most 64 shells at a time.
- Options of the host that nobody uses here are not there: decoding of output in other character sets, speech.

## Not here yet

- The utilities run inside the shell worker's command rooms. A full path such as `/usr/bin/cat` selects the installed program. `command cat` still selects the utility if it is offered. An unsupported option gives way to a `PATH` program, as upstream does. Startup switches `PI_DISABLE_UUTILS_BUILTINS`, `PI_DISABLE_UUTILS_DESTRUCTIVE`, `PI_DISABLE_RM_BUILTIN` and `PI_DISABLE_MV_BUILTIN` select the installed implementations, not approvals.
- **A foreground native utility is not separately suspendable, like a shell builtin.** If STOP or a Ctrl+Z-style stop reaches its virtual process while it runs, the shell suppresses actual stopping for the target set: it emits no stopped report and leaves no stopped state; real PATH programs in the same set also keep running. Trapped or ignored TSTP/TTIN/TTOU still get normal delivery, with the trap running after the native command ends. The native command continues and finishes normally when its input ends. Normal Ctrl+Z in the PTY console is unaffected: that path uses real PATH programs, as does monitor mode. A Linux SIGSTOP sent to the actual omb process stops that whole process, not just one utility.
- Borrowed real-file utility handles forward truncate, permissions, timestamps, advisory-lock query and durable sync through the shell's descriptor owner. Virtual memory/pipe/group handles report Unsupported for these mutations and durable sync rather than fabricating metadata or success.
- **Native utilities run only in the shell worker process.** omb's default engine (`embedded-process`) runs its shell there. In the in-process `embedded` engine, chosen by the user or used when the worker executable is missing, utilities stay programs on `PATH`: a Blood trap in a utility ends the whole process it runs in, and in that engine that process is omb with the user's session. Upstream runs its builtins in its own process.
- **Where a utility runs inside and where the program on `PATH` does.** In front, in pipelines, `$( )`, `<( )`, `>( )` and coprocesses it is the utility. In a job behind `&` the program goes first: `$!` is then a number that every process knows, the job can be stopped with `STOP`, and it goes on when omb ends. Without such a program the utility runs there too; omp prefers the program for `sleep`, `timeout` and `yes` only. A utility in a job, a substitution or a coprocess answers to `kill`, `wait`, `jobs` and `disown` by the shell's own number, a stop of its command reaches it, and it ends with the shell. As in bash a job without job control ignores `INT` and `QUIT`: `fswatch d & kill -INT $!` goes on, where omp's ends. What `nohup` or `setsid` starts and what runs under `set -m` has to be a program. If `PATH` has none, omb starts itself as a shell for that one command (`HostFacts.stand_in`): it has a number of its own, can be stopped, and goes on without the session's shell. What that utility starts gets the whole environment (`--stand-in`), exported functions, `SHELLOPTS` and `BASH_ENV` too, which the shell itself does not read. Signals that were ignored at its start stay so: `HUP` under `nohup`. That shell never starts another one in its turn, so an exported `set -m` does not repeat this. The words of the command make one argument there, for which Linux has 128 KiB; more fail with “Argument list too long”.
- Utility arguments remain bytes. The current utility API stores environment strings as UTF-8: if a command's exported environment contains other bytes, the VM uses its PATH program with the original bytes instead. Only where there is none the utility runs, and sees U+FFFD for them, as omp's always does.
- `make 2>&1 | tail` shows lines in the order in which the program wrote them: both numbers lead to one pipe. omp gives each a pipe of its own, and lines of the two change places.
- An internal utility takes task credits without waiting. If none remain, no native work starts: the VM uses the PATH program instead (or reports command-not-found if absent), preserving arguments and already-applied redirections. It never retries a utility that has begun. Waiting for admission can deadlock a pipeline. Each one-room worker process permits 64 leaves.
- **Commands that utilities start are subshells of the room.** `awk`, `entr`, `env`, `fd`, `find`, `flock`, `ifne`, `open`, `rg`, `watchexec` and `xargs` start theirs through the room, as subshells of the process whose command the utility is: functions and `cd` of the caller are its own, the caller's judged tools are asked about as for a typed command (`xargs git push` waits for a ruling; on `PATH` the installed `xargs` ran `git` unasked), and a stop or signal of the command reaches them. A command given as words is looked up before it starts, without functions: a builtin, host tool or utility of the shell, else a program on its own `PATH`, or on `execvp`'s `/bin:/usr/bin` when it has none. A missing or non-executable one fails to start, so `xargs` reports it as GNU's does; a file that changes between that look and the start gets the shell's own message instead. A program found so runs by `exec -a`, so `env -a NAME` reaches programs; a builtin, tool or utility sees its own name. `env -i` also takes exported functions out. A command ended by a signal is reported as signaled when its last program died of it and the status says so. A command that would run a utility's pinned copy of a file is refused: no launcher here gives one.
- **`timeout` and `time` with options are the shell's own.** The command is a subshell, so functions and builtins work behind them, a judged command is asked about, and a stop reaches it. A `timeout` in a job behind `&`, under `nohup` or under `set -m` is the program, as in omp's jobs; `PI_DISABLE_TIMEOUT_BUILTIN` makes every one the program. `time` goes to the program for an option that it lacks (`-o`, `-f`). It says when a signal ended the command, as GNU's and macOS's do; omp's gives status 137 or nothing. The parser takes `time` for the command when an option with a letter other than `-p` follows, as omp's does and bash does not. Utilities and functions count towards the real time only, in omp too. omp's `timeout` also spares what an inner `sh -c 'nohup ..'` starts because that shell is its own; omb knows it by the ignored `HUP`. macOS does not tell which signals a process ignores, so there nothing is ended that a command leaves.
- `sort --compress-program` starts its compressor through the room too, as a program only (`ShellCommand.program_only`): a builtin or utility of that name does not count, a host tool does (judged ones are asked about). It is a subshell of the room like the others, so a stop or cancel of the command reaches it, while upstream's helper is a child of the utility alone. Where no shell runs `sort`, it starts the program itself as before.
- **The shell of a service or of a command on a terminal** (`omb __omp_worker_shell_process`) has all utilities too, but there the program on `PATH` goes first, for every name: it can be stopped with Ctrl+Z, and it owns the terminal as a program does. omp runs its utilities there. `timeout`, `nohup`, `setsid` and `nice` are the programs there. A judged command behind `timeout`, `env`, `xargs` or a shell is judged there too (`reroute.blood`).
- **omb does not start itself as a utility.** When the file that `PATH` has under the name of a utility is omb itself, a link to it or a copy of the same release, the command is refused with status 126 and says so: omb would take the words for its own command line. A copy of another release is not recognised.
- **Shells of a process inside of each other end at 20.** A script on `PATH` with the name of a utility can call omb's shell process for that name again, as `bash -c` in such a script would call itself for ever. Each one hands `OMB_SHELL_DEPTH` on, and the 21st refuses. A script that clears the environment (`env -i`) loses the count.
- See `omb_builtins`’s `PARITY.md` for the registry inventory. `git worktree add` with copies is a tool of upstream's; here it is the program. `urlmap` is not there, because the shell has no URL paths to map.
- `bash`, `sh` and `zsh` in a script start the program and not a shell inside of this one.
- Commands and files that the host provides (`commands.rs`, `vfs.rs`, `mounts.rs`, addresses as paths), background jobs as jobs of the host (`units.rs`), copies of what crosses pipes (`taps.rs`), events for a trace.


## The files that a command changes

`CommandAsk.watch` and `CommandEnd.changes` (`changes.blood`, `checkout_rules.blood`; upstream `crates/natives/src/shell/changes.rs`). What the shell opens itself and its utilities report to one collector, which compares when the command has ended. Programs do so only for `ChangeWatch.programs`; else `changes_unseen` says that one ran.

- Only files in the folders of the watch are told. omp tells of every checkout that a command writes to.
- Of git's rules `.gitignore`, `info/exclude` and the user's list count, not `core.excludesFile`, and none that is longer than 1 MB. The rules at the end of the command decide what is told.
- What a command moves, links or copies out of a private place is not told under its new name either.
- `ChangedFile.foreign` says that somebody else has changed the file after the last redirection, utility or watched program that worked on it was over (`omb_vfs`'s `ChangeCollector.part`). It goes by size, times, inode, and what is new in a folder that the command has made. A change of the permissions alone is none. It also says so of what the command has only brought: by `mv`, `cp`, `ln` or `rsync`, out of an archive with `tar`, `gunzip` or `unzstd`, or as the whole of a file that the shell or a utility has read (`cat a > b`, `tee`, `sort -o`). omp does not look for either.
- What is still running when the command has ended is followed no more, and its programs do not wait for omb from then on. A job of an earlier command that starts a program while a later command runs counts to the later one.
- Not seen, and not said: writes through a descriptor that an earlier command opened (`exec 5>file`), and 32-bit programs.
- At most 1024 files, 4 MB for each and 60 MB for one command. Where the number or the sum is reached, or a write did not wait until its file was read, `changes_missed` says so. omp says nothing.

## Tests

The scripts of upstream's `session.rs` and `shell/tests/{session,env_cwd,process_control}.rs` that concern what is here are in `hall_tests`, joined to stories: streams for each command, higher descriptors, state and `exit`, `set -e`, variables of one command, a directory for a command, jobs between commands and their status, `nohup` and `setsid`, stopping (a running program, one that ignores `TERM`, a trap, a busy loop, older jobs), stopped jobs, whom `kill` may reach, copies and adoption. `tools_tests` has those of `nohup.rs` and `setsid.rs`.

Tests that signal a program or look at one first wait until it is there: its group, its trap, its variables or its stop.

Not ported, with the parts above: those about units, traces, pipe taps, tools in the process (`ps`, `top`, `pkill`, `jq`, `diff`, `tail`, `xargs`), addresses and the minimizer. Of `shell-process-worker.test.ts` the cases about URL paths and omp's utilities are missing; the others are in `oracle/shell_process.py`, and those of `shell-process-protocol.test.ts` in `process_tests`. Dropped: Windows and macOS, tokio's runtimes, and abort tokens.

## Shells in processes of their own

Upstream has none: all its shells are in omp's process. omb's (`far`, `worker`) run the same shell, so that they differ only in this: a fault of the shell ends its process and not omb, and the command fails with how the process ended. Their programs have `OMB_SHELL_PROCESS` in their environment, which omp does not set. (What the shell's own `nohup` and `setsid` start has `OMB_DETACHED`, and that of `setsid` also `OMB_OWN_SESSION`, in every kind of hall.) This inherited mark cannot be hidden at exec without losing cleanup of reparented or separate-session descendants: once their parent ends, neither ancestry nor the worker's process group identifies them (`ending.EndingFamily.look`; the tests of detached and reparented servers). A process that takes nothing of what omb sends for ten seconds, as when a command has stopped it, loses its shell. They are the default of `omb_ca_exec`'s engine selection (`embedded-process`).
