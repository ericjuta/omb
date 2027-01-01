# Parity with upstream

Upstream at 19.9.1: `packages/ai/src/stream.ts` and `providers/register-builtins.ts`.

## Differences by design

| Upstream | Here |
|---|---|
| provider modules are loaded when first used | all are part of the program |
| `registerCustomApi`, and `setProviderHooks` with `stream`, at run time | the service `ExtensionApis`: `has(api)`, `serves(provider)`. An extension that serves `bedrock-mantle` signs by itself; upstream hands it a `fetch` that does |
| `getEnvApiKey(provider)` | the service `ProviderKeys` |
| `configureProviderMaxInFlightRequests`, `configureProviderSlotBroker` | the service `SlotBroker` |
| the reason of the caller's abort is thrown | the error of omb's signal, which has a fixed text |
| throws before there is a stream, such as for a missing key | the stream ends with that error |
| a provider that does not react to its abort signal is left behind | the error is passed on at once, but `stream_simple` returns when the provider's task has ended |
| models are tested for thinking when the caller names a `models.db` | when `LearnedThinking.keeps()` says that findings are kept |
| `stream` takes a provider's own options; no part of omp but its tests uses it | only the general options |
| the newest Codex release is looked up when its version is first read | beside the first request to Codex, and given up when that ends first |
| the result of a request that the caller stopped is empty | it keeps what was written: omb's agent loop reads the same message, where upstream's has the text from earlier events |

## Served so far

| API | Package |
|---|---|
| `anthropic-messages` | `ai_anthropic` |
| `bedrock-converse-stream`, `kiro-api` | `ai_aws` |
| `google-generative-ai`, `google-vertex`, `google-interactions`, `ollama-chat`, `antigravity-acp` | `ai_google` |
| `openai-completions`, `openai-responses`, `openrouter`, `azure-openai-responses`, `openai-codex-responses` | `ai_openai` |
| `cursor-agent`, `devin-agent`, `gitlab-duo-agent`, the provider `gitlab-duo`, the transport `pi-native` | `ai_agents` |
| those of extensions, and `mock` | whoever provides `ExtensionApis` |

These providers change a request before the API sees it (`own_way.blood`), or serve their models on two APIs (`two_apis.blood`):

| Provider | What is its own |
|---|---|
| `cloudflare-ai-gateway` | an API for each maker, the account in the address, the gateway's own header for the key |
| `snowflake` | the account's host; a login's token goes to no other |
| `muse-code` | the key is a part of the login |
| `bedrock-mantle` | a Bedrock key, or each request signed |
| `google-vertex`, models of other makers | a token of the Google account; Claude's version in the body, the model in the address |
| Kimi Code, `synthetic` | OpenAI's or Anthropic's API, with only the options that upstream passes on |

Any other API fails with an error that names it, as does `apple-foundation-models`, which needs macOS.

## Silence

A reply that falls silent ends with upstream's errors: `Provider stream timed out while waiting for the first event` and `Provider stream stalled while waiting for the next event`, both marked as transient and as a timeout, so that the agent may send the request again. The limits are 15 minutes, 5 for `google-interactions`, or what the request, the model or `PI_STREAM_IDLE_TIMEOUT_MS`, `PI_OPENAI_STREAM_IDLE_TIMEOUT_MS` and `PI_STREAM_FIRST_EVENT_TIMEOUT_MS` say. Anthropic and Kiro have limits and errors of their own, as upstream. APIs of extensions, GitLab's agent and the gateway are not watched, as upstream. Cursor's server may wait for a tool that runs here; that is no silence. A reply that is whole but whose connection stays open fails too, as upstream.

## Tests of a model's thinking

A model that the catalogue does not know well is tested before its first request with an effort, or its first one that turns thinking off (`thinking_probe.blood`): small questions, all at once, show which form and which efforts the server takes. The findings are in the table `thinking_capability` of `models.db`, which omp uses too. Turns that need the same test share it. The host hears nothing of these requests, but `before_dispatch` may stop them.

## Missing

- `managesServerContext`, with which a provider says that it trims its context itself. None of upstream's does.
- The broker that counts the requests of other omp processes: `SlotBroker` is only the interface, and `SlotBroker.None` counts nothing.

## Tests

`slots_tests` has the behaviour of `provider-inflight.test.ts`. Its tests of a connection that stays open after the last event ("holds … until") are covered by the drain tests of the provider packages; here the test is that the place is given back once the provider's task has ended. Its test of a broker that ignores the scope has nothing to test here.

`own_way_tests` sends 326 requests to the providers with a way of their own, to Kiro, to Gemini on Vertex and to Bedrock, and compares address, headers and body with upstream's, or the error when nothing is sent. `oracle/own_way.ts` recorded them. The order of the headers is not compared, nor are the signature itself and its date (`omb_ai_aws` compares signatures). Kiro's models are only known after a login, so a model of Bedrock goes by its name there. It has the cases of `bedrock-mantle-auth`, `cloudflare-ai-gateway`, `snowflake-provider`, `muse-code-provider`, `kimi-code-thinking` and `simple-stop-and-frequency-penalty` that are about requests, mostly with other values. Not covered: a forced tool that the request does not have, and that after a refused signature the next request looks the login up again.

`thinking_probe_tests` plays 67 cases of `oracle/thinking.ts` against a server of rules (which bodies get which answer) and compares the tests of the model, the requests after them, the end and what is stored, over up to four turns with time in between. They have the cases of `thinking-probe.test.ts` and random ones; 1252 of them were compared once. A shared test whose first caller gives up is tested apart. Not covered: the time limit of 45 seconds, and the line `raw-http-request=` that a refused request adds to its error, for the tests keep no copies of requests.

Upstream has no other test file for this part alone. All tests share the layers of `scene_tests`, because Blood compiles every provider again for another set of layers. `reply_tests` checks healed reasoning, defused markup, glyph marks and the guard against repetition over whole requests; `omb_ai` compares each of them with upstream. The tests here check the key, another key after a refusal, the address, the effort, the failures before a request, and servers that hang before the first event, in the middle and after the last content. The expected errors of the latter come from upstream, run with the same bodies.

`wire_tests` sends 33 requests through `omb_http` and a socket and compares the request line and all headers with upstream's, in its order and with the length of the body. `fixtures/wire.txt` has upstream's, which `oracle/wire.ts` recorded: OpenAI and hosts that speak its APIs, Azure, Codex over HTTP, Gemini, Interactions, Ollama, Bedrock with a bearer token and signed, Mantle signed, Kiro, Gemini and Claude on Vertex, GitHub Copilot, Z.ai, Devin's login, GitLab's agent and omp's gateway. The addresses are `http`, through a proxy on loopback, so TLS is not compared, nor are WebSockets, Cursor (HTTP/2). Gemini on Vertex has only an address with `https`, so just the `CONNECT` to the proxy is compared. The date and the signature are written as names, but the hash of the signed body is compared. A login of Codex and random ids are written as names. Anthropic's own address is left out, because omb sends fewer headers there on purpose.
