# Parity with oh-my-pi 19.9.1

Most recordings are of 19.8.11; those of `wait`, `proc://<id>/kill` and the views of `history://` are of 19.9.1.

Same as upstream, compared with recordings of its code: the description of `task`; which calls are refused and why; how arguments are mended; `yield` with its schema, its answers and its counts of refusals; how parts of a result go together; the final result with its checks; the system prompt of an agent; spawn policy and tips; which agent of a work pool gets which item, with its texts, its status and its `yield`; what `history://` shows of a transcript for each `?detail=`, `?budget=` and `?turns=`, and the progress that `agent://` shows.

## Taken from 19.9.1

- `dc394569`, `af256d01`: an agent that used too many requests and rests beside a job is asked for its result at once, and the job goes to its parent. Before, the end of the job woke it for more requests. One that gives no result then is stopped.
- `da4e2474`: a parent and its agents, or agents that asked each other in a ring, no longer wait for each other until the time is up: the last one to wait is told who waits for it (`omb_ca_registry`).
- A prompt that is too long for the budget of `history://` no longer costs the messages that would fit (`omb_ca_sessions`).

Not here:

- `task.agentSpotlightOverrides`, because omb has no Spotlight.
- `/reload` does not hand the parent's new rules, skills and context files to agents that run (`2a0fec02`). They have them after their next start.
- `history://current/archive`, the calls and results that an archive of `snapcompact` covers (`c23fedf2`).
- An agent of an earlier process does not go on, so nothing that 19.9.1 changed about that is here.

## On purpose

- **An agent has no more rights than its parent.** Upstream gives every agent the approval mode `yolo` and all tools of its definition, also when the user has limited the session at the top. In omb it keeps its parent's approval mode and settings, and gets only tools that the parent has. A call that needs an approval is asked about on the screen of the session at the top, and fails when nobody is there, as with `-p`.
- An agent that goes on after a rest has the rights that its parent has then.
- A list that is sent with `yield` under two labels stays two lists. In upstream it is one, so what is added under one label shows under the other too.
- The tasks of the process limit how many agents run at once. An agent without a place waits, as with `task.maxConcurrency`.

### What an agent may do without a question

An agent gets **no approval that the user has not given to the session itself**. Its gate is the session's, with these inputs:

| Input | In omb | In omp |
|---|---|---|
| Approval mode (`tools.approvalMode`, `--approval-mode`) | that of the session, from the same settings | `yolo` |
| `--auto-approve`, `--yolo` | the approval mode `yolo` of the session, so it holds for agents only as long as the session has it: a mode that the user saves in `/settings` counts for running agents, too | not asked |
| `tools.approval.<tool>`: `allow`, `ask`, `deny` | the same policies | the same policies. `ask` ends in a refusal there, because an agent has no user to ask |
| Folders that always need an approval (`tools.restrictedFolders`) | the same: the user is asked each time | the same (read in the source, not recorded) |
| "Always" answers that the user has stored in omp (`always-ask-cached`) | count, as in the session | not needed |
| Answers for one session only | count for the session that asked, not for its agents. An answer "for this agent" counts for that agent only, until its run ends | not needed |
| A call that only the mode would ask about | the user is asked at the terminal; with `-p` refused with a message to the model | allowed |

- **The question of an agent** names the agent and its definition, shows the whole call and its directory, and offers yes, yes for this agent (in the mode `always-ask-cached` for the file or the directory, as in the session), and no. There is no "always", because that would count for the session too. At most 32 of them wait at once; a call beyond that is refused. When the agent is stopped, its question goes away, and nothing of it comes back with `-c`. The time in which a question waits does not count for `task.maxRuntimeMs`, neither for the agent nor for those above it.
- An agent has only tools that its parent has; `yield` is the one exception, and it only hands over a result. A definition can take tools away. It cannot add any, and nothing in a definition or in a call of `task` touches approvals.
- Starting agents is a call of the tier `exec`: in the modes that ask, the session asks for each call of `task`, or refuses it in a print run, unless the user's policy for `task` is `allow`. That answer lets the agents start. It approves none of their calls.
- **What the user stops stays stopped, stricter than omp on purpose.** An agent that he stopped with `x` in `/hub` or with `/jobs kill` goes on only through `r` or a line that he writes to it there. All agents below it stop with it, with their jobs, and `r` brings back only the one itself. A message of the model or of another agent, and a `task` that uses its name or the name that was wanted for it, get "The user has stopped agent <name>; only he can make it go on (/hub, r)". After `-c` nothing can make it go on, not even `r`; the refusal says so, and that a task under another name may do the work if the user asks. Names of agents that had not begun are kept only while omb runs. In omp any message revives it. What the model itself cancels can be woken by a message, as in omp.
- `agent://` messages need no approval, as in omp, but need the tool `write`. An agent with few tools can therefore ask one with more, or the session, to do something. The one that acts does so under its own rights and its own questions.
- Typing into a service and `proc://<id>/mode` need what `write` needs and what a call of `bash` needs as well, for an agent too; see `packages/ca_builder/PARITY.md`. omp asks only by the rules for `write`.
- `proc://<id>/kill` is of the tier `exec` and reaches only the agent's own jobs and agents, and services that it started. It may read every service of the project.

### A copy of the repository

With `task.isolation.enabled` an agent can get a copy of the repository for itself (`isolated: true`). It ends with its run, and what it changed comes back as one patch.

- **What is made and removed.** The copy is a new directory `omb-<number>` among omp's worktrees (`~/.omp/wt`), with omp's mark of its owner in it and, beyond omp, where the number of that process holds (machine, boot, namespace), so `omp worktree clear` spares it while omb runs. Files are cloned where the filesystem can do that (`FICLONE`), else `git worktree add` makes it. Then it is cut off from the repository of the user: HEAD, index and branches are its own. Only a directory that this very call made is removed: by its place, its name, its mark and its inode. When omb is killed, copies stay behind; `omb worktree clear` removes them when the user asks for it. On macOS the mark has the start of the process as `startMicros` and no `startToken`: omp compares that one with the text of `ps -o lstart`, and would clear a copy that is in use. omp then goes by the number of the process alone, and omb does the same with a mark of omp.
- **Order.** The agent, all agents below it, and all that they run have ended before its changes are read. A command in the background stays with the agent, which waits for it as in omp, and is never handed to the parent. Programs left with `&` may go on for five minutes. If anything still works in the copy then, or 15 seconds after the sessions have ended, such as a service, nothing is read or applied: the copy stays, and the parent is told what still runs and where. The patch is a file for the user alone (`<agent>.patch` in the directory of the session, on the disk) before the copy goes. If the changes cannot be read or saved, the copy stays, and the parent is told where.
- **omb runs no program that only the agent has named.** An agent can write filters, hooks and includes into the `.git` of its copy, and omp's git would run them. omb reads the settings of the user's repository when the copy is made, and looks for the changes by these alone, through a git directory of its own. Filters that the user has, such as Git LFS, run as ever, but in his repository instead of the copy: a script that they name by a relative path is his, and what Git LFS stores is there when the patch is applied.
- An agent in a copy does not have the further folders of the session (`/add-dir`). omp gives them to it, and what it changes there is in no patch.
- An agent that works in a copy cannot start one with a copy of its own, because the settings there are no longer the user's. The call is refused and says so.
- **Applying asks as `edit` does.** The question comes once, in the session that started the agent, and names all files with their lines. A link is shown with where it leads, and a file that becomes a program is shown as one. A rule that forbids or asks for `edit` holds for the whole patch if it holds for one file. Without a yes nothing is applied, and the parent gets the path of the patch. omp applies patches without a question.
- While a patch is applied, omb holds a lock on `omb-apply.lock` in the git directory. The file stays there, empty, and belongs to the user who applied the first patch: in a repository that several users share, patches of the others are saved but not applied.
- The patch is applied whole or not at all, and never with conflict marks. Only a full disk or a guarded file can stop it in the middle; then the parent and the journal are told which files have changed. HEAD and the index of the user stay as they are. One patch at a time for each repository, also among several omb.
- An agent that failed or was stopped applies nothing, also when the user stops it while the question is open. Its patch is saved, and the parent is told where.
- The journal has the changes as those of the agent, so `commit` in a cell can choose them.
- omb brings changes back as a patch only. `task.isolation.merge: branch`, `task.isolation.commits` and the backends that mount or snapshot (`btrfs`, `zfs`, `overlayfs`) have no effect: a clone or a plain copy is made instead. omb does not use ovnfs for it either.
- A worktree of another repository inside of the repository stays tied to that one: git commands of the agent there work on its branches, and what the agent changed there is not brought back. The parent is told.
- Changes in a repository inside of the repository are saved as patches of their own, and never applied. omp applies and commits them there.
- Refused before the agent starts: submodules, no commit yet, a bare repository, Jujutsu without git, more than 256 MB that are not committed, a file whose name is not UTF-8, and a directory for worktrees that lies in the repository. If the agent makes a new repository or such a file inside of its copy, the copy stays.
- A patch that touches omb's own rules or a file from which git may run programs asks as `edit` would. One that makes, changes or removes a link is asked about each time, for whatever leads through the link lands elsewhere then. Only `yolo` does not ask.
- As in omp, what git ignores is not brought back, and with `git worktree add` it is not in the copy either.

### Tools and limits of an agent

| | Session | Agent in omb | Agent in omp |
|---|---|---|---|
| Tools | `--tools`, else all | those of its definition that the session has too; without a list, all of the session's | those of its definition, also ones that the session lacks; without a list, all |
| `task` | yes | until `task.maxRecursionDepth` (1: agents start no others), but never more than 4 deep, and only the agents that `spawns` names | the same, to any depth |
| Agents at once | `task.maxConcurrency` (32) for each session | the same, and only while the process has tasks left (9 agents on a host with up to 16 CPUs, fewer with MCP servers; "The task budget" in the README of `ca_contract_api` counts them). The rest wait: an idle agent gives its tasks up for them, and the user is told when all agents work | the same, without the second limit |
| Background jobs | `async.maxJobs`, for the session and its agents together | counted in it | counted in it |
| Cost | `--max-cost`, `session.maxCost` | counts for the limit of the session; at the limit nobody sends another request | the same |
| Requests | no limit | `task.softRequestBudget` (200): a notice there, a stop at one and a half times as many | the same |
| Time | `--max-time` | `task.maxRuntimeMs` (none), and never longer than the session | the same |

With `models.offline` an agent runs on a model of its parent's provider, whatever the user, the call or the agent names. omb tells nobody that it passes the others over; without one the agent is refused with omp's words.

## Missing, and refused by name

| What | Answer |
|---|---|
| `merge=True` of `agent()` in a cell | the call is refused: see "A copy of the repository" |
| `isolated: true` in a repository with submodules | the agent does not start |
| `steps` with `task.steps` | the call is refused |
| `tools` from eval | the call is refused |
| going on with an agent of an earlier omb process | the message is refused with this reason |
| `agent://<id>/model` and `/effort` | the write is refused |

## Missing without a word

- Agents from plugins, extensions and `m<N>` model mentions; `task.prewalk`, `task.agentAdvisor`, `task.agentServiceTierOverrides`, `task.agentCompactionThresholdOverrides`, `task.agentCacheRetentionOverrides`, `task.agentAccountPools`, `task.promptCacheFanout`: they have no effect.
- Fallback to the next model of an agent's list when a request fails. Only the choice at the start goes through the list.
- `solutionSpace` reaches the session with the prompt, but nothing chooses an effort by it yet.
- Another effort for an agent that is there already. Its model the user can change (`m` in `/hub`, or its card in Tern): from its next turn on, not in the middle of one, because the key of the other provider may have to be renewed first. An agent of an earlier omb process keeps its model.
- Live progress of agents in the transcript of their parent (the list of `/hub` has it), completion estimates, labels made by a small model, job widgets, and starts while the call still arrives.
- Agents of other omp or omb processes (`agent://<pid>`, `agent://peers`, `task.crossInstance`). A number is looked up as the name of an agent.
- `cmd &` in a shell is no job of its own. `proc://<id>/streams` has one stream, the output of the command, and none for its pipes and files.
- The prompt, `help://read/urls` and the description of `wait` do not name what is missing here, so they are shorter than upstream's.

## Small differences

- Of a work pool: new items are a call of `task`, so the user is asked as for any agent, and what the session may not do its pool may not either. omp starts them with the approval of the cell. Its agents count in the one limit of `task.maxConcurrency`; omp counts each pool by itself. As in omp, only an agent that is gone from the roster is not used again.
- When the user stops an agent of a pool, no new agent takes its place: what waited for it goes to those that are there, or is not done, and the result says who was stopped. omp starts a new one.
- When the user ends only the turn of an agent (`s` in `/hub`, "Stop turn" in Tern), the agent is not reminded of its result and stays. Its parent reads that the user did it. In a work pool the agent gets no more items. When the agent had its result before the stop reached it, nothing was stopped: the user is told, and the parent gets the result as always.
- The user can give an agent another model from its next turn on. When that model cannot be had then, for example because its login has ended, he is told, and all lists have the old model again. If the old one costs more, the prompt is not sent to it, and whoever wrote it gets the reason.
- When the user stops the pool itself (`/jobs kill`), each of its agents is stopped by him, also those at rest, and the result says so. omp only cancels what runs, and a message can make its agents go on. No pool can take the name of an agent that he stopped, nor one after which its own agents would get such a name.
- An agent of a pool that answers a message gets its next batch when that turn is over, however long it takes. omp gives up after three such turns.
- Without a limit on agents `pool.limit` is `null` for JavaScript, in omp `Infinity`. Python has `None` in both.
- `tools` of a pool are refused by name. The turns of a pool show as plain jobs, without the cards of omp.
- The last reminder to `yield` does not force the tool on the model; the session cannot ask for a tool yet.
- A turn that a message began reports to the parent as a job, whoever wrote the message. Upstream relays an answer to another agent to that one.
- When omb ends while an agent is just starting, the agent sends nothing more once the session at the top is closed and has printed its answer. A request that began in the last moment before that goes out and is paid for.
- A message that came too late for the run under way begins a turn one second after its end. A prompt within that second takes it along. What the user has written and the agent has not read comes back to him when he stops it: into the line to that agent, or into the history of prompts.
- A name that is not a text is ignored in messages about a wrong call; upstream shows it as an empty name.
- `proc://<id>/kill` waits up to two seconds until the command of a job has ended, and says when it has not; see "Jobs" in the `PARITY.md` of `omb_ca_exec`.
- `wait` asks the daemon for services once, for at most 2 seconds, before it begins.
- `wait` looks around every 50 ms instead of being woken. A message ends it through the session that gets the message; upstream takes the message itself.
- The longest wait in a row is 4 minutes. Upstream makes it longer when it knows how long the provider keeps the cache.
- In a print run the session at the top counts as running from its first prompt to its end, also between two prompts.
- Neither `wait` nor a notice says that an agent waits for a session that rests on the terminal (`stalled-waiters.md`). The agent's own `wait` says so to the agent.
- Transcripts are found only below the directory of the session at the top, and links are not followed. Upstream also looks at other sessions of the process, of which omb has none.
- Every reminder about pending jobs (`task.pendingJobs`) counts only jobs that hold the run.
- Todo lists and Cursor's own tools do not count for the last report of an agent: omb has neither.
- When a project's definition has the name of one of the user's, the project's counts, as in omp. `/agents` says so and names the file that does not count.
- What the user changes in `/agents` (`task.disabledAgents`, `task.agentModelOverrides`) counts for agents that are started from then on. Those that run keep their model. The description of `task` stays as the session has it, so the model may still ask for an agent that was turned off and is refused then.

## Not proven

- Runs with a real model, and with real sessions: the tests use sessions that follow a script.
- Many agents at once under load, and agents that start agents down to the last free task of the process. The rule for it is tested, the case is not.
- `task.pendingJobs` with real background commands.
- That a wave of agents (`wake: "all"`) is reported by one `wait`. The board's part is tested in `omb_ca_exec`.
- Effort: `task.maxEffort`, `task.capEffortAtParent` and `effort` go through the tested functions of `omb_ca_contract_data`, but no recording compares the whole choice.

## Upstream's tests

The recordings stand for the tests of pure functions. `desk_tests.blood` covers the cases of the others that a session on a script can show; they are not line-by-line ports.

| Upstream `test/` | Tests | Here |
|---|---|---|
| `task/{agent-list-tools, async-description, coordination-advisory, spawn-advisory, spawn-policy, yield-sections}`, `tools/{task-repair-args, output-schema-validator, yield, yield-extraction}` | 72 | recordings |
| `task/{task-batch, task-blocking-split, task-guards, task-preflight, task-spawn, task-wake-job, executor-soft-budget, executor-wall-clock, executor-subagent-reminders, executor-yield-loop, executor-warnings, executor-result-acceptance}` | 138 | 21 calls in `desk_tests.blood` and recordings of `finalizeSubprocessOutput` |
| `task/{task-schema, wire-schema, result-summary, error-attribution}` | 31 | tested in `omb_ca_contract_data`, where the code is |
| `task/{launch-reservation, stuck-subagent-lifecycle-settlement, output-manager, parallel, discovery, model-approval, parent-effort-cap, subagent-effort-above-parent, structured-subagent}` | 79 | not ported; one call each for names, models and parking |
| `task/{executor-pass-through, executor-recent-output, executor-async-quiescence, session-observer-registry*, observe-*, completion-probe-*, executor-probe-stage, task-widget-inputs, task-wake-wave}` | 77 | dropped: progress and options of upstream's session |
| `internal-urls/{history-protocol, agent-protocol-live, agent-protocol-nested}` | 56 | the views and progress by recordings (`addresses_tests.blood`); those about files, sidecars, names and messages in `agent_files_tests.blood`; `history://current` by a recording of `formatCurrentBranchFullHistory` (`branch_history_tests.blood`); dropped: custom stores, other processes |
| `tools/wait`, `job-control-agent-kill`, `wait-reply-ask`, `tools/proc-service` | about 110 | 7 tests with 9 cases in `wait_tests.blood`, 3 in `service_tests.blood`; dropped: rows of worker threads |
| `task/workpool`, `sdk-workpool-yield-schema`; `eval/workpool-bridge` in `omb_ca_eval` | 21 | 45 stories played by omp's class (`oracle/pools.test.ts`) and 70 agents with `yield` in `oracle/task.ts`; the desk around them in 11 cases of `pool_desk_tests.blood` |
| `tools/wait-structured` | 14 | the text is made in `omb_ca_exec`, which replays it |
| `task/{worktree, isolation-*}` | 36 | `isolated_tests.blood`: 10 runs with copies that the test plays, and three stories with git: clones and plain copies, nine ways to make omb run a program, links and modes; dropped: branches, nested commits, mounts, `worktree clear` |
| `task/{ovnfs*, executor-steps, speculative-launch, spawn-run, prompt-cache*, *prewalk*, restore*, persisted-revive, subagent-retry-fallback, peer-message-after-report, *skill*, tan-*, *lsp, revived-*, parked-*, session-*}` | the rest | dropped: the feature is missing, see above |
