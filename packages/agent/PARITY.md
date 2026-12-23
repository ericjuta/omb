# omb_agent parity

Ports the types and the agent loop of upstream `packages/agent` (`@oh-my-pi/pi-agent-core`) at 19.8.11: `types.ts`, the message types of `compaction/messages.ts`, `run-collector.ts`, `telemetry.ts`, `agent-loop.ts` and the small files it uses. `AgentMessage` also has the roles that `coding-agent` adds in `session/messages.ts`.

## Another shape

| pi-agent-core | omb_agent |
|---|---|
| `AgentTool` with functions | `AgentTool` for the data, service `AgentTools` for the functions |
| callbacks of `AgentLoopConfig` | service `AgentHost`; `beforeToolCall` and `afterToolCall` fail with `ToolError` |
| queue callbacks | service `AgentQueueHost`; a prepared batch and a late aside are named by a ticket instead of a function |
| hooks of the telemetry configuration | service `AgentTelemetryHost` |
| `CustomAgentMessages`, extended by declaration merging | all roles in `AgentMessage` |
| `message` and `partial` of `message_update` | not set on events in the process; see `AgentEvent.with_message` |
| `onUpdate` and added context of a running tool | `ToolCallContext.reports`, a channel |

| tool calls as promises on one thread | each call is a task; independent calls end in any order |
| no limit on calls at a time | `ToolSlots` |
| the active span, taken from the context of the caller | `AgentTelemetryConfig.parent` and `ToolCallContext.span` |
| `message_start` of a response with what it already holds | with empty content |

## Missing

- `Agent`, compaction, handoff, one-shot requests, the proxy, the tokenizer and output budgets.
- Text dialects for tool calls: a request that needs one fails with "not supported yet". With them, taking dialect markup out of requests and putting it back into replies, and stopping a response with a made-up tool result.
- Finding and repairing Harmony leaks.
- Examples are not written into tool descriptions, and ids for calls that come without one are random instead of counted. Both wait for the text dialects of `omb_ai`; `pending_ai.blood` stands in for them.

## Tests

Upstream has no test of these types alone.

`fixtures/loop.txt` has 519 scripted runs, recorded with Bun 1.5.0 by `oracle/loop.ts` from upstream's `agentLoop` with its mock provider. `loop_scenarios_tests.blood` plays each with the same script and compares the events, the messages of the run, the messages of each request and the order in which the host was asked. The scenarios are in `oracle/scenarios.ts`: cases of upstream's own tests, calls whose arguments fit their tool's schema, can be repaired or are wrong, one run stopped at each point where the host or a tool is asked, a response broken off after each of its events, and 240 generated batches with failures, hooks, steering and stops. A scenario fixes the order of its calls by waiting for each other, never for time. Upstream's own tests of the loop are not ported one by one yet.

`loop_parts_tests.blood` covers what the recording cannot: work that a tool starts before its call is complete, arguments read while they arrive, steering during a response, the pause gate, and agents inside tool calls when every slot is taken. `tool_arguments_tests.blood` shows that wrong arguments never reach a tool. `request_watch_tests.blood` calls every operation of `CursorExec` and `StreamHost` through the layers of this package and compares them with what the services declare, so a new operation that is not passed on fails there.

Both scripts import `oracle/scratch_home.ts` first, which ends them unless the home directory is a scratch directory.

`fixtures/events.txt` has 347 lines, recorded with Bun 1.5.0: samples of every message and event, damaged ones too, and all events and messages of two runs of upstream's `agentLoop` with its mock provider. The first run calls a tool that reports progress, one that fails and one that does not exist; the second is stopped before it starts. The format and the way to record it again are those of `packages/ai/PARITY.md`, with `packages/agent/oracle/events.ts`.
