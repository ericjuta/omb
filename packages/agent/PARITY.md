# omb_agent parity

Ports the types of upstream `packages/agent` (`@oh-my-pi/pi-agent-core`) at 19.8.11: `types.ts`, the message types of `compaction/messages.ts`, the summary types of `run-collector.ts` and the configuration of `telemetry.ts`. `AgentMessage` also has the roles that `coding-agent` adds in `session/messages.ts`.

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

## Missing

- The agent loop and `Agent`, compaction, and everything else that is not a type.
- `SentToolDefinitions`; `AgentHost.note_sent_tools` and `with_inactive_tools` are its place.
- `AgentRunCollector` and the code that makes telemetry spans.

`renderCall` and `renderResult` are not part of `AgentTool`: drawing belongs to the interface.

## Tests

Upstream has no test of these types alone; the tests of the loop come with the loop.

`fixtures/events.txt` has 347 lines, recorded with Bun 1.5.0: samples of every message and event, damaged ones too, and all events and messages of two runs of upstream's `agentLoop` with its mock provider. The first run calls a tool that reports progress, one that fails and one that does not exist; the second is stopped before it starts. The format and the way to record it again are those of `packages/ai/PARITY.md`, with `packages/agent/oracle/events.ts`.
