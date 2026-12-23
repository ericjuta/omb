# omb_ca_models parity

Ports the models slice of upstream `packages/coding-agent` at 19.8.11.

## Modules

| Upstream | Here | |
|---|---|---|
| `config/model-selector.ts` | `model_selector` | done |
| `config/model-resolver.ts` | `model_pool`, `model_match`, `role_models`, `model_scope`, `cli_model`, `session_models` | done, except `tryResolveStartupModelRole` |
| `config/model-roles.ts` | `model_roles`, `role_models` | done |
| `session/role-models.ts` | `role_models` | done |
| `config/models-config-schema.ts`, `models-config-schema-bundle.ts`, `models-config.ts` | `models_config_schema`, `models_config` | done |
| `config/custom-models.ts`, `config/model-patch.ts` | `custom_models`, `model_patch`, `config_header_sets` | done |
| `config/model-registry.ts` | `model_sources`, `model_compose`, `model_registry` | the static catalogue; see below |
| `config/api-key-resolver.ts`, `session/auth-storage.ts` | `api_key_resolver`, `model_auth` | without stored logins |
| `session/retry-fallback-chains.ts` | `retry_fallback_chains` | written, its tests are missing |

## Missing

- Online discovery, the cache `models.db`, and all that belongs to them: the states of discovery, background refresh, account coverage, probes for an endpoint's type, catalogue metrics, and what an earlier request taught about a model's thinking. `refresh_models` fails with an error that says so. A provider with `discovery:` has the models that `models.yml` declares, and no others.
- Providers that extensions register, with their discovery, model changes and web searches.
- Stored logins: keys come from `--api-key`, `models.yml` and the environment only. They wait for the store of `omb_ai_auth`.
- `config/model-discovery.ts`, `model-provider-discovery.ts`, `partial-discovery-landings.ts`, `endpoint-type-probe.ts`, `model-presets.ts`, `provider-icons.ts`, `autolearn/managed-skills.ts`, `modes/view-model/overlays/model-browser.ts`, `session/auth-broker-config.ts`, `credential-disabled-notice.ts`, `credential-pin.ts`, `model-instructions.ts`, `model-mentions.ts`, `reset-expiry.ts`, `reset-fence.ts`, `retry-fallback-reason.ts`, `utils/sliced-work.ts`.

## Left out on purpose

- Mirrors of a registry on another thread. Tasks here share one registry.
- `tryResolveStartupModelRole`, `withStartupModelRoleCatalog` and the path of `resolveCliModel` for a role's exact name: they save work at the start and give the same answer.
- The provider `apple`, which is for macOS.

## Differs

- Keys of a `compat` block that this release does not know are reported, as upstream does, but not kept. Upstream sends unknown members of `openRouterRouting` and `vercelGatewayRouting` along with a request.
- Notes about a scope (`No models match pattern ..`) and warnings of a selector are returned and not logged.
- The address of a LiteLLM provider, and of one with `injectV1: false`, is put in order as text. Upstream parses it, which also changes the case of the host.
- `modelOverrides kind ignored` is logged each time the catalogue is made, not once.
- `Model.resolveHeaders` is a name in `headers_source`; `ModelRegistry.model_headers` resolves it.

## Tests

`oracle/` records upstream's answers, and the tests compare all of them.

| Fixture | Holds |
|---|---|
| `resolve.jsonl` | selectors under four settings over all bundled models: fixed ones, among them those of upstream's tests, and random ones. For each: `parseModelPattern`, `resolveModelRoleValue`, `resolveConfiguredModelPatterns`, `expandRoleAlias`, `resolveExplicitModelRole`, `resolveCliModel`, `modelSelectorProviderHint`, `splitCliModelSpeed`, `resolveExactModelIdentity`, `resolveModelFromString`, `resolveModelOverride` with `exactOnly`, `resolveProviderModelReference`; also `resolveModelScope`, `resolveAllowedModels`, `pickDefaultAvailableModel`, `resolveRoleChain` |
| `registry.jsonl` | 65 `models.yml` files with settings. For each: every field of the models concerned, their headers as a request gets them, both windows, the error and the warnings |
| `default.jsonl` | sixteen sets of keys, on a machine at Amazon and on another: which providers are available, which have a key of their own, and the model that `pickDefaultAvailableModel` starts with |

Upstream's own tests are not ported one by one yet. The replays cover the behaviour of these files in part: `model-resolver.test.ts`, `model-registry.test.ts` (static catalogue only), `config/models-config-validation.test.ts`, `provider-default-selection.test.ts`. No test here covers yet: `resolveAgentModelSelection` and its relatives, `resolveModelOverrideWithAuthFallback`, `resolveSessionModelSelector`, `getRoleInfo`, the fallback chains, and all tests of the missing modules.
