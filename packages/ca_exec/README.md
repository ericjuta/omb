# omb_ca_exec

What stands between the model and the machine: paths the model wrote, approval, the shell that runs commands, and the tool `bash`. Port of slice A4 of upstream's `packages/coding-agent`. `PARITY.md` lists what is missing and what differs.

| To | Use |
|---|---|
| resolve a path the model wrote, or split off its line selector | `PathRules.current()` and its methods (`path_rules`), `path_files` for those that look at files |
| decide about a call | `approval` (tiers, policies, modes), `approval_target_key`, `approval_prompt`; `request_approval` asks and waits, `OpenApprovals` holds the open questions |
| take a command apart | `lex_shell_command`, `tokenize_shell_segments`, `extract_leading_cd_target` |
| build a tool's result | `ToolResultBuilder`; `post_process_tool_result` is the last step of every call: it saves what is too long and writes the notice |
| offer and run `bash` | `bash_tool`, `bash_approval`, `bash_approval_details`, `run_bash_tool` |
| run a command without the tool | `execute_bash` |
| judge a git command for `bash.gitGuard` | `review_git`; the engine does it when the session's environment has `PI_GIT_GUARD` |
| end what commands left running | `list_leftover_processes`, `kill_leftover_processes` |

## Running commands

`run_bash_tool` and `execute_bash` need the bundle `BashHost`. A program provides, besides settings and the machine (`omb_vcs.Machine` is part of it):

```blood
provide {
    omb_utils.procmgr.ShellConfigCache.Live, omb_ca_exec.SessionShells.Live, omb_ca_exec.ShellSnapshots.Live, omb_ca_exec.GitReviewer.Live,
    omb_ca_contract_api.ShellEngine.Bash("/bin/bash", scratch_dir),
} { .. }
```

`ShellEngine.Bash` starts one bash for each command. An exit trap writes down what the command leaves (variables, functions, aliases, options, directory), and the next command reads it. The files are in a directory of their own below `scratch_dir`, which only the user can read; `close` removes it and nothing else. When a session ends, call `release_shell_sessions(session_id)`: it closes the shells.

Stopping a command, by its deadline, the call's signal, `abort` or `close`, ends the command and every process that descends from it: `TERM`, then `KILL`. A process counts as the same one only while its start time is the same, so a number that is used again is never hit. Processes that a command puts into the background go on after it, and `kill_leftover_processes` ends only those with this session's `OMP_BASH_SESSION`.

## Tests

`fixtures/` holds calls of upstream's own functions, recorded by `oracle/*.ts`; each script says at its top what it records. They run in a scratch home directory (`ORACLE_SCRATCH`), and `<script> <fixtures directory>` writes the files anew. The tests of the shell and the tool run real commands in the installed bash, and end only what they started.
