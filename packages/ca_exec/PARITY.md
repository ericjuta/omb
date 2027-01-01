# Parity with upstream `packages/coding-agent`, slice A4

Compared with omp 19.9.1; fixtures without a word about it were recorded from 19.8.11. What 19.9.1 changed here:

- `d99605fb`, `1e420971`: a `bash` call with `name` and `ready` is an error when its service fails before it is ready. One that ends with status 0, that was ready before, or that has no `ready` is not.
- `2c4119b0`: `wait` shows a job's own output or a file it writes, and never what crosses one of its pipes. Its address (`proc://<id>/streams/<n>`) still reads it.
- What a kill and a `wait` say (`job_results`): how a killed job ended, with its last output, or that it still runs and that its end will be told; the agent of a pool's batch; the pictures of a result; nothing about jobs of `/tan`, and nothing about the silence of an agent, which has no output. `fixtures/job_results.txt` was recorded from 19.9.1.
- `bash` tells of a shorter time only when the call named a time. The fields of `ready` have no descriptions of their own but `host`.
- `450e905e`, `f230255e`: a call beside another one that leaves jobs running ends with `[jobs invisible to later bash calls' wait, jobs and %N]`. Later calls are in the shell of the other call, which does not know those jobs. With the installed bash no call knows the jobs of another, and nothing is said.
- A call beside another one that has changed nothing in the shell does not say any more that its state was not kept. With the installed bash it is always said, since nobody looks what has changed.
- `17c1ce4b`: on macOS, which has no `C.UTF-8`, commands get `C` for every part of the locale but the characters, which are `en_US.UTF-8`. Tested on Linux by the variables only.
- The recordings of `output_meta`, `rewrites` and `file_changes` are the same from both versions.
- **Fewer questions about critical commands (`#24201`): nothing changes in omb.** omp no longer asks about a line that consists of its own tool commands, such as `write notes.md "rm -rf /"`. omb has no tool commands: in its shell such a line starts a program. omp's 21 patterns are the same in both versions, and it goes on asking about `o2ctl`. So every command that omb asked about before it still asks about.

Print mode, and background jobs. Fixtures were recorded with Bun 1.5.0. The state handling of `bash_engine` was written from bash's manual and the behaviour of the installed bash, not from upstream's shell.

## What is here

| Upstream | Here | Checked by |
|---|---|---|
| `tools/path-utils.ts` | `path_rules`, `path_files` | `fixtures/paths.txt`: 22,080 calls |
| `tools/shell-tokenize.ts` | `shell_tokenize` | `fixtures/shell_tokens.txt`: 20,320 calls |
| `tools/bash-approval-policy.ts` | `bash_approval`, `bash_reinterpret`, `critical_commands` | `fixtures/bash_approval.txt`, `shell_arguments.txt` |
| (omb's own) | `script_programs` | `script_programs_tests` |
| `tools/bash-interceptor.ts` | `bash_interceptor` | `fixtures/bash_interceptor.txt` |
| `tools/approval.ts`, `approval-targets.ts`, `approval-cache.ts` | `approval`, `approval_store`, `approval_targets`, `approval_prompt`, `approval_request` | `fixtures/`, `approval_tests`, `approval_store_tests` |
| `tools/output-meta.ts`, `tool-result.ts` | `output_meta` | `fixtures/output_meta.txt`: 2,713 calls |
| `tools/bash.ts` | `bash_tool`, `bash_jobs` | `bash_tool_tests`, `bash_jobs_tests` |
| `async/job-id.ts` | `job_id` | `fixtures/jobs.txt` |
| `async/job-output.ts`, `wait-output.ts` | `job_output`, `job_tails` | `fixtures/jobs.txt`, `job_output_tests` |
| `async/job-manager.ts`, `auto-background.ts`, `job-label.ts` | `job_board` (state), `job_manager` (time, tasks, doors) | `job_board_tests`, `job_manager_tests` |
| `async/job-control.ts` (texts), `session/async-job-delivery.ts` | `job_results` | `fixtures/job_results.txt` |
| `session/async-job-views.ts` | `job_views` | `fixtures/job_results.txt` |
| `session/leftover-processes.ts` | `leftover_tracker` | `fixtures/job_results.txt` |
| `session/yield-queue.ts`, `bash-runner.ts` | `yield_queue`, `bash_runner` | `session_tests` |
| `tools/tool-interceptor.ts` | `tool_interceptor` | `fixtures/rewrites.txt`: 3,966 calls; `rewrites_tests` |
| `tools/bash-apply-patch.ts`, `bash-worktree-rewrite.ts`, `bash-pty-selection.ts` | `shell_rewrites` | the same |
| `tools/shell-commands.ts`; `persistedShellTrace` of `shell-viz.ts` | `shell_commands` | the same |
| `exec/file-change-privacy.ts` (`change_privacy.rs`), without the places of the session that runs | `file_change_privacy` | `file_change_privacy_tests` |
| `tools/file-changes.ts` | `file_changes` | `fixtures/file_changes.txt`: 1,516 calls |
| `cli/ps-model.ts` | `ps_model` | the same |
| `ssh/utils.ts`, `config-writer.ts` | `ssh_config` | `ssh_tests` |
| `ssh/connection-manager.ts`, `file-transfer.ts` | `ssh_connection`, `ssh_transfer` | `ssh_tests`: a program in the place of `ssh` that runs the commands here |
| `exec/bash-executor.ts`, foreground commands | `bash_executor`, `session_shells`, `bash_engine` | `bash_engine_tests`, `bash_tool_tests` |
| `#sessionSeed`, `#runOnTerminal` of `tools/bash.ts`, `tools/bash-interactive.ts`, `shellProcessCommand` | `terminal_command` | `terminal_command_tests`: real terminals and a scripted user; `omb_shell_host/oracle/shell_process.py` with `GIT_JUDGE=1` for the built program |
| `launch/services.ts`, the service part of `tools/bash.ts`, `o2ctl/index.ts`, `services.ts`, `usage.ts` | `services`, `service_command` | `service_command_tests`: a daemon that writes down its requests; `omb_ca_daemon/session_services_tests`: the real one |
| `exec/non-interactive-env.ts`, `session-processes.ts` | the same names | `bash_tool_tests` |
| `crates/shell/src/git/guard.rs` (`bash.gitGuard`) | `git_guard`, `git_guard_text` (tables and messages, taken over by a script), `git_review` | `git_guard_tests`: upstream's tables and scenarios in real repositories |
| `utils/shell-snapshot.ts`, `shell-snapshot-fn-env.sh` | `shell_snapshot`, `shell_snapshot_script` (upstream's scripts as they are) | `bash_tool_tests` |

`tools/line-ranges.ts` is in `omb_ca_contract_data`.

## Missing

`omb_ca_cli` gives `async.maxJobs` to the board; nothing here reads it.

**`bash`:**

- `notify` without `name` is refused in `run_bash_tool`, which has no jobs.
- `pty`: works where `Consoles.Live` is provided, the interface has a console (`Ui.can(.Console)`) and the program answers `omb_utils.SHELL_PROCESS_SELECTOR`; elsewhere it is ignored with upstream's notice. See "Commands on a terminal".
- `cmd &` is no job: the children of a command are not followed, and their output is lost once the command has ended (`shell-job-controller.ts`). It needs the embedded shell.
- A question to the user inside a command does not move the call to the background, since there are no tool commands.
- Tool commands, `apply_patch` as a command, addresses as paths and as working directory: they need the embedded shell (`omb_shell_vm`). An address in `cd <address> && ..` is refused; elsewhere bash sees it as a file name.
- Traces of the run, pictures in its output, rewriting of paths into a worktree, dropping GitHub caches after a command, the Spotlight.
- `prompts/bash.md` says what this version can do, so its text differs from upstream's. The parts for the embedded shell are in it under `embeddedShell`.

**Whole files of the slice:**

| Upstream | Why |
|---|---|
| `exec/shell-job-controller.ts`, `shellMounts` of `shell-process.ts` | they serve the embedded shell: children of a command as jobs, addresses as paths in a shell process |
| `exec/tool-cli.ts`, `tool-command-host.ts`, `tools/tool-commands.ts` | tools as commands need the embedded shell |
| the rest of `tools/shell-viz.ts` | draws a run with the native visualization |
| `tools/run-scope.ts` | bookkeeping of JavaScript promises in the worker that runs the user's scripts |

**Judge:** `ToolJudge` has no implementation with a model here; `ToolJudge.None` lets every call pass that only a question could turn away.

**Built but not yet used by `bash`:** `apply_patch_shell_input`, `rewrite_git_worktree_add` and the functions on traces. What they lead to is among the missing parts above.

**Jobs:**

- Killing an agent together with its job (`cancelAgentRegistration`, `stopAgentRun`) and the list of agents without a job: the roster of agents belongs to `ca_registry`. `agent_run_of` says which agent to end, and `build_result` takes the list.
- Live widgets and captions, and the step of a shell trace. `JobEvent.Changed` tells a widget when to look.
- The tool `wait` itself is in `omb_ca_task`. What it shows is here: `elapsed_tails`, `build_result`, `undelivered`.

**Files not ported yet:** `cli/ps-model.ts` (only `collapseCommand` is here), `shell-job-controller.ts`, `tool-cli.ts`, `tool-command-host.ts`, `ssh/*`, `tools/bash-apply-patch.ts`, `bash-pty-selection.ts`, `bash-worktree-rewrite.ts`, `run-scope.ts`, `shell-commands.ts`, `shell-viz.ts`, `tool-commands.ts`, `tool-interceptor.ts`, and the table of remembered approvals in `approval-cache.ts`.

**Shortened output** (`shortened_output.blood`, `shellMinimizer.*`), where it differs:

- The parts of a chain such as `make; git log` are not shortened. omp runs them one by one; an installed bash would lose state between them, such as `set -e`. A leading `cd dir &&` is no such chain, because it becomes the working directory.
- `shellMinimizer.settingsPath` counts only in the user's own settings: its filters can put any text in the place of what a command wrote. What is wrong with the file stands below the output; omp writes it to its standard error.

**direnv** (`project_env.blood`, `bash.direnv`), where it differs:

- **Deliberate: an `.envrc` runs only after the user has allowed omb to load it**, besides `direnv allow`. omp asks nobody. omb asks on the screen at the start of a session when direnv allows the file, shows the whole of it, and asks again when that changes; a yes counts only once the last row was on the screen. A file of more than 1000 lines or 64 KB, or one that is not UTF-8, is refused, and omb says why; with `-p` it says that commands run without it. The answers are in `project-trust.json`.
- With `OMP_UNTRUSTED_PROJECT=1` none is loaded and nobody is asked, also when it was allowed before. omp loads it.
- omb runs the installed `direnv`, and without one it does nothing. omp has its own.
- `bash.direnv` has to be `auto` in the user's own settings too: a project can turn it off, not on.
- An `.env` without an `.envrc` is not loaded (`load_dotenv` of direnv's settings).
- Variables whose names begin with `PI_`, `OMP_` or `OMB_` do not come from a project: the guard of git is among them.
- Services (`name`) start without the project's variables.
- **With `secrets.enabled: on` the values that an `.envrc` sets are hidden like those of omb's own environment**, by the same rules, before a command gets them and each time they are loaded. omp looks only in its own environment. For that omb loads an `.envrc` that is already allowed before the first request of a session, and right after a yes; the request waits for it, at most `bash.direnvLoadTimeoutMs`. If that fails, the request goes on, and a placeholder of an earlier run stands for nothing until a command has loaded the file: `write` then puts the placeholder itself into the file, as omp does with one that it cannot resolve.
- Commands get none of direnv's notes for itself (`DIRENV_DIFF`, `DIRENV_WATCHES` and the like), neither with the variables of an `.envrc` nor from a shell with direnv that omb was started in. omp passes them on, and all values can be read from `DIRENV_DIFF`. A command that calls `direnv` itself therefore begins without a state: `direnv exec` and `direnv export` load the `.envrc` of a directory as in a new shell, but direnv cannot take back what another one has set.

- `UrlFiles.Host` refuses addresses, because `omb_ca_urls` does not exist yet.
- zsh: `omb_shell_syntax` has no zsh grammar, so `bash.patterns` never allow a command there and it always asks.
- Skipped: Windows, WSL and macOS branches.

## Behaviour that differs

**A `deny` in `tools.approval` under a server tool's old name** stands before any other policy under its new name. In omp the new name comes first, and a project could write one there.

**`toolInterceptor.rules` of a project** come after the user's and go to the judge in a request of their own. omp sends all questions in one request; when that fails, none of them turns a call away. A request with only the user's questions that fails still turns nothing away, as in omp.

**The files that a command changed** (`command_changes.blood`; `tools/file-changes.ts`, `exec/file-change-privacy.ts`). With omb's own shell a call of `bash` lists them in `details.changes`, and the journal gets them as `bash`, so that `commit` knows them. The model hears nothing of them. `sh()` of a cell and a command behind `!` do the same.

- The setting `bash.trackChanges`, which omp lacks, says which. Only the user's settings and runtime changes count.
- **`own`, the default: redirections and utilities of omb's shell.** When other programs ran too, a line below the cards says that their files are not listed (`details.changesUnseen`). None of these is in the journal, so `commit` asks about them.
- **A file that somebody writes into when the command is already done with it gets its card, but no line in the journal**, and `commit` asks about it: the lines cannot be told apart. With `own` that somebody can be a program of the same command, as in `echo a > x; formatter x`. omb compares size, times and inode with those of the moment when the redirection was closed or the utility ended. What is written into the file before that counts to the command. omp counts all of it to the agent. A write through `mmap` into a page that was written before changes no time, so omb does not see it.
- **So it is with content that a command only brings from elsewhere**: what `mv`, `cp`, `ln`, `rsync`, `tar`, `gunzip` and `unzstd` put somewhere, and a file that ends up with just the content of another one that the shell or a utility has read, as after `cat notes.md.bak > notes.md`. The lines can be the user's. `commit` then asks also after the agent has moved its own files, unless the same command had written them. Still counted to the command is what only holds such content among other text (`cat a b > c`, `cat a >> b`, `split`), what a filter makes of it (`zcat a.gz > b`, `base64 -d`), and what comes from a program that omb does not see reading, as in `git show stash@{0}:a > a`; with `all` also what a program such as `/bin/cp` writes.
- **`all`, an experiment on Linux: the programs too**, each with its change, as omp does it by default. The kernel holds every write of the command's programs until omb has looked at the file (`omb_shell_sys`'s `PARITY.md` has the limits). **Such a program cannot raise its rights**: `sudo`, `ping`, `crontab` or `fusermount` below a script fail or do less, and so they do for as long as a server lives that the command has left running. omb does not watch a command that names such a program, or `tmux`, `screen`, `zellij`, `podman`, `strace` and the like. When one was started all the same, the result names it and the setting. omp leaves out only a program that is itself set-user-ID, and says nothing.
- Only files in the session's folders and there in a checkout are told, and none in `tools.restrictedFolders`. omp tells of all checkouts.
- What is private stays so when the command moves, links or copies it, for as long as that command runs. `cat .env > x.txt` is told.
- Secrets are taken out of both texts before they are compared. omp puts them into the card as they are.
- **The changes of a command that goes on in the background are not listed**, and the card says so. The journal lacks them too, so `commit` asks about them. omp shows them with the job. Services, commands on a terminal and `o2ctl` are never looked at.
- When omb had to stop looking, `details.changesMissed` says so. omp says nothing.
- For a command behind `!` the cards are in `meta` of its entry in the session, where omp passes over them. omp shows none.
- With the installed bash there are no such lists.

**What is left of a long result.** `post_process_tool_result` also says which lines of the tool's text the model gets whole (omp since `5b0768e45`, after 19.8.11), so that `edit` accepts only those.

**Which shell.** omp runs commands in its embedded shell. omb defaults to `bash.engine: embedded-process`, which runs each shell in a separate process (`omb __omp_worker_shell_room`). `embedded` runs the same shell inside omb. `bash` uses the installed bash. `OMB_SHELL_ENGINE` overrides the setting for one start and accepts the same three values. An invalid value stops startup. Only the user's settings and runtime changes count, not project settings or `--config`. A session and its agents keep the same choice until the session ends.

The worker receives only `TMPDIR` from omb. The shell receives its own environment in the first frame. If the worker executable is unavailable at session startup, omb prints one warning and uses `embedded` for that session. If a worker dies, omb reports why and discards the lost shell. The next command opens a fresh worker. omb does not replay the interrupted command or restore the lost shell state.

A result of the embedded shell has `shellEngine: "embedded"` in its details, a field that omp does not write; the model does not see it. Approval, `bash.gitGuard`, leftover processes and the limits of the output are the same code for both, and `embedded_engine_tests` runs the stories of the other tests with it. What the embedded shell may signal is in `omb_shell_host`'s `PARITY.md`. With it:

- Traps, jobs, descriptors above 2, `set -x` and `$!` go on to the next command, as in omp; `set -e` does not. The description of the tool says so.
- A second command beside a first gives back what it changed (`adopt`), as in omp.
- What the shell itself starts with `nohup` or `setsid` goes on when a command is stopped, as in omp, with all that it has started. `setsid` inside of a program, as in `bash -c 'setsid ..'`, is the program of the machine, and what it starts ends with the command. The first ones have `OMB_DETACHED=<number of the shell's process>` in their environment, which omp does not set: a stop tells by it whose a process without parents is. Those of `setsid` have `OMB_OWN_SESSION` with the same number too: they are daemons, see below.
- The guard also judges `command git` and git in functions of the user's own.
- The shell keeps an inherited `SHELL` in the environment. If it is unset, the shell uses the passwd entry without exporting it, as bash does. It keeps `OLDPWD` for itself. As in bash, `$_` is the last argument of the previous simple command, while a program gets its execution path as `_` in its environment.
- Foreground programs killed by a signal print bash's job notice on the enclosing stderr. Cancellation waits for the actual child outcome before reporting it. A child that catches TERM and exits normally prints no signal notice.
- `kill` reaches only what the shell started.
- A shell that is closed while its jobs run stays until they end, as in omp, and an in-process shell keeps its two task slots until then.
- An in-process shell takes two task slots. If they are not free, opening or copying the shell waits until slots are free or the call is stopped. A worker shell holds no task slots in omb between commands.
- Tool commands, addresses as paths, jobs of `cmd &` and the shortened output are refused with an error there too.

**The installed bash: a new one for each command.**

- On macOS, with no `shellPath` and a non-Bash login shell, omb looks for `bash` on `PATH`, then uses `/bin/bash`. Bash 3.2 supports indexed arrays but not `declare -A`. It does not call `command_not_found_handle`. An unknown command exits with status 127.
- Before Bash 4.4 on macOS, the git guard changes options in a subshell. A direct child reports the caller's PID before the guard starts that subshell.

- Kept between commands: variables with their attributes, functions, aliases, `shopt` and `set -o` options, `umask`, the directory. Not kept: `set -e`, `-x`, `-v`, traps, the job table, open descriptors, history, and variables bash manages (`SECONDS`, `RANDOM`, `DIRSTACK`, ..).
- A command that replaces the shell (`exec`), kills it or sets its own `EXIT` trap leaves the state as it was before.
- Two commands at once: the second starts from a copy of the state, and what it sets is always lost, which the result says. The embedded shell and upstream take it over.
- What a background process prints after its command has ended is read and thrown away, so that it can go on writing.
- A reader that takes no output holds the command up, but never past its limit or a stop; what it did not take is then dropped.
- Stopping a command asks with `TERM` first and kills after a pause. Its processes are held with `STOP` while they are looked for. Both engines do this with the same code (`omb_shell_sys.Ending`).

**What commands leave running (`cmd &`), with both engines.** After a print run it goes on, as in omp. The end of an interactive session ends it, `nohup` included (`end_leftovers`), but no service of any project, and nothing when omb's daemon cannot say what its services are. So does the end of an agent that such a session started, for its own commands. When the main agent of an interactive session stops, it hears once of each process that is neither a service nor a running job's (`LeftoverTracker.look`), and goes on.

What is left alone is a daemon: a process that has gone into a session of its own. The programs that an embedded shell starts lead sessions too, so omb counts as the shell's own those whose parent is omb or, with `embedded-process`, the process of one of omb's shells, as `OMB_SHELL_PROCESS=<omb>.<process>.<shell>` in their environment says. A shell that is closed says before which programs it leaves running, so that they are still found when init is their parent.

- Deliberate: what the shell's own `setsid` starts is a daemon as well, with every engine. omp tells the agent of it and ends it with the session.
- When the process of a shell dies or has to be killed, all that it started ends with it, but for `nohup` and `setsid`. Of those of `nohup` nobody hears any more, and they go on after the session: nothing tells them from a daemon that they have started.

macOS can hide the environment of Apple programs. Before reaping Bash, omb records the PID and start time of survivors in the command's private group or session. The embedded shell tracks the programs it starts, including those of a closed shell with live jobs. Cleanup checks these identities and follows parent, group and session links. A process with a hidden mark that loses all these links before omb sees it cannot be recovered. Another omb process cannot recover these records after a crash.

**Jobs.**

- Who starts a job runs it, in a task of its own, and says when it has ended. A callback (`onRetire`, a cleanup of kept files) is an event here; the manager removes no files.
- A result is pushed into the owner's channel; the owner answers `push_done` or `push_failed`. Upstream waits for the promise its sink returns.
- An owner that closes its door while a result is on its way gets it no more, and it is not tried again.
- What fires at a time (retries, groups, forgetting) fires at the next `edit` or within the wait of `serve_jobs`. Signals of a call are looked at every 20 ms.
- Without a place for another job or task, a `bash` call waits for its command. A call that has returned still shows new output on its card, until the agent's run ends.
- **On purpose:** the owner of a job that the user stopped (`x` or `s` in `/hub`, `/jobs kill`) gets a result that says so and that the work is not to be started again unless the user asks. In the session at the top it waits for the next prompt: a stop starts no request by itself. An agent that waited for its own job goes on with it, since its work is under way. A service that the user stops is reported to nobody; the model sees it when it looks. The screen says that he stopped it, by `stoppedByUser` in the details of the message; omp shows it as failed or cancelled and ignores that field. In omp it reads of a failed job, or of nothing.
- **`proc://<id>/kill` waits for the command of the job**, for two seconds at most: `TERM` comes at once, `KILL` after a second. omp does so for what a command left with `&`, which is no job here, and says of the command itself at once that it is cancelled. When the user stops the call meanwhile, the end of the killed job is told to nobody; omp sends it, which starts a turn that the user has not asked for.
- Owners with the same number of jobs are listed by their letters, not by the rules of a language.
- The log lines of the job manager have one field, `details` (`jobId=.. attempt=.. error=..`), where omp has one for each: a log field borrows its texts, and Blood builds no list of loans in a loop.

**Services.**

- `o2ctl` is no command of the shell. A `bash` call that consists of one `o2ctl` command with plain words is carried out by the tool; with a pipe, a redirection, a variable or another command it is refused with that reason. `%job` is refused too: give the process number.
- Looking for services starts no daemon. When the last one was killed while services ran, `proc://` says which, and `o2ctl services` or the next start brings it back.
- An agent below the session may change only services that it started.
- A service has no `OMP_BASH_SESSION`, so the end of the session does not take it for a process that was left over. The daemon takes that variable, `OMB_SHELL_PROCESS` and `OMB_EVAL_KERNEL` from every unit and shared MCP server (`outliving_variables`): an omb that runs in the shell or in a cell of another omb or of omp has inherited them, and what it starts there for good must not end with that one. `OMPCODE` comes in their place if it is not there, since commands with credentials refuse to run in what an agent has started, and in a cell only the mark says so.
- `ready` is waited for in steps of 250 ms.
- Without the variables and functions of the session's shell, a service still starts, and the result says so.

**`bash.gitGuard`.** The judgement is upstream's. How a command gets there differs:

- Upstream's shell has `git` built in. Here a read-only function stands in its place, which asks the engine and waits. A function `git` of the user's own is not used while the setting is on.
- **Nobody is asked because of it**, in no approval mode: git is judged where it runs, and what may not run is refused with the reason, as in upstream.
- `command git` is judged like `git`, also when a variable holds one of the words, and so is `builtin command git` in omb's own shell. With `bash.engine: bash` a second function takes the place of `command`, also for a function or an alias that an earlier command made; `builtin command git` cannot be judged there, so a call in which it would throw work away does not run at all, and the model reads how to write it.
- Only what stands where a command stands counts. The text of a heredoc, a comment or an argument is no command.
- **Git that another command starts.** omp's shell runs `timeout`, `nohup`, `setsid`, `env`, `xargs`, `find -exec`, `fd -x`, `flock`, `ifne`, `entr`, `watchexec`, `direnv exec`, `bash`, `sh` and `zsh` itself, and so sees the git behind them. omb starts the programs, and changes what they start (`omb_shell_host.Reroute`): in front of git stands omb, `omb __omp_worker_guarded_command git ..`, which judges the command where it runs, with its last arguments, and becomes git when it may run. It also stands in front of a shell, and gives that shell functions which do the same. That is so with every engine, in services, on terminals and in the background, also after the command has ended.
- **Which shells get functions.** Only one that has git in reach, and only for the commands that need one. omb reads the text of `-c` or the script, and every file that it calls (`bash x.sh`) or sources by a plain name, at any depth. It runs none of them and opens only regular files: at most 40, of 256 KiB each and 1 MiB together. What it cannot read or follow counts as git: a file that is missing, a name in a variable (`. "$lib"`), a relative name after `cd "$dir"`, input from a pipe, text that is no bash, and a script that the same text may have written before it calls it (`cp new.sh run.sh && bash run.sh`). Functions that a shell gets by the environment (`export -f`) are read like its text. When a command begins with a variable or a list (`$T git stash`, `"${cmd[@]}"`), it may be every starter and shell that stands in a value or an argument of the text. A starter that is not installed gets no function, so that `command -v fdfind` tells the truth; only where the text itself sets `PATH` and has the starter in front of git it gets one all the same. Without git in reach nothing is changed.
- What a shell with functions shows of them: `type git` says that it is a function, and a message about the text of `sh -c` counts one line more. A bash gets them through `BASH_ENV`, has the user's own `BASH_ENV` back before its first line, and hands nothing on: hooks, `./x.sh` and services below it start as ever. `sh script` sees `$0` with a `./` in front. A bash with `--posix`, `-p` or `-l` gets them as `sh` does, in front of its text.
- **Not judged**, but in omp:
  - git whose name comes only from data: `x=gi; ${x}t stash`, `eval "$x"`, or `xargs -a list env` where only `list` says `git`.
  - git behind `system()` of `awk` and `perl`, when such a program of the machine runs them: in a script, in the background or with `bash.engine: bash`.
  - a shell with `-i`, and a bash that reads what a person types.
  - `$(command -v git) stash` in omb's own shell, where that is a path. omp gives the name.
- **Judged in omb only:** `nice git ..`, `timeout 60 git .. &`, `nohup sh -c 'git ..' &`, and, with `bash.engine: bash`, git behind `env -i`, which takes away the variable that turns the guard on.
- **`kill $!`.** A function that runs in the background is a shell that waits for its program, and `$!` is that shell. In a script without git in reach, and for what does not start git, there is no function, so `kill $!` is as ever. Where there is one, as in `timeout 60 git fetch & kill $!`, the shell hands `TERM` and `HUP` on to the program and ends with it, on Linux. This stays wrong: `kill -9 $!` ends only that shell and the program goes on, and on macOS so does every `kill $!` of such a job.
- Git by its path, behind `exec`, in a script that is started by its own name (`./save.sh`), or started by any other program is not judged, as in upstream.
- `packages/omb/oracle/guard_verdicts.py` gives omp 19.9.1 and omb the same command lines and compares what became of the files. It also plays what must work in spite of the guard: hooks, programs below a script, names that are no UTF-8, and `kill $!`.
- Text that is typed into a running program (`proc://`) is refused when one of its commands is git that the guard would judge. The model reads that it can run it with the tool `bash`. Everything else is typed, also when it has a `$`, a backslash or control keys.
- Git that is still running in the background after its shell command has ended is refused.

**Commands on a terminal** (`pty: true`).

- They run in omb's own shell as a process, also when the engine is `bash`: only that shell starts from the state of the session's.
- A process shell judges git like the session's shell, and `omb_shell_host` compares both on the same commands. Git by its path is judged in neither, as in upstream.
- When the state of the session's shell cannot be read, the command runs without it, the Git guard stays on, and the result says so. Upstream writes that to its log.
- No directory for the files of a shell is used that somebody else has made: the call fails, or, for the snapshot of the user's functions, commands run without it. omp uses what it finds.
- The files with that state are in a directory that only the user can read; upstream puts them into the common one. Variables that are not UTF-8 are changed to it.
- The command gets the variables that it would get without a terminal, and `TERM`. For a guard such as `PAGER=cat` it gets the user's own value; `GPG_TTY` is left out, because it names the terminal that omb draws on. omp gives it all of its own variables, those from the project's dotenv files too, which `bash` withholds without a terminal.
- What is typed goes to the command alone. What the terminal echoes is part of the output and is saved with it, as in upstream.
- Pictures in the output are saved, and the output names the files. The model does not get the pictures themselves.
- Missing: addresses as paths, the line on the daemon's board. The notice that a console waits is up to the interface, which gets `Waits`.

**Approval.**

- **Rules vouch for less** (`script_programs`, omb's own). An `allow` rule such as `sed *` does not cover a call that starts another program or writes or deletes a file its name does not suggest; the user is asked. Upstream would run these: sed scripts with `e`, `w`, `W` or those flags of `s`, `-f`, and `-i` with a suffix; awk with `system`, pipes, output to a file, `@`, `-f` and GNU's other options; `find -delete`, `-fprint*`, `-fls`; `fd -x`, `-X`; `rg --hostname-bin`; `sort -o`; `uniq` with two files; `rsync -e`; `ast-grep new`, and `-U`, `--update-all` and `-i` of its other commands; and `flock`, `watch`, `parallel` and other programs that run a command. A script that cannot be judged counts as one of these. `sed -i` without a suffix stays covered.
- Not looked at: programs whose purpose is to write (`tee`, `sd`, `cp`), and editors, `make`, `ssh` and others that can start programs by their files or settings. A rule for them covers all they do.
- Empty `approval_details` means that the arguments are shown. Upstream tells an empty list from none.
- An answer that comes up to 20 ms after the call was stopped is taken as given; the call has ended by then.
- `is_approval_public_url` is `false` for every scheme but `http` and `https`.
- A path is judged with the spaces around it. No tool takes them off, so ` local://../.git/config` is a file below the working directory. omp judges it as the address.
- Each decision is reported through `ApprovalReports`; the session writes the record.
- Grants for one conversation need its id. Upstream makes a store that nobody shares when there is none.
- The listing of a folder reads the whole folder before it takes the first 200 names.

**Rules about tool calls.** Whoever implements `ToolJudge` cuts the content for the judge (`Tokens.cut_for_jev`), and returns when its signal fires; the check does not go on without it. "No judge" is logged once for each `ToolJudge.None`.

**Cards for changed files.** A text that is cut in the middle of a character outside the BMP loses that character; JavaScript keeps half of it.

**Traces.** Offsets and indices are clamped to the text. Upstream counts a negative offset from the end.

**SSH.**

- `ssh` must be on `PATH`. It uses its own keys, agents and `ssh_config`. Control socket paths, including the temporary suffix and terminating NUL, must fit in 104 bytes on macOS and 108 on Linux.
- A master of ours that `close_all_connections` does not reach (after a crash, for example) ends an hour after its last use. Upstream has the same limit but registers the cleanup itself; here the program calls it.
- When two tasks ask for the same host and the first fails to connect, the second tries again. Upstream gives both the first error.
- The directory of the sockets must be the user's own in every case. Upstream checks that only below `/tmp`.
- `ssh.json` that is no object, or whose `hosts` is none, is an error and stays as it is.
- `add_ssh_host` refuses an address or a user name that begins with `-`, which `ssh` would read as an option. omp writes it, and refuses it when it connects.
- An answer longer than the file part that was asked for is an error.

**Results.**

- **The list of jobs keeps the output of a job without its secrets.** `wait`, `proc://<id>/streams` and `notify` cut lines; upstream hides secrets in the cut ones and leaves a part of one that lay across a cut, and nothing hides one of several lines, such as a private key. omb hides them when the output comes in, and before each call of a tool those that became known since. Once a secret is known, a line can be read when it has ended and cannot be the beginning of a longer secret; after two seconds, or 64 KB, it can be read all the same, and if the rest of the secret comes later, the list is looked through again; `notify` may have told of such a line by then. Only eight or more characters of a secret that is known by its value stay out of sight for good. A secret of several lines counts as one line, and the sizes are those without the secrets. A pattern of `notify` sees the placeholder.
- `post_process_tool_result` redacts only the text it saves. Whoever dispatches the call redacts the result.
- Size limits are whole bytes: a setting such as 0.2 KB is rounded down.
- Members of an object whose names are numbers keep their order; JavaScript puts them first.
- `:-N` with N above 2^53 is read as 2^53.

**Snapshots.** A `.bashrc` that takes longer than two seconds is ended with everything it started; upstream ends only the shell.

## Tests of upstream

Ported: `path-utils-dotdot-selector`, `shell-tokenize`, `bash-interceptor`, `session-process-ownership`, `shell-snapshot`, `non-interactive-env`, `async-job-id`, `async-job-manager`, `wait-output-source`, `yield-queue`, `async-yield-queue`, the second case of `async-job-snapshot-completion`, `bash-pty-selection`, the store part of `approval-cached-mode`, the rules part of `tool-interceptor` (as recorded calls), `ssh/*`, `ssh-control-path`, of `bash-failure-result` those about outcomes, identities, deadlines, stopping, pipelines and `exit`, and of 19.9.1:

- `bash-job-lifecycle`: a short command leaves no job; a command in the background is listed with its deadline and knows its session and call; a killed one may clean up after `TERM`, is reported once, with its output, and nothing comes later; the result is what came out of the pipes (`bash_jobs_tests`, with both engines).
- `bash-tool-commands`: `o2ctl services` as a call of its own (`service_command_tests`), and a service that cleans up after `TERM` (`units_tests` of `omb_ca_daemon`).
- `tools/proc-service`: what a kill says (`fixtures/job_results.txt`, `wait_tests` of `omb_ca_task`).

| Not ported | Why |
|---|---|
| `non-interactive-env`: Windows and macOS cases; dotenv values | not this platform; `omb_utils` has the dotenv filter |
| `bash-failure-result`: traces, `skill://` | those parts are missing |
| `bash-failure-result`: a session that changes before the call runs | `ToolEnv` is a value that the call keeps |
| `bash-executor`: traces, pictures, zsh, fish | those parts are missing |
| `bash-executor`: minimizer, direnv | `bash_tool_tests` and `project_env_tests` have the cases that hold for an installed bash |
| `bash-executor`: a stalled native shell | there is no native shell |
| `async-job-manager`: the part with the tool `wait` | the tool is in `omb_ca_task` |
| `bash-detach-background`, `capture-background`, `async-job-snapshot-completion` (first case): children of a command | what `&` leaves is no job here; `bash_jobs_tests` has the cases about the command itself |
| `bash-job-lifecycle`: a refusal at capacity, survivors of a launcher, a child that is handed on, a child's deadline, external hosts (2), children in `sh()` of a cell, a child whose output is still being saved, files with the output of a child (3), a silent child | the same: 14 of the 19 cases are about children with `&` |
| `bash-job-lifecycle`: a command without a time in a strict scope | omb has no such scope |
| `bash-tool-commands`: all but what is named above | tools as commands need mounted tools, which omb has not; what `sh()` of a cell may do belongs to `omb_ca_eval` |
| `async-notify` | in `omb_ca_contract_api` |
| `agent-session-*`, `sdk-async-job-manager-singleton`, `extension-context-async-jobs`, `status-line-background-jobs`, `job-widgets/bash-widget`, `wait-structured` | they test the session, the extensions or the interface around the jobs |
| `tool-cli`, `run-scope` | those parts are missing |
| `connection-manager`: Windows on this side | not this platform |
| `ssh-control-path`: `assertOwnerPrivateDir` | in `omb_ca_util` |
| `tool-interceptor`: `ExtensionToolWrapper`, speculation, `EvalTool`, settings | they test those parts |
| `approval-cached-mode`: prompts and extensions; `search-approval-targets` | the prompts are in `approval_tests`; the others test search tools and extensions |
| `eval/file-changes` | tests how `eval` sees changes; the cards are compared by recorded calls |
| `ps-top`, `shell-viz-state`, `tool-shell-trace` | they test the interface |
| `shell-commands`: runs in the embedded shell | recorded traces take their place |
