# omb_ca_exec

What stands between the model and the machine: paths the model wrote, approval, the shell that runs commands, and the tool `bash`. Port of slice A4 of upstream's `packages/coding-agent`. `PARITY.md` lists what is missing and what differs.

| To | Use |
|---|---|
| resolve a path the model wrote, or split off its line selector | `PathRules.current()` and its methods (`path_rules`), `path_files` for those that look at files |
| decide about a call | `approval` (tiers, policies, modes), `approval_target_key`, `approval_prompt`; `request_approval` asks and waits, `OpenApprovals` holds the open questions |
| remember approvals, for a conversation or for good | `ApprovalGrants.Stored(agent_dir, session_id)`, with one `ApprovalMemory.Live` for the program |
| turn away calls by the user's `toolInterceptor.rules` | `tool_interception`, `ToolInterception.reason` |
| reach another host | `ensure_connection`, `build_remote_command`; `read_remote_file`, `write_remote_file`, `list_remote_dir` and the others of `ssh_transfer`; `add_ssh_host` for `ssh.json` |
| show what a run did, or keep its trace | `shell_step`, `trace_commands`, `tape_highlight`, `persisted_shell_trace` |
| show files that a command changed | `FileChanges.add`, then `details` for `details.changes` |
| show the daemon's processes | `group_units`, `table_cells` |
| take a command apart | `lex_shell_command`, `tokenize_shell_segments`, `extract_leading_cd_target` |
| build a tool's result | `ToolResultBuilder`; `post_process_tool_result` is the last step of every call: it saves what is too long and writes the notice |
| offer and run `bash` | `bash_tool`, `bash_approval`, `bash_approval_details`, `run_bash_tool` |
| run `bash` calls that may go on in the background | `run_bash_tool_in_jobs`, beside `serve_bash_jobs` |
| give commands a terminal that the user drives (`pty: true`) | `Consoles.Live`, `terminal_program`, `run_worker_shell`; see below |
| start services (`name`), and serve `o2ctl services` | `has_services`, then `bash_tool` and the calls as above; see below |
| list, read, stop and change services | `list_services`, `service_logs`, `stop_service` and the others of `services` |
| run a command without the tool | `execute_bash` |
| start, follow, cancel and wait for background jobs | `JobManager`, `start_job`, `wait_for_jobs`; see below |
| say what became of jobs | `JobBoard.build_result`, `build_async_result_message`, `describe_evicted_job`; `list`, `tree`, `inspect` for the interface |
| keep messages until the agent can take them | `YieldQueue` |
| keep a command of the user out of a conversation that has moved on | `BashLedger`, `run_user_bash` |
| judge a git command for `bash.gitGuard` | `review_git`; the engine does it when the session's environment has `PI_GIT_GUARD`. `git_words.blood` finds what the functions in an installed bash cannot see. `guarded_command.blood` judges git that a program starts, in a process of its own |
| tell the agent what its commands left running, and end that with the session | `LeftoverTracker.look`, `end_leftovers`; `list_leftover_processes`, `kill_leftover_processes` |

## Running commands

`run_bash_tool` and `execute_bash` need the bundle `BashHost`. A program provides, besides settings and the machine (`omb_vcs.Machine` is part of it):

```blood
provide {
    omb_utils.procmgr.ShellConfigCache.Live, omb_ca_exec.SessionShells.Live, omb_ca_exec.ShellSnapshots.Live, omb_ca_exec.GitReviewer.Live,
    omb_ca_contract_api.ShellEngine.Bash("/bin/bash", scratch_dir),
} { .. }
```

`ShellEngine.Bash` starts one bash for each command. An exit trap writes down what the command leaves (variables, functions, aliases, options, directory), and the next command reads it. The files are in a directory of their own below `scratch_dir`, which only the user can read; `close` removes it and nothing else. When a session ends, call `release_shell_sessions(session_id)`: it closes the shells.

Stopping a command, by its deadline, the call's signal, `abort` or `close`, ends the command and every process that descends from it: `TERM`, then `KILL`. A process counts as the same one only while its start time is the same, so a number that is used again is never hit. The processes are held with `STOP` before they are asked, so that none can start another one unseen; only the engine's own child, what descends from it, and processes that began during the stop with the session's and the call's mark in their environment are held. A small `sh` beside them lets them go on if this program ends in the middle. A process that went into a session of its own before the stop, and whose parent had already ended, is left alone, as a daemon. Processes that a command puts into the background go on after it, and `kill_leftover_processes` ends only those with this session's `OMP_BASH_SESSION`. Daemons among them, which have gone into a session of their own, are not listed (`list_leftover_processes`); `PARITY.md` says how they are told from the programs of the shell.

## Commands on a terminal

`BashHost` contains `Consoles`. With `Consoles.None` no command gets a terminal, and the model does not hear of `pty`. To offer them:

1. Provide `Consoles.Live`, which needs `ConsoleParts`: an interface whose `Ui.can(.Console)` is true, `omb_utils.WorkerHost.Cli`, `omb_natives_sys.Ptys.Live` and `omb_shell_base.Bells.Live`.
2. In `main`, before anything else, call `run_worker_shell` with the words after `omb_utils.SHELL_PROCESS_SELECTOR` when that is the first word.
3. Pass `terminal_program(env) is .Some(_)` to `bash_tool` as `pty`.

The command ends with whatever ends the call: its deadline, the call's signal, a console that returns, or the end of the program, also by a signal, since the kernel then hangs up the terminal.

## Services

A service is a process that omb's daemon keeps running when no command waits for it. `BashHost` contains `Services`. With `Services.None` there are none, and the model does not hear of `name`. To offer them:

1. Provide `omb_ca_daemon`'s `Services.Desk` once for the program, above all sessions, with its two loops beside it.
2. Pass `has_services(env)` to `bash_tool` as `services`.
3. For each session: `Services.open_door(session_id, sink)`. For each `JobMail.ServiceEnded`, put it into the conversation and then call `Services.told`. At the end `Services.leave`.

- Only a start (`name`, or `o2ctl services add`) starts a daemon. Everything that can be wrong with a call is said before that.
- A service belongs to the session that started it, by the session's id, and ends with this omb unless it is persistent (`launch.persist`) or detached.
- The session at the top may stop and change every service of its project. An agent below it may do so only with those that it started, and cannot start one in the place of another's.
- The services of a running omp are shown and never touched.

## Background jobs

`JobBoard` is all the state: it neither waits nor reads a clock, so its tests give it the time. `JobManager` holds one board for a session and all agents below it. Everything goes through `JobManager.edit { board, now => .. }`; afterwards it sends what is due.

A session with background jobs does this, in this order:

1. Provide `JobManager.Live(JobBoardOptions {})` around the agent and its tools.
2. Fork `serve_jobs(stop)`. Without it nothing is tried again or forgotten in time.
3. For `bash`: make a `BashJobQueue`, fork `serve_bash_jobs(queue)`, offer `bash_tool(env, shell, true)` and call `run_bash_tool_in_jobs` with `queue.door(budget)`.
4. `JobManager.open_door(owner, sink)` for each agent. For each `JobMail.Result`, put it into the conversation (`YieldQueue`, `build_async_result_message`) and then call `push_done`; if that fails, `push_failed`.
5. At the end: `dispose_jobs(interactive)`, then `queue.end()`, join the forks, and release door and queue.

Any other work becomes a job by `start_job`: run it under `Signal.of(ticket.token())` and end with `JobTicket.settle`.

## Other hosts

Everything goes through the program `ssh`, never with a question to the user. Provide `SshState.Live` once, and call `close_all_connections` before the program ends. The first call for a host opens a master connection that later ones share, and asks the host for its system and a shell that works; the answer is kept in a file for each host. If the user's `ssh_config` names a socket for the host, that one is used, and never closed.

`write_remote_file` and `update_remote_file_if_unchanged` first bring all bytes to a file beside the target, which is removed however the command ends. They touch nothing but that file, the target, and missing directories above it.

## Tests

`fixtures/` holds calls of upstream's own functions, recorded by `oracle/*.ts`; each script says at its top what it records. They run in a scratch home directory (`ORACLE_SCRATCH`), and `<script> <fixtures directory>` writes the files anew. The tests of the shell and the tool run real commands in the installed bash, and end only what they started.
