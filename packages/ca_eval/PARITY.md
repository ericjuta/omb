# Parity with upstream `packages/coding-agent`, `eval`

Compared with omp 19.9.1. The fixtures were recorded from 19.8.11 with Bun 1.5.0 and Python 3.12.3.

| Upstream | Here | Compared by |
|---|---|---|
| `eval/py/runner.py`, `prelude.py` | the same text, in `sources.blood` | the cells of `cells_tests` |
| `tools/eval.ts`: `#runCell`, views, `log():`, notices, details | `cell`, `cell_result` | `cells_tests` |
| `eval/input.ts`: `%load` | `judged_arguments` | `cells_tests`, `pieces_tests` |
| `eval/kernel-base.ts`, `kernel-session-registry.ts`, `py/kernel.ts`, `py/executor.ts` | `kernel_hub`, `omb_natives_sys` `linked_process` | `cells_tests` (stop, time, reset, death), `eval_tests` |
| `eval/tool-bridge.ts`, `shell-helper` | `bridge_calls`, `kernel/bridge.py` | `eval_tests` |
| `eval/js/*`: worker, evaluator, prelude, rewriting of imports | upstream's own code, in the program `host.js` of `omb_ca_exthost` | `cells_tests`, `js_tests` |
| `eval/js/executor.ts`, `context-manager.ts`, `error-text.ts` | `js_kernel`, `kernel_hub` | `cells_tests`, `js_tests` |
| `tools/eval.ts`: managed jobs | `cell_jobs` | `cell_jobs_tests` |
| `eval/prelude-sync.ts`, `mcp/eval-namespace.py`, `eval-namespace.js`, the call `__mcp__` | `server_globals`, `kernel_hub`, `js_kernel`; the preludes are the same text, in `sources.blood`. Which servers have a global is in `omb_ca_mcp` | `server_globals_tests` |
| `createSkillDescriptionCompressor` of `extensibility/skill-descriptions.ts`, for servers | `hints`, `requests` | `hints_tests` |
| `eval/completion-bridge.ts` | `completion`, `requests` | `completion_tests` |
| `eval/agent-bridge.ts`, `handle-bridge.ts` | `handles` | `handles_tests`, `completion_tests` |
| `eval/workpool-bridge.ts` | `pools`; the pools are in `omb_ca_task` | `pools_tests` |
| `eval/judgment-bridge.ts`, `judgment-batch-bridge.ts` | `judging`, `requests` | `judging_tests` |
| `commit/selective/prelude-definition.ts`, `prelude.py`, `prelude.js` | `omb_ca_commit`, `bridge_calls`; the preludes are the same text, in `sources.blood` | `commit_tests`, and the stories of `omb_ca_commit` |
| `eval/touch-log.ts`, `touch-hook/*`, `js/shared/file-tracking.ts`, `exec/file-change-privacy.ts` | `changes`, with the names and places from `omb_ca_exec`, `kernel/changes.py`; `file-changes.ts` in `omb_ca_exthost` | `changes_tests`, `commit_tests` |
| `prompts/tools/eval.md`, `eval-agents.md`, `eval-judge.md`, `eval-helpers.md`, `eval-doc-topics.ts` | `EVAL_PROMPT` and `eval_docs`, without what omb lacks. A page also says what sets the number of agents, and how to wait for a pool | `pieces_tests`; `help_tests` of `omb_ca_builder` |

Ahead of the pin: the runner and the preludes are those of 19.9.1, for Python and `commit` in `sources.blood`, for JavaScript in `host.js` of `omb_ca_exthost`. With them:

- A tool that has failed gives an object with `isError`, which was called `hasError` before. In Python the attribute `isError` is `False` for one that has not. The record of a cell (the status events) keeps `hasError`, as in omp.
- `wait()` that runs out of time keeps the results of those that had ended. With `raise_errors=False` a handle that nobody knows takes its own place as an error, and the cell waits for the rest.
- `sh(timeout=5)` may take its five seconds in a cell that has less. Without a limit of its own, or with 0, the time of the cell counts.
- A task that goes on after its cell hears why it can call no tool. That `write()` goes on without asking then is not taken over: see "What a call may do".
- `commit.draft()` says where the cell is, and is refused when that makes its repository unclear. For JavaScript, omp's worker offers `__omp_process_cwd__`; here `js_kernel` defines it. The rest about `commit` is in `omb_ca_commit`.
- The description of the tool has no example any more; `help://eval/helpers` has it.

The recorder runs offline in a scratch home, with the published package in `node_modules` (`packages/ca_models/oracle/README.md`). `S` is an empty directory outside the repository, with `oracle/cells.*` and `packages/ca_contract_data/oracle/scratch_only.ts` in it:

```sh
python3 cells.py cells.json cells     # or: python3 cells.py cells.json js, for fixtures/js_cells.jsonl
<omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S PATH=/usr/bin:/bin:<bun> XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install cells.ts cells.json <omb>/packages/ca_eval/fixtures/cells.jsonl
```

## Missing

- Packages for JavaScript: `%bun add`, `%environment`, and the parameter `packages`. A cell imports what the project has.
- The worker of omp that runs in its own process when no other can be started. Without a Bun on the `PATH`, omb offers Python alone.
- The message `tool-cancel`: when a cell of JavaScript waits for a call no more, though nobody stopped the cell, the tool runs to its end.
- The helpers `archive`, `budget`, `computer`, `dsm`, `ratchet` and `torbox`, and `%environment`. The prompt does not name them, and a cell that uses one gets an error, `omb does not have ... in eval yet`. Their documents `help://eval/..` come with them.
- What programs that a cell starts by itself write is not in the journal, so `commit` shows it as unrecorded. Its document says so. omp gives the programs a hook of its own over a socket, which omb does not have. For `bash` see `omb_ca_journal`.
- The calls of `commit` and `browser` in the record of a cell: omp shows a line for each.
- `browser` has the pages of the terminal Tern only; `omb_ca_browser` lists what is missing. The prompt names it only inside Tern.
- `agent(tools=)` and `workpool(tools=)`, the tools of a cell, and `agent(merge=True)`. They are refused by name. For `isolated` see `omb_ca_task`.
- `completion(model="m1")`: models that the user names in a message. omb has no such names yet.
- The file with what a provider streamed when a completion failed, and its place in `/debug`.
- The line in the transcript that shows how far a `judge_batch()` is. `/jobs`, the tray in Tern, `proc://` and `wait` say it.
- Python that omp installs by itself. `<agent dir>/python-env` is used when it is there.
- The progress that an MCP server reports for a call. Cards for what `write()` and other tools have written for a cell: `details.changes` has what the cell itself and its `sh()` changed.
- The names of the commands in the background that a cell has started (`details.backgroundJobs`), and the note that a shell has lost output: no shell of omb hands commands over as jobs, or loses output so.
- The guard over the memory of a kernel: omp empties an idle one above 2 GB, and above 4 GB it asks the model to reset it.

## Different on purpose

**Which code starts.**
- omp looks for a Python and starts the runner in the project, with the project on the search path before the prelude runs. A `json.py` there, or in `PYTHONPATH`, can run before the first cell and without a question. omb starts Python with `-I` in a directory of its own; `PYTHONPATH` and the user's site directory come back after the setup, `PYTHONSTARTUP` and `PYTHONHOME` never. Relative entries of `PYTHONPATH` are left out. From the first cell on, a cell imports from the project like any script there.
- omp takes `.venv` or `venv` of the project. omb passes them over, and a `python.interpreter` or `eval.envPassthrough` of the project's settings too; the first cell says so and how to choose them. The environment that was active when omb was started counts, also when it lies in the project, and the first cell names it. In `PATH` relative entries and `node_modules` do not count. A relative `python.interpreter` in the user's settings is refused; omp looks for it in each project.
- The kernel gets the variables that omp's list and `eval.envPassthrough` name, and of those only what a command of `bash` gets.
- A Python that failed to start, or was not ready in 10 seconds, is not tried again while another one has the state, unless the cell asks for a reset or has no other Python to try.
- omp's text about a Python that is too old says 3.8; the runner needs 3.9.

**What a cell writes** (`changes`, `kernel/changes.py`, `file-changes.ts` of the extension host).
- omp takes a picture of a file before a write, and of all of them at the end of the cell. What the user or another agent writes into such a file while the cell runs then counts as the cell's. omb reads a file right before and right after each operation, and a write of somebody else between two of them is in neither.
- What omb cannot tell apart is left unrecorded: a file that somebody else wrote while the cell had it open, that was replaced meanwhile, or that is still open; an operation of more than 2 seconds; `os.open`, `mmap`, `dir_fd`; streams, writers, file handles and `Bun.$` of JavaScript, and a package that imports `node:fs` by names. Of JavaScript's functions with a promise or a callback only what left the very text that was to be expected, so no `Response`, no `truncate`, and not two at once on one file.
- When a cell takes the descriptor of an open file (`fileno()`, also `shutil.copy` and `subprocess` with `stdout=`), omb no longer sees each write. It then takes what is there at the end as the cell's, if the file was open for less than 2 seconds. A foreign write in that time counts as the cell's.
- For one operation, and between two calls of a cell, omb reads for at most 2 seconds, 32 M characters and 200 files. Beyond that nothing of it is recorded.
- A file is private when the path as the cell wrote it is, the real one, or what a link on the way leads to; after a move, a copy or a hard link also by the names of the other file. Then not even its name is passed on. A cell that reads such a file and writes its text into another one itself (also `Path.copy` of Python 3.14) is not found out, nor in a later cell a copy of the copy. omp asks for the paths of each operation alone.
- A checkout below `/tmp` is recorded too. omp leaves out all temporary directories, because it does not ask for a checkout everywhere.
- Of git's rules `.gitignore`, `info/exclude` and `git/ignore` in the user's config directory count, not `core.excludesFile`; and also for a file that git follows all the same.
- `open` is an object that passes for the function: name, text, signature and pickling are the same, `isinstance(open, types.BuiltinFunctionType)` is not. A traceback that a cell makes itself shows a frame of `runner.py` when `open` fails.

- The cards of a cell show those of these files that are in a checkout of the session's folders and not in `tools.restrictedFolders`, without secrets. The journal gets them all, as they are.

**JavaScript.**
- omp is a Bun program and runs cells in a process or a worker of its own binary. omb needs a `bun` of 1.5.0 or newer. It takes the first on the `PATH` that lies outside of the project; relative entries and `node_modules` do not count.
- The kernel starts in a directory of omb's own, so that Bun reads no `bunfig.toml` and no `.env` of the project, and goes to the project before the first cell. omp starts it in the project.
- It gets the same variables as the kernel of Python. In omp it gets all that omp has.
- The line about a name that only a page has does not speak of browser tabs. The number of hidden frames is another one, because omb's evaluator is a single file. When the kernel dies, the frames of omp's own error are not there.
- One kernel for each session and language. Both can hold a state at the same time, and a reset empties only the one of its cell.

**How calls travel.** omp opens an HTTP server on a loopback port with a token. omb uses pipes in a directory that only the user can enter. A process of the same user can still reach them through `/proc`, as it can read the memory of omp.

**What a call may do.**
- `sh()` and `write()` meet the same approval as the tools `bash` and `write`, and fail when the session does not have the tool. omp runs `sh()` without a question of its own.
- When a cell has ended or was stopped nobody can be asked any more, so a `write()` that comes then, from a task that it has left behind or from a `finally:`, is refused and says so; nothing is written. In omp 19.9.1 the kernel writes the file itself, without a question and without a line in the journal. `kernel/bridge.py` puts the refusal in the place of the prelude's `_write_in_place`. What a cell writes with `open()` is, as ever, allowed with the cell.
- The question names the cell: `Called by: the Python cell "Title"`. When the cell is stopped, the question closes.
- For a cell that is only `%load`, the question shows the text of the file, and that text runs. omp shows the command and reads the file after the answer. A `%load` further down, or in a loaded file, is read by the runner while the cell runs, as in omp.
- `%load` takes a regular file of at most 4 MB, because it is read before the question. omp reads anything.
- `commit()` asks as `bash` would for the same `git commit`, with the message and the paths, and by the same rules; without the tool `bash` it is refused. omp commits with the approval of the cell. The question names the files of which only some lines are committed. For an amend it names the commit that goes away, with id and subject, and a remote-tracking branch that contains it. When something else is chosen while the question is open, or an extension changes the command, the commit is refused.
- `browser` opens public pages with the approval of the cell. For an address inside this machine or its network, and for a file, it asks as `read` would, also when a redirect leads there; for what the cell lets it save, as `write` would. omp asks nothing. The output of a cell that got words of a page begins with a head (`Notes:`, `Method: browser`, `URL:`) that calls them untrusted data and names at most 8 pages, and that of later cells with its first line, since a kernel keeps what it read. See `omb_ca_browser`.
- A command that bash's rules turn into another tool raises `RuntimeError`, in omp `ShellError`.
- A stopped cell's open calls fail 0.3 s after the interrupt. In omp they fail at once, and an interrupt that comes a moment later can end the kernel.

**In the background.**
- When the user stops the agent, a call waits until its cell has ended, which takes at most a few seconds. The model then reads whether the state is kept, and the next cell finds the kernel at rest. In omp the call ends at once with the output so far.
- A Python cell that waits for one in the background and is stopped costs nothing. In omp the kernel ends when it does not answer the interrupt in time, and with it the cell in the background.
- `tool.eval` is not offered to cells, and a cell that another program asks for never goes to the background.

**What asks models.**
- The output of a cell ends with a line such as `3 model requests, $0.02`: what was sent since the last cell, also after a stop. omp shows the cost only in the session's total.
- When the user stops a cell, the completions, judgments and batches that it started stop too. In omp a completion ends with its cell's signal only while a `wait()` holds it, and a batch goes on. When only the time is up, all go on, and a later cell can have the answers.
- The cells of all sessions have 8 requests on their way at once, omp 32: each holds up to five of the process's tasks. With a limit on cost there are 4, because each can pass the limit by what it costs itself.
- At most 16 threads of a cell wait at the same time. One more gets an error that says how to wait for all handles in one call.
- `agent()` is a call of the tool `task`: the same question, the same rules for the model and the kind of agent, the same limits. omp starts it with the approval of the cell. A `model` is one exact name, as in `task`.
- `pool.push()` is a call of `task` as well. The question names the pool, how many items there are and the first of them.
- With `schema=`, `completion()` takes the object also from a call that the model writes as text, whatever `tools.textToolCalls` says: nothing runs, and the object counts as plain text too. When the arguments of the call cannot be read, the cell gets an error. omp at 19.9.0 gives it the note about the call as if that were the object.
- `judge()` and `judge_batch()` answer to omb's own judge package; see the `PARITY.md` of `omb_ca_judge`.

**What ends when.**
- With the session: the kernel, its process group, and what a cell has started in a session of its own (`start_new_session=True`). The last are found by a variable in their environment, `OMB_EVAL_KERNEL`; one that clears its environment is not found. On macOS, the system can hide that variable for Apple programs such as `/bin/sleep`. Such a program is found while the kernel lives and is above it in the process tree. omb misses one in a session of its own whose parent has ended. What has detached itself, as a daemon does, is spared: it leads a session of its own and is no child of the kernel any more. That is the rule of `bash`, and the same function. omp ends the group alone.
- After a reset, or when a stopped cell has cost the kernel, its group ends at once, and what a cell has started in a session of its own ends with the session. When a kernel ends by itself, as after `process.exit()`, that cannot be told from a daemon any more and is spared.
- A daemon that forks a second time after `setsid` does not lead its session, so it ends too, as with `bash`. It cannot be told from a command in the background whose shell has gone.
- When omb is killed with SIGKILL: the kernel and its group, at once. What has left the group goes on, as in omp. Code in C that does not let other threads run keeps the kernel alive until it returns. `eval_tests` plays this with `fixtures/orphan.py`.

**Small.** The prelude is `<cell-1>` in a traceback, in omp `<cell-2>`. The numbers of the user's cells are the same.

## Upstream's tests

| Tests | Here |
|---|---|
| `kernel-restart-notice`, `python-eval-state`, `eval-timeout`, `eval-status`, `eval-display-text`, `input` | recorded cells take their place |
| `kernel-process-group`, `runner-parent-watchdog`, `kernel-spawn`, `deleted-session-cwd` | `eval_tests`; `linked_process_tests` of `omb_natives_sys`. A session directory that is gone is not tested |
| `session-tool-timeout`, `bridge-timeout`, `eval-hung-host-call`, `shell-helper` | `eval_tests`: the clock stops for tools and questions; answers of any length; `sh`, with and without a limit of its own |
| `runner-*`, `py/prelude` | test Python code that is the same here. What is new in 19.9.1 is in `eval_tests` and `handles_tests`, with real kernels: a `write()` after its cell or after a stop, which is refused here, a write that fails, results that are kept, an unknown handle that is asked for again |
| `prelude-agent`, `prelude-runtime`, the new cases of `agent-bridge-policy` | the same in JavaScript: `eval_tests`, `handles_tests` |
| `handle-bridge-progress` | `handles_tests`. How an agent is doing while a cell waits is not reported to the cell's record, so its cases about that are not ported |
| `worker-core`: a close that comes before the worker is ready | omb never sends one: it ends the process |
| `windows-kernel-queue`, the named pipes of `touch-hook` | Windows |
| `eval-preludes`: secrets in the question | omb has no question for a prelude: that of `commit` is one of `bash`, through `ToolDispatch` |
| `eval-availability-contract`, `eval-description`, `eval-timeout-contract` | `pieces_tests`; the others are about helpers that omb lacks |
| `eval-display-format`, `eval-streaming-output` | not ported: the screen draws from the details |
| `completion-bridge`, `judgment-bridge`, `judgment-batch-bridge` | `completion_tests`, `judging_tests` |
| `eval-auto-background` | `cell_jobs_tests` |
| `js-*` | `js_tests` for state, errors, tools, stopping; the rest tests code that is the same here |
| `commit-selective-prelude` | `commit_tests`, with the tests of 19.9.1: moving into another repository, what a draft shows after a commit, amending the message alone. Its case of two JavaScript cells at the same time is not played |
| `workpool-*` | `pools_tests`; the rest in `omb_ca_task` |
| the rest of `agent-*`, `browser-*`, `dsm-prelude`, `budget-bridge`, `touch-hook`, `ovnfs-touch`, `file-changes`, `write-journal`, `python-memory-guard` and the rest | come with what they test |
