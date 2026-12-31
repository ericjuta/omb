# omb_agent parity

Ports the types and the agent loop of upstream `packages/agent` (`@oh-my-pi/pi-agent-core`) at 19.8.11: `types.ts`, the message types of `compaction/messages.ts`, `run-collector.ts`, `telemetry.ts`, `agent-loop.ts`, `agent.ts` and the small files it uses. `AgentMessage` also has the roles that `coding-agent` adds in `session/messages.ts`.

## Another shape

| pi-agent-core | omb_agent |
|---|---|
| `AgentTool` with functions | `AgentTool` for the data, service `AgentTools` for the functions. A gate can bind target keys to one call without changing its arguments. |
| callbacks of `AgentLoopConfig` | service `AgentHost`; `beforeToolCall` and `afterToolCall` fail with `ToolError` |
| `beforeToolCall` changes the response to an aborted one | `stops_response` in its answer |
| listeners hear of an event before the next one is read | they may come late; `on_response_read` waits for them once, before the response counts as complete |
| queue callbacks | services `AgentQueueHost` and `AgentQueueGate`; a prepared batch and a late aside are named by a ticket instead of a function |
| hooks of the telemetry configuration | service `AgentTelemetryHost` |
| `CustomAgentMessages`, extended by declaration merging | all roles in `AgentMessage` |
| `message` and `partial` of `message_update` | not set on events in the process; see `AgentEvent.with_message` |
| `onUpdate` and added context of a running tool | `ToolCallContext.reports`, a channel |
| tool calls as promises on one thread | each call is a task; independent calls end in any order |
| no limit on calls at a time | `ToolSlots` |
| the active span, taken from the context of the caller | `AgentTelemetryConfig.parent` and `ToolCallContext.span` |
| `message_start` of a response with what it already holds | with empty content |
| `Agent.subscribe`, `onQueueChange` and the other hooks that are added and removed | the services of `AgentServices`, provided once |
| a queued message is recognised by its identity | by what it says, with its time |
| a listener may run after the loop has looked at the queues again | the loop waits until the listener has handled what was reported, so steering that a listener queues at `turn_end` is the input of the next request and a follow-up that of a later one |
| a call looks at the pause gate, then starts at once | it looks when it is let through and again directly before its tool starts, because another task runs it |
| each request gets its own `liveSteering` | a provider asks through `RequestWatch`, and a task of the loop answers while the response arrives, because a provider is built before there is a run |
| after leaked Harmony text in the answer to steering, the run ends without another try, because nothing else is pending | the request is made again |
| settings with a setter each | `AgentSettings`, set as a whole |

## Later than 19.8.11

- **Tools are offered as text only when `text_tool_calls` is `true`** (`7d1befff3`): a dialect of the model or of the settings counts for nothing otherwise, and a model that takes no tools in any other way gets none. `Agent.withholds_tools` says so to the host. `AgentHost.text_tool_calls` is asked before each request.
- **After the output limit has cut a response inside its calls, the loop asks again three times in a row at most** (`bf774d23a`); then the run ends on that response. New input, a tool that began to run, and a reply without calls that shows something start the count again. 19.8.11 asks without end.
- **What a tool returns as its failure is in the status of its span only when content is recorded in full** (`12e020a73`, `8f4de3457`); otherwise the status says `tool_error`. It can be all of the tool's output. 19.8.11 always writes it. An error that a tool raised is there in any case, as upstream still has it.

## Missing

- The proxy (`proxy.ts`), because in upstream only its own tests and a benchmark use it, and `Agent.tokenizer`. `omb_compaction` has compaction, handoff, the tokenizer and output budgets.
- Context that a tool adds to a result for Cursor's server (`TOOL_RESULT_ADDITIONAL_CONTEXT`): `omb_ai.CursorExecResult` has no place for it, so it is lost.

## Tests

Upstream has no test of these types alone.

`agent_queue_tests.blood` ports `queued-message-preparation.test.ts` whole. `agent_tests.blood` ports `continue-empty-transcript.test.ts` and of `agent.test.ts` the tests of prompts, continuing, steering, stopping, failures, tool choice, settings read for each request, and late results. `agent_paths_tests.blood` ports `wire-tools-carry`, `sent-tool-definitions`, `agent-side-request-context`, the tests of `live-steering`, `pause-gate` and `soft-tool-requirement` that use `Agent`, and of `agent.test.ts` a change of model during a run, the wording of calls that were cut short, added context, detaching a tool and a result from Cursor's server.

`normalize_tests.blood` ports `normalize-tools-prune.test.ts`, `otel-traceparent-env.test.ts` and the sums of `run-summary.test.ts`; `oneshot_tests.blood` ports `instrumented-oneshot-retry.test.ts`; `loop_hooks_tests.blood` ports tests of `agent-loop.test.ts` about fallback tools, asides, hidden arguments, the deadline and interrupted arguments.

`telemetry_spans_tests.blood` ports the tests of `otel.test.ts` at 19.9.1 about the error text of a tool.

`request_watch_tests.blood` and `agent_paths_tests.blood` also have its cases of masking and rewriting results of Cursor's server and of an update that comes after the run; `Agent.emit_external_event` tells it. A rewrite that the provider does not wait for has no counterpart, because `CursorExec.on_tool_result` returns the rewritten result.

Not ported yet: `agent-log-context`: a host sets the context of its log around the run itself. The test that a refusal is not shown again belongs to the host's `convert_to_llm`, and those of prompt caching to the providers.

Tests of `F3 in-place state mutation` and of removing one of two equal hooks have nothing to test here: a caller only ever gets copies, and hooks are services.

`fixtures/loop.txt` has 606 scripted runs, recorded with Bun 1.5.0 by `oracle/loop.ts` from upstream's `agentLoop` with its mock provider. `loop_scenarios_tests.blood` plays each with the same script and compares the events, the messages of the run, the messages of each request and the order in which the host was asked. The scenarios are in `oracle/scenarios.ts`: cases of upstream's own tests, calls whose arguments fit their tool's schema, can be repaired or are wrong, one run stopped at each point where the host or a tool is asked, a response broken off after each of its events, 240 generated batches with failures, hooks, steering and stops, four runs in each of the 11 text dialects, and eight with leaked Harmony text. For the last two kinds the size of the system prompt, the number of tools, the temperature and whether there is a tool choice are compared as well. The status of 17 spans of failed calls is that of the later version named above; `oracle/loop.ts` writes it so. 35 runs are about telemetry, and 66 generated or older ones have it on: for all of these the spans with their attributes, errors and exceptions are compared, and what the host's hooks were asked, in order. Latencies are left out, and a warning that comes twice counts once. A scenario fixes the order of its calls by waiting for each other, never for time. Upstream's own tests of the loop are not ported one by one: `oracle/scenarios.ts` has the cases of most. Without a counterpart are hooks that throw while asides are given up, a steering watch that fails or never returns, and a gate that stops the second try after leaked text.

`loop_parts_tests.blood` covers what the recording cannot: work that a tool starts before its call is complete, stopping a request whose model makes up a result, arguments read while they arrive, steering during a response, the pause gate, and agents inside tool calls when every slot is taken. `tool_arguments_tests.blood` shows that wrong arguments never reach a tool. `request_watch_tests.blood` calls every operation of `CursorExec` and `StreamHost` through the layers of this package and compares them with what the services declare, so a new operation that is not passed on fails there.

Both scripts import `oracle/scratch_home.ts` first, which ends them unless the home directory is a scratch directory and the process has no network (`unshare -rn`).

`fixtures/events.txt` has 347 lines, recorded with Bun 1.5.0: samples of every message and event, damaged ones too, and all events and messages of two runs of upstream's `agentLoop` with its mock provider. The first run calls a tool that reports progress, one that fails and one that does not exist; the second is stopped before it starts. The format and the way to record it again are those of `packages/ai/PARITY.md`, with `packages/agent/oracle/events.ts`.
