# Parity with upstream `packages/catalog`

Upstream is oh-my-pi 19.9.1 (`a1f4b25`). The client identity is still that of 19.8.11, see below: record from a copy of upstream whose `package.json` files say 19.8.11. Fixtures were recorded from its own modules under Bun 1.5.0 by the scripts in `oracle/`; each says how to run it, and `ids.ts`, `policy.ts`, `rows.ts` and `protocols.ts` take a count, a seed and a file for a different or longer run.

## What is here

| Upstream | Here | Compared with upstream by |
|---|---|---|
| `types.ts`, `effort.ts` | `types`, `effort`, `record`, `source` | every row below |
| `models.json`, `models.ts`, `model-catalog-format.ts` | `models.json` (same bytes), `models`, `models_data` | all 6,841 bundled rows, decoded and built |
| `build.ts`, `compat/resolve.ts`, `compat/openai.ts`, `compat/apply.ts`, `compat/cascade.ts`, `compat/rules.json` | `build`, `resolve`, `model_policy`, `cascade`, `compat_fields`, `axes`, `axes_table`, `rules.json` (same bytes), `rules_data` | all bundled rows, and made-up specs in `fixtures/policy.txt` |
| `identity/*`, `compat/taxonomy.ts`, `compat/revision.ts`, `fireworks-model-id.ts`, `cline-pass-model-id.ts` | `taxonomy`, `revision`, `model_id`, `reference`, `metrics` | `fixtures/ids.txt` |
| `pricing.ts`, cost functions of `models.ts` | `pricing`, `usage_cost` | `fixtures/ids.txt` |
| `model-thinking.ts`, `compat/collapse.ts`, `compat/behavior.ts`, `compat/image-tokenization.ts` and the small policy readers in `compat/` | `model_thinking`, `collapse`, `behavior`, `image_tokens`, `model_policy`, `catalog_policy` | `fixtures/rows.txt` |
| `discovery/protobuf.ts`, `cursor-proto.ts`, `devin-proto.ts` | `protobuf/`, `cursor_proto/`, `devin_proto/` | `fixtures/protocols.txt`: every message type, with damaged input |
| `compat/providers.ts`, `compat/auth.ts`, `wire/*`, `provider-models/cache-provider-id.ts` | `providers`, `auth`, `endpoints`, `credentials`, `codex`, `github_copilot`, `kiro`, `image_fetchers`, `cache_provider_id` | `fixtures/wire.txt` |
| `provider-models/descriptors.ts` and the options of every provider | `managers`, `provider_entry` | `fixtures/managers.txt` |
| `discovery/*`, the other files of `provider-models/` | `discover_*`, `hosts_*`, `listing`, `references` | `fixtures/replay.txt`: 475 discoveries that upstream's tests make, with the requests and the answers |
| `model-manager.ts`, `model-cache.ts`, `thinking-capability.ts` | `model_manager`, `model_cache`, `thinking_capability` | 172 resolutions in `fixtures/calls.txt`; the cache also by files that each side wrote for the other |
| `hosts.ts`, `utils.ts`, `model-tokenizer.ts`, `compat/endpoint-detection.ts`, and all of the above again | `hosts`, `url`, `utils`, `text`, `model_tokenizer`, `detection` | `fixtures/calls.txt`: 2,139 calls of some 100 functions, as upstream's tests make them |

`Fetch.Live` and `ModelsDev.Live` have been tested with stand-ins for the network only. No provider was asked.

On purpose: a dated release in the list of a Fireworks Nexus plan that the catalogue lacks, such as `deepseek-v4.1-flash-1017`, can do what the undated model can, as upstream. Its price is the one of the list; without one it is unknown, and the answer's charge counts. Upstream takes the price of the undated model.

## Client identity

Every service gets exactly what oh-my-pi 19.8.11 sends it: the same names, versions, headers, OAuth clients and sign-in values. For some services that is the identity of their own client. omb presents itself as oh-my-pi does; that is a decision of the project's owner. The recorded requests are compared as they are. Only the login with a Claude subscription is left out, see below.

| Service | Upstream and omb send |
|---|---|
| GitHub Copilot, also in 67 bundled rows | `User-Agent` and `Editor-Version: copilot/1.0.82`, `Copilot-Integration-Id: copilot-developer-cli`, `Copilot-Harness-Id: copilot-sdk` |
| ClinePass | `User-Agent: Cline/3.0.58`, `HTTP-Referer`, `X-Title`, `X-IS-MULTIROOT`, `X-CLIENT-TYPE: cline-sdk`, `X-CLIENT-VERSION`, `X-PLATFORM`, `X-PLATFORM-VERSION`, `X-CORE-VERSION` |
| Kimi Code, also in 2 bundled rows | `User-Agent: KimiCLI/1.0`, `X-Msh-Platform: kimi_cli` |
| Kiro | `user-agent` and `x-amz-user-agent` of the AWS SDK for Rust in Kiro's command line client 3.2.0; `user-agent: Kiro-CLI` at sign-in; `"origin": "KIRO_CLI"` |
| Cursor | `x-cursor-client-type: cli`, `x-cursor-client-version: cli-2026.09.02-c22c1a3` |
| Devin, chat | ide `devin-cli` 3000.12.57 of type `chisel`, extension `chisel` |
| Devin, list of models | ide and extension `chisel` 0.0.0-dev |
| models.dev, OpenCode (Zen and Go) | `User-Agent: omp/19.8.11` |
| Codex | `originator: omp`; `version` and `client_version` of the newest Codex release, at least 0.172.0 |

The newest Codex release is looked up as upstream does: `resolve_codex_client_version` reads the record of the last look-up, `refresh_codex_client_version` renews it from npm when it is older than six hours. Upstream does both on the first use. Here the host does, once at its start, and gives the version to `CodexClient.Fixed`.

Copilot's second identity, `COPILOT_CHAT_INTEGRATION_ID`, is here; the chat request that uses it, and its retry as the command line client, are in upstream's `packages/ai`.

The OAuth clients with which upstream signs in, and omb too:

- in `rules.json`: OpenAI Codex (Codex, with `originator "omp"`), Kimi Code (both regions; Kimi's command line client), GitLab Duo Agent (GitLab's VS Code extension), Muse Code, xAI and Z.ai, whose rules do not say whose client it is, and stencil.so and GitLab Duo;
- in code of upstream's `packages/ai`: GitHub Copilot (OpenCode's client at github.com, Copilot's command line client at GitHub Enterprise), Cursor (Cursor), Antigravity (Google's `agy`), Google AI Ultra (oh-my-pi), Kiro (`Kiro-CLI` for Google and GitHub accounts; a registration under the name "Kiro CLI" for AWS), and Snowflake (its general client for local applications);
- Devin has no client id, but uses the address of its command line client's sign-in.

Kimi's sign-in also sends `X-Msh-*` headers with the name of the machine.

### The login with a Claude subscription

Ported like every other login. Anthropic's model listing carries Claude Code's beta list (`claude-code-20250219,oauth-2025-04-20,…`) for any key, and a subscription token goes as `Authorization: Bearer`. The refresh rules of `anthropic` in `rules.json` name `axios/<version>` as their `User-Agent`; `auth_login` and `auth_refresh` hand them out as they are, and the credential engine fills `claude_code_axios_version` with `omb_ai.CLAUDE_CODE_AXIOS_VERSION`.

## Upstream's tests

168 files, 2,098 test runs. Nearly all state what a function returns or what a discovery asks, and those calls were recorded while the tests ran, instead of writing each test again: 475 discoveries and 2,139 other calls, 172 of them resolutions, are compared. `replay.ts` and `calls.ts` print what they leave out: calls that repeat another, that need another bundle or rules, or with more than 60 kB of input; `calls.ts` keeps twelve calls of a function for each file. The tests run with the clock set to the day of `FIXED_NOW`, since prices change on known dates.

| Upstream | Here |
|---|---|
| all files that are not below, among them all `*-provider`, `*-discovery`, `*-compat`, `*-pricing` | `replay.txt`, `calls.txt` |
| `compat-parity`, `generated-policies` (its rows), `descriptors`, `provider-cache-id` | also `models.txt`, `managers.txt`, `wire.txt` over all rows and providers |
| `model-cache-rewrites`, `thinking-capability` | also 14 and 6 tests by hand, with real files |
| `hosts`, `image-fetchers`, `provider-display-name`, `codex-client-version-xdg` | `hosts_tests` |
| `protobuf` | `protocols.txt` |
| `proto-parser`; what `generated-policies` and `canonical-limit-fallback` say of the generator | dropped: they test the scripts that make `models.json`, whose output is copied |
| `compat-cascade`, part of `compat-capability-axes` and `endpoint-detection` | dropped: they compile rule files of their own. Here the compiled rules are compared |
| `model-refresh-yield` | dropped: it tests that a refresh yields to JavaScript's event loop, and the batched writer that serves this |
| `ollama-cloud-output-caps`, its chat requests | for the port of `packages/ai` |
| tests that mock the bundle: one of `anthropic-discovery`, three of `github-copilot-discovery`, one of `yolo-auto-provider`; `model-manager-unbuildable-rows` with rules of its own | dropped: the bundle is a constant here |
| private certificates of a host | in `packages/http` |
| that two reads give the same object, getters, prototypes | dropped: they have no meaning for values |

## Differences

- `Api` and `Provider` are `str` and `ThinkingBudgets` is `EffortNumbers`: Blood has no type aliases. Upstream's compat interfaces, one per API, are one flat `Compat`; a field that an API does not have is `None`.
- A policy function that reads one field is that field: `requiresNativeTools(model)` is `model.catalog_policy()?.requires_native_tools`.
- A rule conflict, which upstream throws as `AmbiguousOverlapError` from anywhere, is `PolicyError` in the signature of what consults the rules.
- Rules added at run time, variant aliases, the bundle of models.dev, the cache and the `fetch` that upstream passes around are the services `RuntimeRules`, `VariantAliases`, `ModelsDev`, `ModelCache` and `Fetch`.
- `Model.resolveHeaders`, a closure, is `headers_source`, a name that the host turns into headers; `restoreCachedHeaders` is `cached_headers_source`.
- Fields that upstream derives when it builds a model (`identity`, `requiresGlyphTokenization` and others) are on `Model` only, never on a `ModelSpec`. Rows of Stencil that move to another host keep their resolved `compat`.
- Enum fields of protocol messages are `i32` with a constant per value, so an unknown value survives. Messages nest at most 100 deep and `google.protobuf.Value` 200; upstream overflows its stack much later. A NaN is written, where upstream throws. A price that is NaN is 0.
- Upstream memoizes accessors on model objects. Here a policy is worked out when asked for; keep it if it is needed twice.
- Stencil's media lists are asked for after its chat models, and not at all when that list is empty or failed. Upstream asks for all at once.
- `encodeModelCatalog` and the slices of `models.ts` serve upstream's generator and its identity checks. `bundled_provider_model_hash` replaces them.
- Discovery: requests that upstream sends at the same time go one after another, and OpenRouter's side lists are not asked for once the first fails. A time limit covers one answer. What upstream logs as a warning is the reason in `DiscoveryError`. What Ollama says of a model is asked again each time. GitLab's agent models are listed once, not twice.
- `ModelsDev.Live(false)`, for `models.offline`, reads only the copy of the last time. Upstream asks models.dev all the same.
- Cache: every read opens the file, and every write is a transaction of its own. Upstream keeps a connection, remembers reads, writes in batches, and tells a refresh that a newer one replaced. The composed catalogue of the cache is text, not a tape. Either program reads what the other wrote.
