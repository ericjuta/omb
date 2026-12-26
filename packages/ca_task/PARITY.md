# Parity with oh-my-pi 19.8.11

Same as upstream, compared with recordings of its code: the description of `task`; which calls are refused and why; how arguments are mended; `yield` with its schema, its answers and its counts of refusals; how parts of a result go together; the final result with its checks; the system prompt of an agent; spawn policy and tips; which agent of a work pool gets which item, with its texts, its status and its `yield`; what `history://` shows of a transcript for each `?detail=`, `?budget=` and `?turns=`, and the progress that `agent://` shows.

## On purpose

- **An agent has no more rights than its parent.** Upstream gives every agent the approval mode `yolo` and all tools of its definition, also when the user has limited the session at the top. In omb it keeps its parent's approval mode and settings, and gets only tools that the parent has. A call that needs an approval fails when nobody can be asked.
- An agent that goes on after a rest has the rights that its parent has then.
- A list that is sent with `yield` under two labels stays two lists. In upstream it is one, so what is added under one label shows under the other too.
- The tasks of the process limit how many agents run at once. An agent without a place waits, as with `task.maxConcurrency`.

### What an agent may do without a question

An agent gets **no approval that the user has not given to the session itself**. Its gate is the session's, with these inputs:

| Input | In omb | In omp |
|---|---|---|
| Approval mode (`tools.approvalMode`, `--approval-mode`) | that of the session, from the same settings | `yolo` |
| `--auto-approve`, `--yolo` | holds for agents when the session has it, and at every depth only as long as the parent has it | not asked |
| `tools.approval.<tool>`: `allow`, `ask`, `deny` | the same policies | the same policies. `ask` ends in a refusal there too, because an agent has no user to ask |
| Folders that always need an approval (`tools.restrictedFolders`) | the same, so a call there is refused | the same (read in the source, not recorded) |
| "Always" answers that the user has stored in omp (`always-ask-cached`) | count, as in the session | not needed |
| Answers for one session only | count for the session that asked, not for its agents | not needed |
| A call that only the mode would ask about | refused with a message to the model, also when the user sits at the terminal | allowed |

- An agent has only tools that its parent has; `yield` is the one exception, and it only hands over a result. A definition can take tools away. It cannot add any, and nothing in a definition or in a call of `task` touches approvals.
- Starting agents is a call of the tier `exec`: in the modes that ask, the session asks for each call of `task`, or refuses it in a print run, unless the user's policy for `task` is `allow`. That answer lets the agents start. It approves none of their calls.
- **What the user stops stays stopped, stricter than omp on purpose.** An agent that he stopped with `x` in `/hub` or with `/jobs kill` goes on only through `r` or a line that he writes to it there. All agents below it stop with it, with their jobs, and `r` brings back only the one itself. A message of the model or of another agent, and a `task` that uses its name or the name that was wanted for it, get "The user has stopped agent <name>; only he can make it go on (/hub, r)". After `-c` nothing can make it go on, not even `r`; the refusal says so, and that a task under another name may do the work if the user asks. Names of agents that had not begun are kept only while omb runs. In omp any message revives it. What the model itself cancels can be woken by a message, as in omp.
- `agent://` messages need no approval, as in omp, but need the tool `write`. An agent with few tools can therefore ask one with more, or the session, to do something. The one that acts does so under its own rights and its own questions.
- Typing into a service and `proc://<id>/mode` need what `write` needs and what a call of `bash` needs as well, for an agent too; see `packages/ca_builder/PARITY.md`. omp asks only by the rules for `write`.
- `proc://<id>/kill` is of the tier `exec` and reaches only the agent's own jobs and agents, and services that it started. It may read every service of the project.

### Tools and limits of an agent

| | Session | Agent in omb | Agent in omp |
|---|---|---|---|
| Tools | `--tools`, else all | those of its definition that the session has too; without a list, all of the session's | those of its definition, also ones that the session lacks; without a list, all |
| `task` | yes | until `task.maxRecursionDepth` (1: agents start no others), but never more than 4 deep, and only the agents that `spawns` names | the same, to any depth |
| Agents at once | `task.maxConcurrency` (32) for each session | the same, and only while the process has tasks left (9 agents on a host with up to 16 CPUs). The rest wait: an idle agent gives its tasks up for them, and the user is told when all agents work | the same, without the second limit |
| Background jobs | `async.maxJobs`, for the session and its agents together | counted in it | counted in it |
| Cost | `--max-cost`, `session.maxCost` | counts for the limit of the session; at the limit nobody sends another request | the same |
| Requests | no limit | `task.softRequestBudget` (200): a notice there, a stop at one and a half times as many | the same |
| Time | `--max-time` | `task.maxRuntimeMs` (none), and never longer than the session | the same |

## Missing, and refused by name

| What | Answer |
|---|---|
| `isolated: true` (a checkout of its own) | the call is refused; nothing here creates, moves or deletes a checkout |
| `steps` with `task.steps` | the call is refused |
| `tools` from eval | the call is refused |
| going on with an agent of an earlier omb process | the message is refused with this reason |
| `agent://<id>/model` and `/effort` | the write is refused |

## Missing without a word

- Agents from plugins, extensions and `m<N>` model mentions; `task.prewalk`, `task.agentAdvisor`, `task.agentServiceTierOverrides`, `task.agentCompactionThresholdOverrides`, `task.agentCacheRetentionOverrides`, `task.agentAccountPools`, `task.promptCacheFanout`: they have no effect.
- Fallback to the next model of an agent's list when a request fails. Only the choice at the start goes through the list.
- `solutionSpace` reaches the session with the prompt, but nothing chooses an effort by it yet.
- Live progress of agents in the transcript of their parent (the list of `/hub` has it), completion estimates, labels made by a small model, job widgets, and starts while the call still arrives.
- Agents of other omp or omb processes (`agent://<pid>`, `agent://peers`, `task.crossInstance`). A number is looked up as the name of an agent.
- `cmd &` in a shell is no job of its own. `proc://<id>/streams` has one stream, the output of the command, and none for its pipes and files.
- The prompt, `help://read/urls` and the description of `wait` do not name what is missing here, so they are shorter than upstream's.

## Small differences

- Of a work pool: new items are a call of `task`, so the user is asked as for any agent, and what the session may not do its pool may not either. omp starts them with the approval of the cell. Its agents count in the one limit of `task.maxConcurrency`; omp counts each pool by itself. As in omp, only an agent that is gone from the roster is not used again.
- When the user stops an agent of a pool, no new agent takes its place: what waited for it goes to those that are there, or is not done, and the result says who was stopped. omp starts a new one.
- When the user stops the pool itself (`/jobs kill`), each of its agents is stopped by him, also those at rest, and the result says so. omp only cancels what runs, and a message can make its agents go on. No pool can take the name of an agent that he stopped, nor one after which its own agents would get such a name.
- An agent of a pool that answers a message gets its next batch when that turn is over, however long it takes. omp gives up after three such turns.
- Without a limit on agents `pool.limit` is `null` for JavaScript, in omp `Infinity`. Python has `None` in both.
- `tools` of a pool are refused by name. The turns of a pool show as plain jobs, without the cards of omp.
- The last reminder to `yield` does not force the tool on the model; the session cannot ask for a tool yet.
- A turn that a message began reports to the parent as a job, whoever wrote the message. Upstream relays an answer to another agent to that one.
- A name that is not a text is ignored in messages about a wrong call; upstream shows it as an empty name.
- `wait` asks the daemon for services once, for at most 2 seconds, before it begins.
- `wait` looks around every 50 ms instead of being woken. A message ends it through the session that gets the message; upstream takes the message itself.
- The longest wait in a row is 4 minutes. Upstream makes it longer when it knows how long the provider keeps the cache.
- In a print run the session at the top counts as running from its first prompt to its end, also between two prompts.
- Neither `wait` nor a notice says that an agent waits for a session that rests on the terminal (`stalled-waiters.md`). The agent's own `wait` says so to the agent.
- Transcripts are found only below the directory of the session at the top, and links are not followed. Upstream also looks at other sessions of the process, of which omb has none.
- Every reminder about pending jobs (`task.pendingJobs`) counts only jobs that hold the run.
- Todo lists and Cursor's own tools do not count for the last report of an agent: omb has neither.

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
| `tools/wait`, `job-control-agent-kill`, `wait-reply-ask`, `tools/proc-service` | about 110 | 6 tests with 8 cases in `wait_tests.blood`, 3 in `service_tests.blood`; dropped: rows of worker threads |
| `task/workpool`, `sdk-workpool-yield-schema`; `eval/workpool-bridge` in `omb_ca_eval` | 21 | 45 stories played by omp's class (`oracle/pools.test.ts`) and 70 agents with `yield` in `oracle/task.ts`; the desk around them in 11 cases of `pool_desk_tests.blood` |
| `tools/wait-structured` | 14 | the text is made in `omb_ca_exec`, which replays it |
| `task/{worktree, isolation-*, ovnfs*, executor-steps, speculative-launch, spawn-run, prompt-cache*, *prewalk*, restore*, persisted-revive, subagent-retry-fallback, peer-message-after-report, *skill*, tan-*, *lsp, revived-*, parked-*, session-*}` | the rest | dropped: the feature is missing, see above |
