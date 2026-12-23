# omb_agent

The agent loop: it asks the model, runs the tools the model calls, and asks again until there is nothing more to do. `PARITY.md` lists what is missing.

| File | Holds |
|---|---|
| `messages.blood` | `AgentMessage`: what a conversation is made of |
| `events.blood` | `AgentEvent`, `AgentToolResult`, `AgentEventStream` |
| `tools.blood` | `AgentTool` and the service `AgentTools` that runs tools; `ToolBatch` |
| `types.blood` | `AgentContext`, `AgentState`, `AgentLoopConfig` and what the host's operations take and return |
| `host.blood` | the services `AgentHost` and `AgentQueueHost` |
| `telemetry.blood`, `telemetry_spans.blood`, `telemetry_content.blood`, `run_collector.blood` | telemetry configuration, the spans of a run and what they hold, and the summary of a run |
| `agent_loop.blood` | `agent_loop` and `agent_loop_continue`: a run from its start to its end |
| `agent_loop_request.blood` | one request and its response |
| `agent_loop_tools.blood`, `tool_dispatch.blood` | the calls of one response |
| `speculative_execution.blood` | work that tools start while their call still arrives |
| `request_watch.blood` | what the loop and a provider tell each other during a request |
| `abort.blood`, `pause.blood`, `tool_slots.blood` | stopping a run, pausing the process, and how many calls run at once |
| `pending_ai.blood` | stand-ins for functions that `omb_ai` lacks so far |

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

## Running

A run needs the services of the bundle `LoopServices`. Those of a program that adds nothing of its own:

```blood
provide {
    std.sys.Host, std.tasks.PoolTasks, omb_utils.Env.Of(variables), MyLogger,
    MyHost, MyTools, MyProvider, omb_ai.StreamHost.None,
    AgentTelemetryHost.None, Tracer.None, PauseGate.Live, ToolSlots.Of(64), RequestWatch.Live,
} {
    let abort = RunAbort.new()
    let out = AgentEventStream.new()
    let context = agent_loop(prompts, AgentContext { tools: .Some(tools) }, AgentLoopConfig { model }, abort, out)
    ...
}
```

`agent_loop` works in the caller's task and returns when everything it started has ended, so another task reads the events. `RunAbort` stops a run and says why; whoever may stop it holds a share.

Each call of a batch is a task. One more task, the batch's owner, starts them and does all that has an order: a call's updates are reported before its end, and results enter the conversation in the order of the calls. Every call gets exactly one result, also when the run is stopped.

A waiting call holds a thread. `ToolSlots` limits how many calls run at once in the process; the others start later. A batch may always run one call without a slot, so an agent inside a tool call can go on when all slots are taken. A program with a budget of its own supplies its own layer.

A program puts `WatchedStreamHost` and `WatchedCursorExec` around its own `StreamHost` and `CursorExec`. Without the first, telemetry has no response headers and a provider cannot take steering into its response.

A tool call that no loop makes, such as one from a command or from another tool, takes its context from `ToolCallContext.outside_loop` and its batch from `ToolBatch.of_one`.
