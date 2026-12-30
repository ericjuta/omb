# omb_agent

`Agent` holds a conversation, queues messages and works on them; the agent loop under it asks the model, runs the tools the model calls, and asks again until there is nothing more to do. `PARITY.md` lists what is missing.

| File | Holds |
|---|---|
| `messages.blood` | `AgentMessage`: what a conversation is made of |
| `events.blood` | `AgentEvent`, `AgentToolResult`, `AgentEventStream` |
| `tools.blood` | `AgentTool` and the service `AgentTools` that runs tools; `ToolBatch` |
| `types.blood` | `AgentContext`, `AgentState`, `AgentLoopConfig` and what the host's operations take and return |
| `host.blood` | the services `AgentHost`, `AgentQueueHost` and `AgentQueueGate` |
| `agent.blood` | `Agent`: its state, settings and queues, and the tools it has committed to; the service `AgentListener` |
| `agent_run.blood` | the runs of an `Agent`: `prompt`, `continue_run`, `abort`, `reset` |
| `agent_loop_host.blood` | the host that `Agent` puts around the session's own |
| `telemetry.blood`, `telemetry_spans.blood`, `telemetry_content.blood`, `run_collector.blood` | telemetry configuration, the spans of a run and what they hold, and the summary of a run |
| `oneshot.blood` | `complete_oneshot`: a request outside a run, with a span |
| `agent_loop.blood` | `agent_loop` and `agent_loop_continue`: a run from its start to its end |
| `agent_loop_request.blood` | one request and its response |
| `agent_loop_tools.blood`, `tool_dispatch.blood` | the calls of one response |
| `speculative_execution.blood` | work that tools start while their call still arrives |
| `request_watch.blood` | what the loop and a provider tell each other during a request |
| `abort.blood`, `pause.blood`, `tool_slots.blood` | stopping a run, pausing the process, and how many calls run at once |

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

## Agent

```blood
let agent = Agent.new(AgentState { model: .Some(model), system_prompt: ["..."], tools })
agent.prompt_text("fix the test")?      // returns when the run has ended
agent.steer(message)                    // from any task: goes in after the calls that run now
agent.follow_up(message)                // goes in when the run would end
agent.abort(.Text("stopped by the user"))
agent.release()
```

An `Agent` is a handle; give each task its own `share()`. `prompt` and `continue_run` need the services of the bundle `AgentServices`: those of a run, and

| Service | Asked |
|---|---|
| `AgentListener` | hears the events of the run, in the task that called `prompt`, after the state has changed |
| `AgentQueueHost` | before queued messages are taken, and to prepare them |
| `AgentQueueGate` | at every change of a queue: which messages may leave it, and that a display must be drawn again |

An operation of the first two and of `AgentHost` may steer, queue, stop the run or change the settings, but must not wait for the run to end. An operation of `AgentQueueGate` must not change a queue.

A run that fails still ends with an assistant message that has the error, so `prompt` itself fails only when no run began: another one is under way (`AgentBusyError`), or there is no model.

The session's `AgentHost` is not asked for what the agent knows itself: the model, the thinking level, the committed tools and the queues.

## Pausing

`PauseGate` holds every run before its next request and before the next tool starts; what runs already goes on to its end. `pause()` returns at once. A run rests only when the host hears `on_pause_change(true)`, so show "paused" from then on. `resting()` counts the runs that do.

A tool that the host lets start early (`AgentHost.authorize_launch`) starts while a response still arrives, and the loop doesn't look at the gate there, as upstream doesn't. A host that shows "paused" must refuse in `authorize_launch` while `PauseGate.is_paused()`. The call then runs later like any other.

## Running

A run needs the services of the bundle `LoopServices`. Those of a program that calls the loop itself and adds nothing of its own:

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

A waiting call holds a thread. `ToolSlots` limits how many calls run at once in the process; the others start later. The only call that a batch runs takes no slot, so an agent inside a tool call can go on when all slots are taken. A program with a budget of its own supplies its own layer.

A program puts `WatchedStreamHost` and `WatchedCursorExec` around its own `StreamHost` and `CursorExec`. Without the first, telemetry has no response headers and a provider cannot take steering into its response.

A tool call that no loop makes, such as one from a command or from another tool, takes its context from `ToolCallContext.outside_loop` and its batch from `ToolBatch.of_one`.
