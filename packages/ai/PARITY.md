# omb_ai parity

Ports the parts of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11 that every provider uses. So far:

- `types.ts`, `utils/event-stream.ts`, `tool-effects.ts`, and the declarations other packages need from `auth-retry.ts`, `utils/harmony-leak.ts`, the Anthropic slow mode, the Cursor provider and the providers' options;
- all of `error/`, with `utils/retry-after.ts` and `utils/http-inspector.ts`;
- `providers/transform-messages.ts`, `inference-headers.ts`, `stencil-speed.ts`, `vision-guard.ts`;
- `dialect/thinking.ts`, `fenced-thinking.ts`, `demotion.ts`;
- from `utils/`: `abort`, `blob-ref`, `block-symbols`, `deterministic-id`, `narration`, `provider-latch`, `provider-response`, `reasoning-source`, `retry-wait`, `sse-debug`, `text-content`, `tool-call-arguments`, `tool-carry`, `tool-choice`, `tool-names`;
- the prompt and cache functions of `utils.ts`.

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
| `Usage` | here and in `omb_catalog`; `counts` and `set_counts` convert, because only the stored form keeps unknown members |

## JSON

What `packages/wire/PARITY.md` says about numbers, lone surrogates and nesting holds here. Upstream does not check stored messages; `README.md` says how damaged ones are read.

## Left out on purpose

- `X-Claude-Code-Session-Id` towards Anthropic itself (`compat.official_endpoint`, or the provider `anthropic` when that is not known). There the header would name Claude Code to its own maker. Every other host that speaks Anthropic's API gets it, as upstream sends it.

## Missing

- `streamSimple`, the providers, credentials and retries. The types for them are here, but nothing calls them yet.
- In `utils.ts`: what replays OpenAI Responses history. It belongs to the OpenAI family.
- `raceWithSignal`, `resolvePeer`, `withResolvedHeaders`: Blood's signals, the gateway and the catalogue cover them.
- The functions of `auth-retry.ts`, `utils/harmony-leak.ts` and the Anthropic slow mode.

Not ported, as macOS only: the options of `apple-foundation-models`.

## Tests

| Upstream test | Ported |
|---|---|
| `service-tier-premium-requests.test.ts` | all |
| `tool-effects.test.ts` | all |
| `event-stream.test.ts` | all |
| what upstream's tests ask the functions above | all, as recorded calls |

### Recorded calls

Most of upstream's tests of these functions check what a call returns. `oracle/record.ts` wraps the functions that `oracle/calls.ts` names and writes down every call that upstream's whole test directory makes: function, arguments, result. `replay_tests.blood` makes the same calls here and compares the results as text. The generators do the same with random input.

| Recording | From upstream's tests | Random |
|---|---|---|
| `errors` | 1,612 calls, all kept in `fixtures/calls_errors.tsv` | 90,698 agreed, 1,512 kept |
| `messages` | 4,300 agreed, 1,216 kept | 29,953 agreed, 1,420 kept |

Left out: four calls with a thrown `null` or an object that is no error, and six with half a message or a `Headers` object. Neither exists here. A cause that leads back to itself cannot be built either.

To record again, copy `packages/ai/oracle` into an upstream checkout with its dependencies installed, and run in `packages/ai` with a home of its own, because upstream's code reads and writes under the home directory:

```sh
S=<scratch directory>
clean() { env -i PATH="$PATH" ORACLE_SCRATCH=$S HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h "$@"; }
clean RECORD=messages RECORD_OUT=<file> bun test --preload ./oracle/record.ts test/
clean RECORD=messages RECORD_OUT=<file> bun test --preload ./oracle/record.ts ./oracle/generate_messages.ts
bun oracle/sample.ts <file> <omb>/packages/ai/fixtures/calls_messages.tsv 300000
```

For `errors`, set `RECORD_TEXTS` to the test files whose texts `generate_errors.ts` shall use. To compare a whole recording, set `OMB_AI_CALLS` to it and run the tests.

### Stored messages

`fixtures/messages.txt` has 450 lines, recorded with Bun 1.5.0: samples of every type; each with every member missing, `null` or of the wrong type; keys in another order; unknown members; and the messages and events of upstream's Anthropic and OpenAI providers reading recorded frames. No request is sent. Each line has a type, `known` or `raw` (upstream lets it pass, but a member that omp needs is damaged), the JSON, and what `JSON.stringify` makes of it when that is different.

To record it again, copy `packages/ai/oracle` and `packages/agent/oracle` into the same places of an upstream checkout with its dependencies installed, point `HOME` at an empty directory, and run there:

```sh
bun packages/ai/oracle/messages.ts <omb>/packages/ai/fixtures/messages.txt
```
