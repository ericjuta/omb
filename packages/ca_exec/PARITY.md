# Parity with upstream `packages/coding-agent`, slice A4

This is the first part: what print mode needs. Fixtures were recorded with Bun 1.5.0. The state handling of `bash_engine` was written from bash's manual and the behaviour of the installed bash, not from upstream's shell.

## What is here

| Upstream | Here | Checked by |
|---|---|---|
| `tools/path-utils.ts` | `path_rules`, `path_files` | `fixtures/paths.txt`: 22,080 calls |
| `tools/shell-tokenize.ts` | `shell_tokenize` | `fixtures/shell_tokens.txt`: 20,320 calls |
| `tools/bash-approval-policy.ts` | `bash_approval`, `bash_reinterpret`, `critical_commands` | `fixtures/bash_approval.txt`, `shell_arguments.txt` |
| (omb's own) | `script_programs` | `script_programs_tests` |
| `tools/bash-interceptor.ts` | `bash_interceptor` | `fixtures/bash_interceptor.txt` |
| `tools/approval.ts`, `approval-targets.ts`, `approval-cache.ts` (without its database) | `approval`, `approval_targets`, `approval_prompt`, `approval_request` | `fixtures/`, `approval_tests` |
| `tools/output-meta.ts`, `tool-result.ts` | `output_meta` | `fixtures/output_meta.txt`: 2,713 calls |
| `tools/bash.ts`, foreground calls | `bash_tool` | `bash_tool_tests` |
| `exec/bash-executor.ts`, foreground commands | `bash_executor`, `session_shells`, `bash_engine` | `bash_engine_tests`, `bash_tool_tests` |
| `exec/non-interactive-env.ts`, `session-processes.ts` | the same names | `bash_tool_tests` |
| `crates/shell/src/git/guard.rs` (`bash.gitGuard`) | `git_guard`, `git_guard_text` (tables and messages, taken over by a script), `git_review` | `git_guard_tests`: upstream's tables and scenarios in real repositories |
| `utils/shell-snapshot.ts`, `shell-snapshot-fn-env.sh` | `shell_snapshot`, `shell_snapshot_script` (upstream's scripts as they are) | `bash_tool_tests` |

`tools/line-ranges.ts` is in `omb_ca_contract_data`.

## Missing

`bash.direnv` and `shellMinimizer` have no effect; they change output and environment, not permission.

**`bash`:**

- `name`, `notify`: refused with upstream's words for a session without them. `pty`, `ready`: ignored with a notice in the result.
- Background jobs, moving a slow call to the background, and `detach`: a call lasts until its command ends or its deadline comes.
- Tool commands, `apply_patch` as a command, addresses as paths and as working directory: they need the embedded shell (`omb_shell_vm`). An address in `cd <address> && ..` is refused; elsewhere bash sees it as a file name.
- Traces of the run, lists of files it changed, pictures in its output, shortened output (`shellMinimizer`), rewriting of paths into a worktree, dropping GitHub caches after a command, the Spotlight.
- `prompts/bash.md` says what this version can do, so its text differs from upstream's. The parts for the embedded shell are in it under `embeddedShell`.

**Files not ported yet:** `async/*`, `cli/ps-model.ts`, `exec/direnv.ts`, `file-change-privacy.ts`, `shell-job-controller.ts`, `shell-process*.ts`, `tool-cli.ts`, `tool-command-host.ts`, `session/async-job-*.ts`, `bash-runner.ts`, `leftover-processes.ts`, `yield-queue.ts`, `ssh/*`, `tools/bash-apply-patch.ts`, `bash-pty-selection.ts`, `bash-worktree-rewrite.ts`, `run-scope.ts`, `shell-commands.ts`, `shell-viz.ts`, `tool-commands.ts`, `tool-interceptor.ts`, and the table of remembered approvals in `approval-cache.ts`.

- `UrlFiles.Host` refuses addresses, because `omb_ca_urls` does not exist yet.
- zsh: `omb_shell_syntax` has no zsh grammar, so `bash.patterns` never allow a command there and it always asks.
- Skipped: Windows, WSL and macOS branches.

## Behaviour that differs

**The shell is a new bash for each command.**

- Kept between commands: variables with their attributes, functions, aliases, `shopt` and `set -o` options, `umask`, the directory. Not kept: `set -e`, `-x`, `-v`, traps, the job table, open descriptors, history, and variables bash manages (`SECONDS`, `RANDOM`, `DIRSTACK`, ..).
- A command that replaces the shell (`exec`), kills it or sets its own `EXIT` trap leaves the state as it was before.
- Two commands at once: the second starts from a copy of the state, and what it sets is always lost. Upstream can merge it. Both say so in the result.
- What a background process prints after its command has ended is read and thrown away, so that it can go on writing.
- A reader that takes no output holds the command up, but never past its limit or a stop; what it did not take is then dropped.
- Stopping a command asks with `TERM` first and kills after a pause.

**`bash.gitGuard`.** The judgement is upstream's. How a command gets there differs:

- Upstream's shell has `git` built in. Here a read-only function stands in its place, which asks the engine and waits. A function `git` of the user's own is not used while the setting is on.
- `command git` passes by the function, so it is asked about in every mode, whatever a rule allows. An alias or function of the user's own that says `command git` is not noticed. Git by its path or started by another program is not judged; upstream does not judge it either.
- Git that is still running in the background after its shell command has ended is refused.

**Approval.**

- **Rules vouch for less** (`script_programs`, omb's own). An `allow` rule such as `sed *` does not cover a call that starts another program or writes or deletes a file its name does not suggest; the user is asked. Upstream would run these: sed scripts with `e`, `w`, `W` or those flags of `s`, `-f`, and `-i` with a suffix; awk with `system`, pipes, output to a file, `@`, `-f` and GNU's other options; `find -delete`, `-fprint*`, `-fls`; `fd -x`, `-X`; `rg --hostname-bin`; `sort -o`; `uniq` with two files; `rsync -e`; and `flock`, `watch`, `parallel` and other programs that run a command. A script that cannot be judged counts as one of these. `sed -i` without a suffix stays covered.
- Not looked at: programs whose purpose is to write (`tee`, `sd`, `cp`), and editors, `make`, `ssh` and others that can start programs by their files or settings. A rule for them covers all they do.
- Empty `approval_details` means that the arguments are shown. Upstream tells an empty list from none.
- An answer that comes up to 20 ms after the call was stopped is taken as given; the call has ended by then.
- `is_approval_public_url` is `false` for every scheme but `http` and `https`.
- Each decision is reported through `ApprovalReports`; the session writes the record.
- The listing of a folder reads the whole folder before it takes the first 200 names.

**Results.**

- `post_process_tool_result` redacts only the text it saves. Whoever dispatches the call redacts the result.
- Size limits are whole bytes: a setting such as 0.2 KB is rounded down.
- Members of an object whose names are numbers keep their order; JavaScript puts them first.
- `:-N` with N above 2^53 is read as 2^53.

**Snapshots.** A `.bashrc` that takes longer than two seconds is ended with everything it started; upstream ends only the shell.

## Tests of upstream

Ported: `path-utils-dotdot-selector`, `shell-tokenize`, `bash-interceptor`, `session-process-ownership`, `shell-snapshot`, `non-interactive-env`, and of `bash-failure-result` those about outcomes, identities, deadlines, stopping, pipelines and `exit`.

| Not ported | Why |
|---|---|
| `non-interactive-env`: Windows and macOS cases; dotenv values | not this platform; `omb_utils` has the dotenv filter |
| `bash-failure-result`: traces, shortened output, `skill://` | those parts are missing |
| `bash-failure-result`: a session that changes before the call runs | `ToolEnv` is a value that the call keeps |
| `bash-executor`: traces, pictures, minimizer, terminals, zsh, fish, direnv | those parts are missing |
| `bash-executor`: a stalled native shell | there is no native shell |
| `agent-session-*`, `async-*`, `bash-job-lifecycle`, `bash-tool-commands`, `ssh/*`, `yield-queue`, `tool-cli` and the others of this slice | they come with their modules |
