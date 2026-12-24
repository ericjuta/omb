# Parity with oh-my-pi 19.8.11

Same as upstream, compared with recordings of its code: the description of `task`; which calls are refused and why; how arguments are mended; `yield` with its schema, its answers and its counts of refusals; how parts of a result go together; the final result with its checks; the system prompt of an agent; spawn policy and tips.

## On purpose

- **An agent has no more rights than its parent.** Upstream gives every agent the approval mode `yolo` and all tools of its definition, also when the user has limited the session at the top. In omb it keeps its parent's approval mode and settings, and gets only tools that the parent has. A call that needs an approval fails when nobody can be asked.
- An agent that goes on after a rest has the rights that its parent has then.
- A list that is sent with `yield` under two labels stays two lists. In upstream it is one, so what is added under one label shows under the other too.
- The tasks of the process limit how many agents run at once. An agent without a place waits, as with `task.maxConcurrency`.

## Missing, and refused by name

| What | Answer |
|---|---|
| `isolated: true` (a checkout of its own) | the call is refused; nothing here creates, moves or deletes a checkout |
| `steps` with `task.steps` | the call is refused |
| `tools` from eval | the call is refused |
| going on with an agent of an earlier omb process | the message is refused with this reason |

## Missing without a word

- Agents from plugins, extensions and `m<N>` model mentions; `task.prewalk`, `task.agentAdvisor`, `task.agentMcp`, `task.agentServiceTierOverrides`, `task.agentCompactionThresholdOverrides`, `task.agentCacheRetentionOverrides`, `task.agentAccountPools`, `task.promptCacheFanout`: they have no effect.
- Fallback to the next model of an agent's list when a request fails. Only the choice at the start goes through the list.
- `solutionSpace` reaches the session with the prompt, but nothing chooses an effort by it yet.
- Live progress of agents, completion estimates, labels made by a small model, job widgets, and starts while the call still arrives.
- Work pools.

## Small differences

- The last reminder to `yield` does not force the tool on the model; the session cannot ask for a tool yet.
- A turn that a message began reports to the parent as a job, whoever wrote the message. Upstream relays an answer to another agent to that one.
- A name that is not a text is ignored in messages about a wrong call; upstream shows it as an empty name.
- Every reminder about pending jobs (`task.pendingJobs`) counts only jobs that hold the run.
- Todo lists and Cursor's own tools do not count for the last report of an agent: omb has neither.

## Not proven

- Runs with a real model, and with real sessions: the tests use sessions that follow a script.
- Many agents at once under load, and agents that start agents down to the last free task of the process. The rule for it is tested, the case is not.
- `task.pendingJobs` with real background commands.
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
| `task/{worktree, isolation-*, ovnfs*, executor-steps, speculative-launch, spawn-run, workpool, prompt-cache*, *prewalk*, restore*, persisted-revive, subagent-retry-fallback, peer-message-after-report, *skill*, tan-*, *lsp, revived-*, parked-*, session-*}` | the rest | dropped: the feature is missing, see above |
