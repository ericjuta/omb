# omb_ai parity

Ports the shared types of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `types.ts`, `utils/event-stream.ts`, `tool-effects.ts`, and the declarations other packages need from `auth-retry.ts`, `utils/harmony-leak.ts`, the Anthropic slow mode, the Cursor provider and the providers' options.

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
| `Usage` | here and in `omb_catalog`; `counts` and `set_counts` convert, because only the stored form keeps unknown members |

## JSON

What `packages/wire/PARITY.md` says about numbers, lone surrogates and nesting holds here. Upstream does not check stored messages; `README.md` says how damaged ones are read.

## Missing

- `AIError.classifyMessage` (`error/flags.ts`). `push` and `finish` therefore do not set `error_id` on failed responses.
- `streamSimple`, the providers, credentials and retries. The types for them are here, but nothing calls them yet.
- The functions of `auth-retry.ts`, `utils/harmony-leak.ts` and the Anthropic slow mode.

Not ported, as macOS only: the options of `apple-foundation-models`.

## Tests

| Upstream test | Ported |
|---|---|
| `service-tier-premium-requests.test.ts` | all |
| `tool-effects.test.ts` | all |
| `event-stream.test.ts` | 4 of 6 |

The two tests about classified `errorId` ("stamps terminal error events with a classified errorId", "upgrades raw status fallback ids after final terminal text is available") need `classifyMessage` and come with it.

`fixtures/messages.txt` has 450 lines, recorded with Bun 1.5.0: samples of every type; each with every member missing, `null` or of the wrong type; keys in another order; unknown members; and the messages and events of upstream's Anthropic and OpenAI providers reading recorded frames. No request is sent. Each line has a type, `known` or `raw` (upstream lets it pass, but a member that omp needs is damaged), the JSON, and what `JSON.stringify` makes of it when that is different.

To record it again, copy `packages/ai/oracle` and `packages/agent/oracle` into the same places of an upstream checkout with its dependencies installed, point `HOME` at an empty directory, and run there:

```sh
bun packages/ai/oracle/messages.ts <omb>/packages/ai/fixtures/messages.txt
```
