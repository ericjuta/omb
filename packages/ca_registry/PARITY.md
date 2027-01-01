# omb_ca_registry parity

Slice B7 of upstream `packages/coding-agent` at 19.9.1: `src/registry/`, `src/irc/`, `src/session/owner-wake.ts`, `src/advisor/transcript-names.ts`, and the client side of `src/daemon/client.ts`.

## Differences

- An agent is a copy with a number (`generation`), not an object. Where upstream compares objects, omb compares numbers. A session has a number too.
- Listeners get events through channels, after the change. Closures that upstream keeps for each agent are the service `AgentHost`.
- A parked agent loses its session at once. Upstream waits a moment in which a message can still cancel the parking. Here the message waits until the session has ended and then makes the agent go on.
- `serve_agents` parks idle agents one after another, also those above the limit of idle agents.
- An idle agent is also parked when another one waits for the tasks that it holds (`ask_for_room`).
- Parking takes two steps on the board (`look_to_park`, `begin_park`), because the session is asked in between whether it works. A message or a turn first says that it wants the agent (`want`), before it brings back its session. That keeps the agent, as it cancels a park in omp; when the park has begun, the message waits for its end and revives the agent, which is not parked again before the message has arrived.
- A message to an agent that waits for the sender's own end says so in its receipt. In omp the sender learns it only when it calls `wait`.
- If the mark of a kill cannot be written, `release_agent` first does everything else and then fails.
- **How a run ended** stays with the agent in the roster of this process, also while it is parked, until it runs again or the user writes to it. omp keeps that in the tray. An agent of an earlier process has no such mark.
- **Stricter on purpose.** An agent that the user stopped goes on only when he makes it (`r` or a line of his in `/hub`). A message of a model is refused. The file beside the transcript that marks a kill says `user` then, so a model cannot wake it after a restart either; nor can the user, because omb cannot go on yet with an agent of an earlier run, and the refusal says so. In omp any message revives it. omp still reads the file as a kill.
- After a failed look for agents of earlier runs, each task that waited for it tries again. Upstream's give up together.
- Links are not followed when transcripts are looked for, and no more than 64 levels of agents are read.
- An agent whose transcript has no time gets the time of the file's last change as its creation time. Upstream uses the file's birth.
- Status changes that are refused are not logged.
- One loop, `serve_daemon`, owns the connection to the daemon. Listeners of `DaemonClient` get what comes through channels and say with `completed` that they took a completion.
- Events that nobody takes are kept up to 1000 or 8 MB. A listener then gets `Lost` with the number of those that were dropped. Upstream has no limit.

## Missing

- The end of all agents of a helper session together (`releaseOwned`, `ownerKey`): omb has no helper sessions.
- Which agents Vibe started is read from the whole transcript once for each look at the directory that finds a new agent. Since 19.9.1 upstream reads only what was added to the file.

- omb never starts omp's daemon and never replaces an older one. Without a daemon every request fails with "No omp daemon is running", and an agent of another process cannot be reached. Upstream's `ensureDaemon`, its build, launch, upgrade, smoke test and start failures are therefore not here.
- Agents of old transcripts are not recognised by their prompt, because the bundled agents are not ported. Their names and whether they only read are known when the transcript says so.
- `mcpToolGrants` of an agent's history: `ca_mcp` keeps them.
- Transcripts that an extension stores somewhere else than in files.
- `noteAgentArrival`, which colours names in the terminal.
- Everything for worker threads, such as `forgetReviver` and the proxies: omb has none.

## Upstream's tests

| File | Tests | Ported | Left out |
|---|---|---|---|
| `registry/agent-awaits`, `registry/agent-result-acceptance`, `tools/irc-roster-activity` | 10 | 10 | |
| `registry/agent-lifecycle` | 39 | 34 | the global instance (2), a dropped warm reviver (1), cancelling a park before it begins (2) |
| `registry/persisted-*` | 22 | 21 | the sum of a session's cost: `/hub` makes its own from the numbers of each agent |
| `irc/bus-receiver` | 3 | 3 | |
| `tools/irc` | 24 | 13 | a bus with a registry of its own (1); replies after a wake (4) and `AgentSession.deliverIrcMessage` (6) belong to `ca_task` and `ca_session` |
| `tools/agent-message` | 10 | 5 | reading `agent://` paths and refusing them belongs to the tool `write` |
| `advisor/advisor-visibility`, `agent-hub-*`, `modes/subagent-tree-cost`, `session-focus-controller`, `subagent-advisor` | 52 | 0 | test the agent hub and the advisor |
| `agent-loop-wait-interrupt`, `agent-session-consumed-completion-peek`, `sdk-session-isolation`, `session/*`, `wait-reply-ask` | 25 | 0 | test the session |
| `task/*`, `thread/executor-routing`, `vibe/prompt-cache` | 142 | 0 | test the task executor |
| `tools/wait` | 64 | 0 | tests the tool `wait` |
| `irc/wake-budget` | 3 | 3 | |
| `daemon/client` | 14 | 3 | starting, replacing and upgrading a daemon (10); a tunnel to a program started by the daemon (1) |
| the 22 other files in `daemon/` | 129 | 0 | test the daemon itself, which stays omp's |
| `daemon/board-register` | 4 | 2 | the two others test the daemon |
| `extension-agents`, `collab/host-bus-fallback` | 38 | 0 | test extensions and collaboration |

The daemon in `daemon_tests` is a few lines of omb's own, which can share a mistake with the client. So one test writes messages to and from an agent of omp itself through omp's daemon. It runs only when `OMB_TEST_DAEMON_DIR` names that daemon; `oracle/mesh.ts` says how to start both. Run it after every change of these messages.

Not tried with omp's daemon: completions and their acknowledgement, the board, and a daemon that is replaced while omb is connected.
