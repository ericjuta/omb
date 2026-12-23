# omb_agent

Messages, events, tools and the host interface of the agent loop. The loop itself is not ported yet; `PARITY.md` lists what is missing.

| File | Holds |
|---|---|
| `messages.blood` | `AgentMessage`: what a conversation is made of |
| `events.blood` | `AgentEvent`, `AgentToolResult`, `AgentEventStream` |
| `tools.blood` | `AgentTool` and the service `AgentTools` that runs tools; `ToolBatch` |
| `types.blood` | `AgentContext`, `AgentState`, `AgentLoopConfig` and what the host's operations take and return |
| `host.blood` | the services `AgentHost` and `AgentQueueHost` |
| `telemetry.blood`, `run_collector.blood` | telemetry configuration, its service and the summary of a run |

## Messages

`AgentMessage` has all roles, those of `coding-agent` too, because a Blood enum cannot be extended from another package. `AgentMessage.Llm` holds the messages a provider can be sent. A message with an unknown role, or one too damaged to use, is `Unknown` and is written back as it came. So a stored conversation never loses a message.

## Data and services

Upstream's `AgentTool` and `AgentLoopConfig` mix data with functions. Blood cannot store a closure in a struct, so each is split in two:

| Data | Functions |
|---|---|
| `AgentTool` | service `AgentTools`; each operation gets the tool it is about |
| `AgentLoopConfig` | service `AgentHost` |
| `AgentTelemetryConfig` | service `AgentTelemetryHost` |

It is a service and not an enum of kinds, because the callers are in other packages: a test, a subagent or an extension supplies its own layer, and this package need not know it. Every operation but `AgentTools.execute` and `AgentHost.convert_to_llm` has a default that acts as if upstream's callback were not set, so a test host writes one function.

Operations cannot declare `needs`. A layer that waits, reads files or asks a signal says so itself:

```blood
layer MyTools: AgentTools needs { std.sys.Clock, std.tasks.Tasks } {
    fn execute(tool: AgentTool, args: std.json.Value, context: ToolCallContext, batch: ToolBatch) -> AgentToolResult fails { ToolError } {
        if context.signal.is_aborted() { fail ToolError { message: "stopped" } }
        ...
    }
}
```

A layer with many tools finds the implementation by `tool.name()`, or by `tool.handle` when names are not enough.

## Events

`AgentEventStream` is an `omb_ai.EventStream` with the live message of the run. `MessageUpdate` events carry no message in the process; read `live`, or call `with_message` for the full JSON. `omb_ai`'s README explains why.

## Batches

The tool calls of a message start together. A call whose result depends on an earlier one waits for it with `ToolBatch.wait_earlier`, and the loop marks each call with `settle` when it has finished, whatever came of it.
