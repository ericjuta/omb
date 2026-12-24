# omb_ca_registry

The agents of a process: who they are, what they do, how they rest and go on, and messages between them.

`AgentBoard` is all the state. It neither waits nor reads a clock, so its tests give it the time. `AgentHub` holds the one board of the process; everything goes through `AgentHub.edit { board, now => .. }`, and `AgentHub.watch` hears of every change.

A program with agents does this, in this order:

1. Provide `AgentHub.Live`, `omb_ca_contract_api.Sessions`, an `AgentHost` and an `AgentMesh` (`AgentMesh.Live`, or `AgentMesh.None` without other omp processes).
2. Fork `serve_agents(stop)`. Without it no idle agent is parked and the user sees no messages between agents.
3. Register the session at the top as `Main`, and look for the agents of earlier runs with `ensure_persisted_roster`.
4. For each new agent: `reserve_launch`, then `free_agent_id_for_spawn`, `register` with `live: true`, and `release_launch`. Its session has the agent's id in `Sessions`.
5. While it runs, `set_status`, `set_activity` and `mark_result_accepted`. When its run is over, `adopt`: it rests and can be woken.
6. At the end, `dispose_agents()`.

Only the program knows how to start a session again from a transcript, so it provides `AgentHost`: `probe`, `revive`, `released`, and `hand` for agents that extensions run.

| To | Use |
|---|---|
| get an agent that can take a message | `ensure_live`: a parked or killed one goes on, once for all who ask at the same time |
| rest or end an agent | `park_agent`, `release_agent`; `kill: true` keeps it in lists and writes `<transcript>.tombstone` |
| send as an agent | `send_message`, or `execute_send` for a tool's result |
| send what the user typed | `send_operator_message` |
| wait for a message | `wait_for_message` |
| know who waits for whom | `AgentBoard.hold` and `AgentBoard.awaits` |
| know what can still wake an agent | `AgentBoard.owner_wake` |

## Other processes

omp's daemon connects the omp and omb processes of a user. To use it, provide `DaemonClient.Of(DaemonTarget.current(), id)`, where no other process has the same `id`, and fork `serve_daemon(stop)`. Without that loop no request is sent and no event comes.

For messages to agents of other processes, also provide `AgentMesh.Live` and fork `serve_mesh(project_dir, stop)`. Their address is `<pid>` or `<pid>/<agent>`. Call `MeshRoom.edit { s, now => s.note_user_input(now) }` when the user types: another process may wake agents here 20 times in ten minutes until then.

An `AgentRef` is a copy. Its `generation` says which holder of the id it was: give `.Generation(..)` to every call that must not touch a newer agent of the same name.

See `PARITY.md` for the differences from omp.
