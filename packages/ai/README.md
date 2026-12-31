# omb_ai

Messages, tools, request options and response streams: the types that everything talking to a model shares. Port of the shared part of upstream `packages/ai`; `PARITY.md` lists what is here and what is not.

| File | Holds |
|---|---|
| `types.blood` | content blocks, tool calls, provider payloads, messages, tools, `Context`, `AssistantMessageEvent` |
| `message_codec.blood` | reading messages with damaged members |
| `usage.blood` | token counts and prices as messages store them |
| `event_stream.blood` | `EventStream`, `LiveMessage`, `AssistantMessageEventStream` |
| `options.blood` | `StreamOptions`, with a part for each provider, and `StreamSignals` |
| `stream_host.blood` | the services `StreamHost` (what upstream passes as callbacks) and `Streams` (`streamSimple`) |
| `cursor.blood` | the service `CursorExec`: local tools that Cursor's server runs |
| `error.blood` | `Error`, the one error type of requests |
| `service_tier.blood`, `tool_effects.blood` | which tier a request is sent with; which tool call waits for which |
| `auth_retry.blood`, `oneshot_retry.blood` | another key after a refusal; a single request that is sent again |
| `anthropic_slow_mode.blood`, `harmony_leak.blood` | types that the hosts use; the logic of the first belongs to a later slice, that of the second is in `utils/harmony_detection.blood` |
| `error/` | what a failure means: `Error.classify` and the questions about it, error texts, retries |
| `providers/` | messages made ready for one model, headers, stand-ins for media, the endpoint of Anthropic's own models |
| `dialect/` | reasoning and tool calls written as text, in eleven dialects |
| `schema/` | tool schemas as each host accepts them, and checks of values against a schema |
| `utils/` | prompt cache, tool choice, tool arguments and their validation, retries, limits on silence (`idle_watch.blood`), reports to the host, `JsonObject` |
| `unsaved.blood` | fields that exist only in memory |

## Writing a provider

A provider is a function that gets a request and an `AssistantMessageEventStream` to write to:

```blood
out.start(AssistantMessage.start(api, provider, model, now))
let at = out.open(AssistantContent.text(""))
out.append(at, "Hel")
out.append(at, "lo")
out.close(at)
let _ = out.edit { mut m => m.usage.output = 2.0 }
out.finish()
```

`open`, `append` and `close` change the message and queue the event for it. `edit` changes what no event reports. `finish` ends the response as the message's `stop_reason` says. The table at the top of `event_stream.blood` lists the ways to end.

To report a failure after the response has begun, set `stop_reason` and `error_message` and call `finish`; before that, call `fail`.

Read a stream in another task with `next(signal)`, and take the message with `result(signal)` or `take_result(signal)`. The writer never waits for the reader. Whoever made the stream releases it when both tasks are done.

A response that ends before its first real output may start over. `utils/replay_safe_retries.blood` shows the loop.

## Calls and reasoning written as text

Some models write tool calls and reasoning into their text, each in its own dialect (`omb_catalog.Dialect`).

| To | Use |
|---|---|
| read a dialect piece by piece | `create_inband_scanner`, then `feed` and `flush` |
| send tools and past calls to a model as text | `render_inband_tool_prompt`, `inband_system_prompt`, `encode_inband_tool_history` |
| read a whole reply that way | `read_inband_stream`; `parse_inband_tool_message` for a finished message |
| find calls and reasoning that a host failed to take out of the text | `MarkupHealingScanner` in the provider; `heal_leaked_thinking` around any provider |
| keep reasoning apart that comes in several fields | `StreamingReasoning` |
| show examples of a tool | `render_tool_examples` |

A call that a host failed to take out runs only when the request says so (`StreamOptions.text_tool_calls`). Otherwise the model hears that nothing ran.

What the model is shown may itself have such markup in it, for example when it reads this file. `defuse_request` breaks it with an invisible character. `AssistantMessageEventStream.restore_calls` takes the character out of the calls again, before a tool sees them, and `restore_reply_text` out of the text.

`read_inband_stream`, `heal_leaked_thinking` and `decode_glyph_stream` read one stream and write another. Run the provider in a task beside them, with a stream from `AssistantMessageEventStream.inside`.

## Replies that go wrong

| What | Where |
|---|---|
| the provider falls silent | `pass_on_watched` |
| the model repeats its words, or one tool call | `LoopGuard`: `pump` passes the reply on and gives a `LoopCut` when it loops; `LoopCut.continued` is the request for one more try |
| the arguments of a call repeat without end | `ToolInputLoopDetector` |
| the same call comes turn after turn | `ToolCallLoopGuard` |
| GPT's Harmony markup shows up in the reply | `detect_harmony_leak_in_message`, `recover_harmony_tool_call` |
| the model cannot tell private-use characters apart | `encode_glyphs` in the request, `decode_glyph_stream` for the reply |

## Tool schemas

`tool_wire_schema(tool)` gives a tool's parameters as a draft 2020-12 schema. Then a provider makes what its host accepts of it: `normalize_schema` for Google, MCP servers and Moonshot, `try_enforce_strict_schema` for strict tools of OpenAI, `sanitize_schema_for_...` for the others.

`validate_tool_arguments(tool, call)` checks what a model sent. It first undoes common mistakes: numbers and lists written as text, `null` for "not given", a wrong name for the only argument. The schema decides whether the result counts. The error's message is written for the model.

## Tests with a model

`MockStreams` answers requests from a script; see `providers/mock.blood`.

## The live message

Upstream's events all point to one message object, so the `partial` of an old event already shows newer text. Copying the message into each event would take quadratic time instead. Here the stream keeps the message once, as `LiveMessage`, and events in the process carry none. `AssistantMessageEvent.with_message` fills it in for a consumer that sends whole events as JSON.

`AssistantMessageEventStream.writing_to(live.share())` lets a response write into a message that somebody already watches. The agent loop uses that, so nothing is copied from the provider to the screen.

The function given to `look` or `edit` holds the message meanwhile: it must not wait or touch the message in another way.

## Services with defaults

Blood cannot store a closure in a struct, so upstream's callbacks are service operations. Every operation of `StreamHost` and `CursorExec` has a default that acts as if the callback were not set. A layer writes only what it needs:

```blood
layer Quiet: StreamHost {
    fn on_provider_latch(latch: ProviderLatch) { ... }
}
```

Operations cannot declare `needs`; the layer does. State that a provider keeps between requests belongs in a service of its own, keyed by `StreamOptions.provider_session`.

## Stored messages

Decoding and encoding a message gives the same bytes back, unknown members included. A member that the message can do without and that has the wrong shape reads as missing and is written back as it was. A block, payload or event that cannot be read is `Unknown` and keeps its JSON.

A message with a damaged required member does not decode as `Message`. Read stored conversations as `omb_agent.AgentMessage`, which keeps it as `Unknown`.

Fields of type `Unsaved` are upstream's symbol-keyed and in-memory members. They are never read or written.
