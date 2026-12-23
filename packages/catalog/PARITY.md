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
| `compat/providers.ts`, `compat/auth.ts` | `providers`, `auth` | not compared yet |
| `hosts.ts`, `utils.ts`, `model-tokenizer.ts`, `compat/endpoint-detection.ts` | `hosts`, `url`, `utils`, `text`, `model_tokenizer`, `detection` | only as far as building a model uses them |
| `wire/*`, `provider-models/cache-provider-id.ts` | `endpoints`, `credentials`, `codex`, `github_copilot`, `kiro`, `image_fetchers`, `fetch`, `cache_provider_id` | not compared yet |

## Missing

Nothing stands in for these; a call to them does not compile.

- Discovery of a provider's models (`provider-models/*` except the cache names, `discovery/*` except the protocols).
- Model managers and `PROVIDER_DESCRIPTORS` (`model-manager.ts`, `provider-models/descriptors.ts`). `provider_entry` gives a provider's default model and key variables.
- The SQLite cache (`model-cache.ts`), and with it the cached half of `compat/endpoint-detection.ts` and `thinking-capability.ts`.
- `decodeDevinUnaryMessage` in `wire/devin-proto.ts`.
- `resolveBundledModelSpec` in `models.ts`.
- Upstream's 157 test files. The fixtures above stand for the modules they name; the tests themselves are still to be ported.

## Differences

- `Api` and `Provider` are `str` and `ThinkingBudgets` is `EffortNumbers`: Blood has no type aliases. Upstream's compat interfaces, one per API, are one flat `Compat`; a field that an API does not have is `None`.
- A policy function that reads one field is that field: `requiresNativeTools(model)` is `model.catalog_policy()?.requires_native_tools`.
- A rule conflict, which upstream throws as `AmbiguousOverlapError` from anywhere, is `PolicyError` in the signature of what consults the rules.
- Rules added at run time, variant aliases and the `fetch` that upstream passes around are the services `RuntimeRules`, `VariantAliases` and `Fetch`. `Fetch` has no real implementation yet.
- `Model.resolveHeaders`, a closure, is `headers_source`, a name that the host turns into headers.
- Enum fields of protocol messages are `i32` with a constant per value, so an unknown value survives. Messages nest at most 100 deep and `google.protobuf.Value` 200; upstream overflows its stack much later. A NaN is written, where upstream throws.
- Upstream memoizes accessors on model objects. Here a policy is worked out when asked for; keep it if it is needed twice.
- `encodeModelCatalog` and the slices of `models.ts` serve upstream's generator and its identity checks. `bundled_provider_model_hash` replaces them.
