# omb_ai parity

Ports the parts of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11 that every provider uses. So far:

- `types.ts`, `utils/event-stream.ts`, `tool-effects.ts`, and the declarations other packages need from the Anthropic slow mode, the Cursor provider and the providers' options;
- all of `error/`, with `utils/retry-after.ts` and `utils/http-inspector.ts`;
- `providers/transform-messages.ts`, `inference-headers.ts`, `stencil-speed.ts`, `vision-guard.ts`;
- `dialect/thinking.ts`, `fenced-thinking.ts`, `demotion.ts`;
- from `utils/`: `abort`, `blob-ref`, `block-symbols`, `deterministic-id`, `narration`, `provider-latch`, `provider-response`, `reasoning-source`, `retry-wait`, `sse-debug`, `text-content`, `tool-call-arguments`, `tool-carry`, `tool-choice`, `tool-names`;
- the prompt and cache functions of `utils.ts`;
- `utils/schema/`, `utils/validation.ts` and `providers/grammar.ts`;
- `utils/empty-completion-retry.ts` and `providers/mock.ts`;
- `auth-retry.ts` and `oneshot-retry.ts`;
- all of `dialect/`, with `utils/stream-markup-healing.ts`, `leaked-thinking-stream.ts`, `tool-markup-defuse.ts`, `streaming-reasoning.ts` and `harmony-leak.ts`;
- `utils/thinking-loop.ts`, `tool-call-loop-guard.ts`, `tool-input-loop.ts` and `glyph-codec.ts`;
- the endpoint functions of `providers/anthropic-state.ts`;
- the limits on silence of `utils/idle-iterator.ts` and `providers/register-builtins.ts`.

## Another shape

| pi-ai | omb_ai |
|---|---|
| `streamSimple`'s options and each provider's own | `StreamOptions`, with one part for each provider |
| callbacks in the options | service `StreamHost` |
| `signal` and other `AbortSignal` options | `StreamSignals`, passed beside the options |
| `CursorExecHandlers` | service `CursorExec`; `None` is a missing handler |
| `providerSessionState` | a service of each provider, keyed by `StreamOptions.provider_session` |
| the error classes | `Error`, whose `name` is the class |
| `event.partial`, `event.message` | not set on events in the process; `LiveMessage` holds the message, `with_message` fills it in |
| `for await` over a stream | `next(signal)`; there is one reader, and `break` is `stop_reading()` |
| symbol-keyed members | `Unsaved` fields |
| `configureCredentialRedaction`, `withCredentialRedaction` | `StreamOptions.redact_credentials` and `TransformMessagesOptions.redact_credentials` |
| `transformMessages(messages, model, normalize)` | `transform_messages` with `normalize_ids`; `transform_messages_with` takes a normalizer |
| `Date.now()` for made-up tool results | `TransformMessagesOptions.now` |
| `withInferenceUserAgent` | `apply_user_agent` on the headers of a request |
| `AbortSourceTracker` | `FailureContext.stopped_by(caller, local_reason)` |
| `normalizeSchemaForGoogle`, `ForMCP`, `ForMoonshot` | `normalize_schema` with a `SchemaTarget` |
| schemas that remember what was worked out for them | worked out again each time; keep the result where it matters |
| `validateToolArguments` of a tool with callbacks in its type | `validate_tool_arguments_with` takes their `Rules` |
| `withReplaySafeStreamRetry` around a function | a loop with `ReplaySafeRetries`; the stream itself holds events back |
| `iterateWithIdleTimeout` around a provider's stream | `pass_on_watched` with a stream from `ahead_of`, which writes to the same message until it is cut off |
| `retryTransientCompletion` | `retry_transient_completion`: `signal`, `getResponseHeaders`, `onAttempt` and `onRetry` are arguments; the random part of the wait comes from `std.sys.Random`; an abort during a wait is an `AbortError` with the signal's reason |
| `wrapInbandToolStream`, `wrapLeakedThinkingStream`, `applyGlyphCodec(...).wrap` | `read_inband_stream`, `heal_leaked_thinking`, `decode_glyph_stream`: the caller runs the provider in a task beside them |
| `withDefusedToolMarkup` | `defuse_request`, then `restore_calls` on the stream |
| `withThinkingLoopGuard` | `LoopGuard.pump`, `LoopCut.attempt` and `.continued`, `CutAttempt.report`; `omb_ai_stream` puts them together |
| `exemptionAlias` of `ToolCallLoopGuard` | `ToolCallLoopTurn.exempt_call_ids` |
| `transportExhaustedMessages` | `AssistantMessageEventStream.mark_transport_exhausted` |
| `MockModel` | services `MockModel` (the script) and `MockHandler`, layer `MockStreams` |
| `Usage` | here and in `omb_catalog`; `counts` and `set_counts` convert, because only the stored form keeps unknown members |

## JSON

What `packages/wire/PARITY.md` says about numbers, lone surrogates and nesting holds here. Upstream does not check stored messages; `README.md` says how damaged ones are read.

## Left out on purpose

- What reads the headers of the Anthropic slow mode (`anthropic-slow-mode.ts`): only a Claude subscription gets that mode, and the provider side of it is not ported.

## Different results

- **A reply that makes the same tool call 16 times in a row is cut** (omp 19.9: `a88d3dd40`, `f0d15c3ab`, `5d37b650b`), and the model gets one more request with all that it wrote before. 19.8.11 reads on until the output limit. Calls that differ, or that stand in different replies, do not count together; omb also starts to count anew when a provider starts a reply over, which upstream does not.
- **A call that a model writes as text runs only when `StreamOptions.text_tool_calls` is `true`** (omp since `7d1befff3`, after 19.8.11). Without a word it does not run, and the model gets a failed call for it, with the words of that later version. 19.8.11 runs it unless the option is `false`. The failed call keeps the arguments, where 19.8.11 keeps the markup. The later version's check whether a call has its `i` (`textCallLacksIntent`) is not here.
- `pass_on_watched` takes an event that has come before its limit ran out, however late it is read; upstream may still give up. When the caller stops a request, the message keeps what was written: omb's agent loop reads the same message, where upstream's has the text from earlier events and the stream's own result is empty.
- A schema, or arguments, whose members have names such as `"0"` keep them in the order in which they were written, where JavaScript lists them first. `JsonObject` lists them as JavaScript does.
- An item that a model skips in a flattened list (`a[1].b` without `a[0]`) becomes `null`; upstream leaves a hole.

- A tool whose whole schema is `true` or `false` works; upstream throws a `TypeError`.
- `sanitize_schema_for_strict_mode` with a definition that contains itself: a member that may be `null` keeps that in every copy, where upstream drops it from the second. A definition that is nothing but a reference to itself ends in `{}`, where upstream's stack overflows. `try_enforce_strict_schema` never changes the schema it is given; upstream may add a `const` to its `enum`.

## Missing

- `utils/schema/compatibility.ts`, which only upstream's own tests use, and `utils/foundation-models.ts` (macOS).
- `streamSimple`, the providers and credentials are in packages of their own (`ai_stream`, `ai_anthropic`, `ai_auth` and others).
- In `utils.ts`: what replays OpenAI Responses history. It belongs to the OpenAI family.
- `raceWithSignal`, `resolvePeer`, `withResolvedHeaders`: Blood's signals, the gateway and the catalogue cover them.
- `wrapCursorExecHandlers` of `utils/glyph-codec.ts`: Cursor's tools get their arguments as the model wrote them.
- `iterateWithTerminalGrace` and `armPreResponseTimeout` of `utils/idle-iterator.ts`: the providers that need them have their own.

Not ported, as macOS only: the options of `apple-foundation-models`.

## Tests

| Upstream test | Ported |
|---|---|
| `service-tier-premium-requests.test.ts` | all |
| `tool-effects.test.ts` | all |
| `event-stream.test.ts` | all |
| `empty-completion-retry.test.ts` | all |
| `oneshot-retry.test.ts` | all |
| `stream-timeout-defaults.test.ts` | all but `iterateWithTerminalGrace`, and the two about timers and iterators left behind: there are none |
| `register-builtins.test.ts` | the limits, stalls, aborts and local work, here and in `omb_ai_stream`; the replacement of a provider's module at run time does not exist |
| `mock-provider.test.ts` | all but the two that hand it a foreign model or an iterator: there is no such model, and a script is a list |
| `thinking-loop.test.ts` at 19.9.1, "repeated tool calls in one reply" | all, in `thinking_loop_tests.blood` |
| what upstream's tests ask the functions above | all, as recorded calls |
| `claude-block-healing`, `gemini-gemma-dialect`, `glyph-codec`, `harmony-leak`, `harmony-marker-escaping`, `inband-tools`, `leaked-thinking-stream`, `owned-stream-*`, `stream-markup-healing`, `thinking-loop`, `tool-call-loop-guard`, `tool-examples`, `tool-input-loop`, `tool-markup-defuse*`, `zai-block-healing` | as recorded calls, below; what they check of a whole request belongs to `omb_ai_stream` and the providers |

### Recorded calls

Most of upstream's tests of these functions check what a call returns. `oracle/record.ts` wraps the functions that `oracle/calls.ts` names and writes down every call that upstream's whole test directory makes: function, arguments, result. `replay_tests.blood` makes the same calls here and compares the results as text. The generators do the same with random input.

| Recording | From upstream's tests | Random |
|---|---|---|
| `errors` | 1,612 calls, all kept in `fixtures/calls_errors.tsv` | 90,698 agreed, 1,512 kept |
| `messages` | 4,300 agreed, 1,216 kept | 29,953 agreed, 1,420 kept |
| `schemas` | 989 calls, all kept in `fixtures/calls_schemas.tsv` | 30,102 of 30,119 agreed, 463 kept |
| `scanners` | 1,052 agreed, 420 kept | 15,594 agreed, 240 kept |
| `dialects` | 348 calls, all kept in `fixtures/calls_dialects.tsv` | 14,930 agreed, 1,124 kept |
| `streams` | 1,063 of 1,064 agreed, 204 kept | 2,046 agreed, 115 kept |
| `loops` | 1,102 agreed, 518 kept | 7,134 agreed, 1,694 kept |

The one stream that differs was changed by another function after it had ended, and the recorder saw the changed message.

`scanners`, `streams` and `loops` record objects and streams, not calls: every piece that goes in, and what comes out after each.

Left out: four calls with a thrown `null` or an object that is no error, and six with half a message or a `Headers` object. Neither exists here. A cause that leads back to itself cannot be built either. Of `loops`, calls of the loop guard for streams that hold a host object or a mock model: `mock_tests.blood` and `omb_ai_stream` cover the guard as a whole. Of `schemas`, three calls about `undefined` or -0, which JSON does not have, and eleven calls of tools whose type holds a callback or a limit that has no text form.

To record again, copy `packages/ai/oracle` into an upstream checkout with its dependencies installed, and run in `packages/ai` with a home of its own, because upstream's code reads and writes under the home directory:

```sh
S=<scratch directory>
clean() { <omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h "$@"; }
clean RECORD=messages RECORD_OUT=<file> bun test --preload ./oracle/record.ts test/
clean RECORD=messages RECORD_OUT=<file> bun test --preload ./oracle/record.ts ./oracle/generate_messages.ts
bun oracle/sample.ts <file> <omb>/packages/ai/fixtures/calls_messages.tsv 300000
```

For `errors`, set `RECORD_TEXTS` to the test files whose texts `generate_errors.ts` shall use. To compare a whole recording, set `OMB_AI_CALLS` to it and run the tests.

### Stored messages

`fixtures/messages.txt` has 450 lines, recorded with Bun 1.5.0: samples of every type; each with every member missing, `null` or of the wrong type; keys in another order; unknown members; and the messages and events of upstream's Anthropic and OpenAI providers reading recorded frames. No request is sent. Each line has a type, `known` or `raw` (upstream lets it pass, but a member that omp needs is damaged), the JSON, and what `JSON.stringify` makes of it when that is different.

To record it again, copy `packages/ai/oracle` and `packages/agent/oracle` into the same places of an upstream checkout with its dependencies installed, and run there:

```sh
<omb>/scripts/offline bun packages/ai/oracle/messages.ts <omb>/packages/ai/fixtures/messages.txt
```
