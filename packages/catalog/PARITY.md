# Parity with upstream `packages/catalog`

Upstream is oh-my-pi 19.8.11 (`6259f67`). Fixtures were recorded from its own modules under Bun 1.5.0 by the scripts in `oracle/`; each says how to run it, and `ids.ts`, `policy.ts`, `rows.ts` and `protocols.ts` take a count, a seed and a file for a different or longer run.

## What is here

| Upstream | Here | Compared with upstream by |
|---|---|---|
| `types.ts`, `effort.ts` | `types`, `effort`, `record`, `source` | every row below |
| `models.json`, `models.ts`, `model-catalog-format.ts` | `models.json` (same bytes), `models`, `models_data` | all 6,777 bundled rows, decoded and built |
| `build.ts`, `compat/resolve.ts`, `compat/openai.ts`, `compat/apply.ts`, `compat/cascade.ts`, `compat/rules.json` | `build`, `resolve`, `model_policy`, `cascade`, `compat_fields`, `axes`, `axes_table`, `rules.json` (same bytes), `rules_data` | all bundled rows, and made-up specs in `fixtures/policy.txt` |
| `identity/*`, `compat/taxonomy.ts`, `compat/revision.ts`, `fireworks-model-id.ts`, `cline-pass-model-id.ts` | `taxonomy`, `revision`, `model_id`, `reference`, `metrics` | `fixtures/ids.txt` |
| `pricing.ts`, cost functions of `models.ts` | `pricing`, `usage_cost` | `fixtures/ids.txt` |
| `model-thinking.ts`, `compat/collapse.ts`, `compat/behavior.ts`, `compat/image-tokenization.ts` and the small policy readers in `compat/` | `model_thinking`, `collapse`, `behavior`, `image_tokens`, `model_policy`, `catalog_policy` | `fixtures/rows.txt` |
| `discovery/protobuf.ts`, `cursor-proto.ts`, `devin-proto.ts` | `protobuf/`, `cursor_proto/`, `devin_proto/` | `fixtures/protocols.txt`: every message type, with damaged input |
| `compat/providers.ts`, `compat/auth.ts`, `wire/*`, `provider-models/cache-provider-id.ts` | `providers`, `auth`, `endpoints`, `credentials`, `codex`, `github_copilot`, `kiro`, `image_fetchers`, `cache_provider_id` | `fixtures/wire.txt` |
| `provider-models/descriptors.ts` and the options of every provider | `managers`, `provider_entry` | `fixtures/managers.txt` |
| `discovery/*`, the other files of `provider-models/` | `discover_*`, `hosts_*`, `listing`, `references` | `fixtures/replay.txt`: 464 discoveries that upstream's tests make, with the requests and the answers |
| `model-manager.ts`, `model-cache.ts`, `thinking-capability.ts` | `model_manager`, `model_cache`, `thinking_capability` | 160 resolutions in `fixtures/calls.txt`; the cache also by files that each side wrote for the other |
| `hosts.ts`, `utils.ts`, `model-tokenizer.ts`, `compat/endpoint-detection.ts`, and all of the above again | `hosts`, `url`, `utils`, `text`, `model_tokenizer`, `detection` | `fixtures/calls.txt`: 2,068 calls of some 100 functions, as upstream's tests make them |

`Fetch.Live` and `ModelsDev.Live` have been tested with stand-ins for the network only. No provider was asked.

## Client identity

Upstream asks some services in the name of their own client, because the service serves only that one or lists more models for it. omb asks every service in its own name, and sends nothing for the sake of what it unlocks. "Equal to upstream" does not hold for these values: `oracle/identity.ts` replaces them by name and value in every recording, so the fixtures hold what omb should send. omb's name and version are `omb/19.8.11` as a `User-Agent`, `omb` and `19.8.11` where a protocol has a field for each.

| Service | Upstream sends | omb sends |
|---|---|---|
| all with a plain `User-Agent` | `omp/19.8.11` | `omb/19.8.11` |
| GitHub Copilot, also in 67 bundled rows | `User-Agent` and `Editor-Version: copilot/1.0.82`, `Copilot-Integration-Id: copilot-developer-cli`, `Copilot-Harness-Id: copilot-sdk` | `User-Agent` and `Editor-Version: omb/19.8.11`; the other two left out |
| ClinePass | `User-Agent: Cline/3.0.58`, `HTTP-Referer`, `X-Title`, `X-IS-MULTIROOT`, `X-CLIENT-TYPE: cline-sdk`, `X-CLIENT-VERSION`, `X-PLATFORM`, `X-PLATFORM-VERSION`, `X-CORE-VERSION` | `User-Agent: omb/19.8.11`, and `X-Task-ID` as upstream |
| Kimi Code, also in 2 bundled rows | `User-Agent: KimiCLI/1.0`, `X-Msh-Platform: kimi_cli` | `User-Agent: omb/19.8.11` |
| Kiro | `user-agent` and `x-amz-user-agent` of the AWS SDK for Rust in Kiro's command line client; `user-agent: Kiro-CLI` at sign-in; `"origin": "KIRO_CLI"` | `user-agent: omb/19.8.11`; `"origin": "omb"` |
| Cursor | `x-cursor-client-type: cli`, `x-cursor-client-version` of Cursor's agent | `omb`, `19.8.11` |
| Devin, chat | ide `devin-cli` 3000.12.57 of type `chisel`, extension `chisel` | ide and extension `omb` 19.8.11, no type |
| Devin, list of models | ide and extension `chisel` 0.0.0-dev | ide and extension `omb` 19.8.11 |
| Anthropic, OAuth | beta `claude-code-20250219` beside the betas for features | only the betas for features |
| Codex | `originator: omp`; `version` and `client_version` of the newest Codex release, which it looks up | `originator: omb`; `CODEX_INTERFACE_VERSION`, 0.172.0, the version of the interface that this package was written against. Nothing looks up a newer one |

`models.json` and `rules.json` stay as they are. `in_own_name` in `client_identity.blood` changes the headers when a bundled row is decoded, which every use of a row goes through; a test goes through all rows. A header that the user sets stays as the user wrote it.

Nobody has tried yet which services turn omb away or list fewer models. When an answer says that the client is the reason, `client_refusal` makes one sentence of it, with the other way to the same models. Its words are guesses: check them against a real answer.

`rules.json` also has sign-in values that go through this package unchanged, for the port of the credentials to settle: Codex's `originator "omp"`, and Anthropic's `User-Agent: axios/<version that Claude Code uses>`. Upstream signs in with an OAuth client that another product registered at these services. Nothing is decided about them:

- in `rules.json`: Anthropic (both logins; Claude Code), OpenAI Codex (Codex), Kimi Code (both regions; Kimi's command line client), GitLab Duo Agent (GitLab's VS Code extension), and probably Muse Code, xAI and Z.ai, whose rules do not say whose client it is;
- in code of upstream's `packages/ai`: GitHub Copilot (OpenCode's client at github.com, Copilot's command line client at GitHub Enterprise), Cursor (Cursor), Antigravity (Google's `agy`), Kiro (`Kiro-CLI` for Google and GitHub accounts; a registration under the name "Kiro CLI" for AWS), and Snowflake (its general client for local applications);
- Devin has no client id, but uses the address of its command line client's sign-in;
- oh-my-pi's own clients, which are not omb's either: Google AI Ultra, stencil.so and GitLab Duo.

Kimi's sign-in also sends `X-Msh-*` headers with the name of the machine.

## Upstream's tests

165 files, 2,032 test runs. Nearly all state what a function returns or what a discovery asks, and those calls were recorded while the tests ran, instead of writing each test again: 464 discoveries and 2,068 other calls, 160 of them resolutions, are compared. `replay.ts` and `calls.ts` print what they leave out: calls that repeat another, that need another bundle or rules, or with more than 60 kB of input; `calls.ts` keeps twelve calls of a function for each file.

| Upstream | Here |
|---|---|
| all files that are not below, among them all `*-provider`, `*-discovery`, `*-compat`, `*-pricing` | `replay.txt`, `calls.txt` |
| `compat-parity`, `generated-policies` (its rows), `descriptors`, `provider-cache-id` | also `models.txt`, `managers.txt`, `wire.txt` over all rows and providers |
| `model-cache-rewrites`, `thinking-capability` | also 14 and 6 tests by hand, with real files |
| `hosts`, `image-fetchers`, `provider-display-name` | `hosts_tests` |
| `protobuf` | `protocols.txt` |
| `proto-parser`; what `generated-policies` and `canonical-limit-fallback` say of the generator | dropped: they test the scripts that make `models.json`, whose output is copied |
| `codex-client-version-xdg` | dropped: omb does not look up the version |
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
- `encodeModelCatalog` and the slices of `models.ts` serve upstream's generator and its identity checks. `bundled_provider_model_hash` replaces them.
- Discovery: requests that upstream sends at the same time go one after another, and OpenRouter's side lists are not asked for once the first fails. A time limit covers one answer. What upstream logs as a warning is the reason in `DiscoveryError`. What Ollama says of a model is asked again each time. GitLab's agent models are listed once, not twice.
- Cache: every read opens the file, and every write is a transaction of its own. Upstream keeps a connection, remembers reads, writes in batches, and tells a refresh that a newer one replaced. The composed catalogue of the cache is text, not a tape. Either program reads what the other wrote.
