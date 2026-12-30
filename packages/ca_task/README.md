# ca_task

Package `omb_ca_task`: the tools `task`, `yield` and `wait`, the agents that `task` starts, and the addresses `proc://`, `agent://` and `history://`. Port of upstream's `packages/coding-agent/src/task`, `tools/wait.ts` and three files of `internal-urls`. [PARITY.md](PARITY.md) lists what is missing and what differs.

A call of `task` looks at all its agents first and starts none when one of them cannot start. Then every agent is a job of the session (`omb_ca_exec.JobManager`), and its result comes to the session as that job's result. An agent whose definition says `blocking: true` holds up the call instead.

| To | Use |
|---|---|
| offer and run the tools in a session | `Subagents.Live`; `Subagents.None` for a program without agents |
| offer the tools | `task_tool(env, discover_agents(cwd), has_wait)`, `yield_tool(schema)`, `wait_tool(env)` |
| run a call | `run_task(env, rights, args, call_id, signal)`, `run_yield(env, args, call, batch)`, `run_wait(env, streaks, call, batch)`; `task_approval_details` for the question before it |
| answer an address | `answer_address(url, op, context, signal)`; `address_doc` for the prompt, `address_cancels` for plan mode |
| run agents | `serve_tasks(queue, budget)`, forked once beside the session at the top |
| build an agent's session | `omb_ca_contract_api.SessionSpec` as it comes, and `agent_rights(id)` for `auto_approve` |
| find the skills it may see and must load | `agent_definition(id)` |
| let a message wake an idle agent | `follow_turn(id, from)`, before the turn starts |

## What stands above all sessions

`Yields.Live`, `TaskDesk.Live(door)` and `omb_ca_registry.AgentHost.Tasks(settings, title)`, beside `JobManager.Live`, `AgentHub.Live` and `Sessions.Running`. At the end: `TaskQueue.end`, `omb_ca_exec.dispose_jobs`, join `serve_tasks`, `omb_ca_registry.dispose_agents`, then release the door and the queue. `TaskQueue.new(readers)` takes the `omb_ca_contract_api.PlanReaders` that the sessions of the agents look into.

## What the session of an agent must do

- Send its events to the sink of `Sessions.create`, and to each watcher. `WireAgentEnd { is_terminal: true }` ends the run, also when no request was made.
- Answer `Prompt` as soon as the run has begun, not when it has ended.
- Ask `yield_stop(agent_id, context)` before each request, and stop when it says so.
- Show a message from another agent to the model as `incoming_message`.
- Put `append_system_prompt` at the end of the system prompt, as a block of its own.
- After `follow_turn` answered `true`: wait for the watcher, then start the turn.

## Rights

An agent never gets more than its parent has. `child_rights` gives it the tools of its definition that the parent has too, and the parent's approval mode; `ChildRights.within` takes away what the parent has lost since, when the agent goes on later. Each session tells `TaskDesk.set_rights` what it may do; `run_task` does so for its caller.

## Addresses

An address names things of the caller's own session and never a process of the machine. `proc://<id>/kill` stops a job that the caller started, with its agent, or an agent whose parent is the caller; any other name is not found. `proc://<name>` also names a service of the project; `omb_ca_exec` decides who may change it. `agent://` and `history://` know the agents of this process and the files below the directory of the session at the top. Names are compared with what is there and never made into a path.

What they show has passed the filter for secrets when it was written, and passes that of the reading session again.

## Limits

`task.maxRecursionDepth`, `task.maxConcurrency`, `task.maxRuntimeMs` and `task.softRequestBudget` hold as in omp. The tasks of the process are a limit too: an agent waits in the line until there are enough free ones for its session (`SESSION_TASKS`), and one that may start others leaves a share for the depths below, so that agents that wait for each other cannot block the program.

The costs of agents are recorded by their sessions, not here.

## Tests

`upstream_tests.blood` replays `fixtures/task.jsonl`, recorded from upstream's code ([oracle/README.md](oracle/README.md)). `addresses_tests.blood` replays `fixtures/addresses.jsonl` in the same way. `wait_tests.blood` runs `wait` and `proc://` with real boards of jobs and agents. `desk_tests.blood` makes whole calls against sessions that follow a script.
