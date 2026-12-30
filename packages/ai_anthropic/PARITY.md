# omb_ai_anthropic parity

Ports the Anthropic family of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `providers/anthropic.ts`, `anthropic-client.ts`, `anthropic-headers.ts`, `anthropic-http-options.ts`, `anthropic-state.ts`, `anthropic-wire.ts`, `anthropic-signature.ts`, `anthropic-compaction.ts`, the message threads, the refusal timeline, `anthropic-user-profiles.ts`, the part of `streamSimple` for this API, and `github-copilot-headers.ts` with `github-copilot-billing.ts`.

A request has the same address, headers and JSON text as upstream's for the same call, but for what the next section names. Events, messages, retries and what a session learns are the same too.

## Left out on purpose

- The connection made ahead of the first request, which asks for Claude Code's `/api/hello` (`connection-prewarm.ts`).
- The slow lane of a Claude subscription (`anthropic-slow-mode.ts`): its response headers are not read, no request asks for it (`anthropic-usage-limit: slow`), and the host state machine (`session/anthropic-slow-mode.ts`) is not ported. `omb_ai` has the types and the `StreamHost` hooks only.

The Claude subscription login is ported with Claude Code's request shape: its `User-Agent`, identity text, billing header and `cch` attestation, account and device ids, `x-claude-*` headers, `x-app: cli`, `X-Claude-Code-Session-Id`, the beta profile, TLS settings and the prompt-cache keepalive.

The prompt-cache keepalive is ported with the stream that arms it (`keepalive.blood`), but the 30-second touch loop (`serve_cache_keepalive`) runs in no host yet: the session's cache warmer is not wired, and with it goes `note_cache_activity`.

## Another shape

| pi-ai | omb_ai_anthropic |
|---|---|
| `providerSessionState` | service `Memory`, keyed by `StreamOptions.provider_session`, address and model |
| callbacks in the options | service `omb_ai.StreamHost` |
| the image resizer | service `ImageFit`; it keeps results by the image's content, 64 of them |
| the TLS options for Microsoft Foundry | `Client.tls`; `omb_http` adds `NODE_EXTRA_CA_CERTS` to every request |
| `wrapFetchForRequestCompression` | `omb_ai_transport.send_compressed`, just before the request leaves |
| `wrapFetchForCopilotFallback` | `omb_ai_transport.send_to_copilot` |
| `streamBedrockAnthropicCompaction`, `AnthropicStreamTransport` | `stream_messages_over` with service `MessagesTransport`, which gets the body, sends it and decodes the answer |
| a delta without its text | adds nothing; upstream appends the word `undefined` |

## Missing

- `options.client`: a client that the caller made. Nothing in omp but its tests passes one.
- `anthropic-web-search.ts` and usage reports, which are other packages.

## Tests

Most of upstream's tests look at the request that a call sends, or at what an answer becomes. `oracle/record-preload.ts` wraps upstream's provider and writes down every call that its tests make: model, context, options, each request with its answer, and the events and message. `calls_tests.blood` makes the same calls and compares all of it.

| Fixture | What | Made by |
|---|---|---|
| `calls.txt` | 281 calls of upstream's `anthropic-*.test.ts` and `github-copilot-*.test.ts` | `record-preload.ts`, `calls.ts` |
| `generated.txt` | 121 random calls, many with damaged answers or refusals | `generate.ts`, `calls.ts` |
| `over.txt` | 20 calls of `bedrock-server-compaction.test.ts`, by way of `MessagesTransport` | the same |
| `functions.txt` | 51 calls of single functions in those tests | `functions.ts` |
| `simple.txt` | 588 sets of general options | `simple.ts` |

The head of each script has its command. `OMB_ANTHROPIC_CALLS=<file>` replays another recording.

Written by hand, because a recording can't show it: `stream_tests` (refused tokens, time limits, cancelling, every way to cut the bytes of a reply, empty replies, Foundry's certificate, what a session remembers), `images_tests` (`anthropic-many-image-resize.test.ts`), `user_profiles_tests` (`anthropic-user-profiles.test.ts`), `signature_tests` (`anthropic-signature.test.ts`), and `copilot_tests` (`github-copilot-headers.test.ts` and the frames of `github-copilot-ai-credits.test.ts`).

Not ported, besides the tests of what is left out or missing above:

| Test | Reason |
|---|---|
| calls with `options.client` that fail or have a session | there is no such option |
| `anthropic-connection-reuse.test.ts` | it opens sockets; `packages/http` tests the pool |
| `github-copilot-headers.test.ts` | in `omb_ai_transport` |
| the tool roles of the OpenAI wire form in the same file | they come with the OpenAI family |
| `github-copilot-login`, `-usage`, `-billing-mode`, `-openai-base-url` and the Responses and Chat Completions cases | other packages |
