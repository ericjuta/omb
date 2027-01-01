# omb_ca_models parity

Ports the models slice of upstream `packages/coding-agent` at 19.9.1.

## Modules

| Upstream | Here | |
|---|---|---|
| `config/model-selector.ts` | `model_selector` | done |
| `config/model-resolver.ts` | `model_pool`, `model_match`, `role_models`, `model_scope`, `cli_model`, `session_models` | done, except `tryResolveStartupModelRole` |
| `config/model-roles.ts` | `model_roles`, `role_models` | done |
| `session/role-models.ts` | `role_models` | done |
| `config/models-config-schema.ts`, `models-config-schema-bundle.ts`, `models-config.ts` | `models_config_schema`, `models_config` | done |
| `config/custom-models.ts`, `config/model-patch.ts` | `custom_models`, `model_patch`, `config_header_sets` | done |
| `config/model-registry.ts` | `model_sources`, `model_compose`, `model_registry`, `registry_refresh`, `provider_refresh` | done, except what "Missing" lists |
| `config/model-discovery.ts`, `model-provider-discovery.ts`, `partial-discovery-landings.ts` | `model_discovery`, `provider_refresh` | done |
| `config/endpoint-type-probe.ts` | `endpoint_type_probe` | done |
| `config/api-key-resolver.ts`, `session/auth-storage.ts` | `api_key_resolver`, `model_auth`, `stored_auth` | done |
| `config/model-presets.ts` | `model_presets` | done |
| `config/provider-icons.ts` | `provider_icons` | the files; what is on the screen is the views' |
| `modes/view-model/overlays/model-browser.ts` | `model_list` | done, except the columns and marks of the wire format and the compaction point |
| `session/auth-broker-config.ts` | `auth_settings` | which store, account policies, paused providers and usage interval, and following them while omb runs; not the broker |
| `session/retry-fallback-chains.ts` | `retry_fallback_chains` | done |
| `session/retry-fallback-reason.ts` | `retry_fallback_reason` | done |
| `session/model-instructions.ts`, `model-mentions.ts` | `model_instructions`, `model_mentions` | done, except the models of a session's agents, which `ca_task` knows |
| `session/credential-pin.ts`, `credential-disabled-notice.ts` | `credential_pin` | done; the caller asks the store and the session file |
| `session/reset-fence.ts` | `reset_fence` | done |
| `autolearn/managed-skills.ts` | `managed_skills` | done |
| `saveLearnedLesson` in `memories/index.ts`, `memory-backend/redact.ts` | `lessons` | writing `learned.md`; `omb_ca_memory` reads it |

## Missing

- The auth broker of `session/auth-broker-config.ts`: its package is not there yet. A configured broker is refused by `refuse_broker`; omb does not use the logins of this machine instead, and says so. A broker that is configured while omb runs is only logged. `auth.broker.token` and the token file are not read.
- Of providers that extensions register, omb takes the address, the key, headers and models, for all extensions of a session at once (`ModelRegistry.register`). Later calls of
  `registerProvider` and `unregisterProvider`, their logins, own lists of models and web searches have no function here.
- `session/reset-expiry.ts` plans what the package `ca_recovery` does, and is ported there.

## Decided

- **An extension cannot take over a provider** that omb, `models.yml` or another extension has, nor one for which omb has a key (`registered_providers.blood`). In omp it can, and then the user's
  key for that provider goes to the address that the extension names. omb leaves the provider out, with a warning. When omb has a provider of that name itself, the warning also says how to leave the
  extension out, because the extension's other code still runs.
- **A missing key is not a missing model** (`key_trouble.blood`). omp says `Model ".." not found` when the provider was not asked for its list because its key could not be had. omb says that the
  sign-in has ended, or how the command for the key ended. It shows nothing that the command printed, since a key may be in it. A provider whose models omb knows without a list keeps "not found"
  for a name that it lacks, as long as no key is set up.
- **A provider that omb knows before the slash is meant as the provider** wherever a setting names a model: roles, `enabledModels`, `--models` and the models that the user gives to agents and tools.
  omp does so only for ids that it knows at that provider; else OpenRouter, or another that lists the whole text as an id, answers and is paid. Write `openrouter/openai/some-model` for its copy.
  Providers without bundled models, which the user has set up himself, still answer for such an id. `--model`, and a model that a call of `task` names, are as in omp.
- **A provider whose login is locked keeps its place** (`ModelChoices.locked`). omp counts it as one without a key, so a role, an agent or the start takes the model of another provider, whose key may be billed differently. In omb the
  model is chosen as if the login were open, and its first request says what is wrong. Only a later entry of the same list that names a provider answers instead, and omb says so; after a role's own model come only others that you chose.
- **omb takes no model by itself whose account only the machine knows** (`ModelChoices.ambient`). omp looks up a name among all providers that can be used, also those with credentials that it found on
  the machine: an EC2 instance, `~/.aws`, a login of `gcloud`. So the user's conversation can go to an account that he never named. omb takes a model of such a provider only when he has named the
  provider: on the command line, in `/model`, in `models.yml`, in an agent of his own, or in his own settings: a role, a fallback chain, `enabledModels`, `modelProviderOrder`, `task.agentModelOverrides`.
  - What a project writes into its settings or agents names nothing here, and neither does an agent in a call. omb passes such a model over as it does a name without a provider, and one line says how to
    allow it. In omp a cloned repository can so choose the account that pays.
  - A session that runs on such a model already goes on with it (`-c`, `--resume`, `/resume`) when the user chose it there, or names it now. Else omp, or an omb before this rule, began it by itself: omb
    asks once at the terminal, where no is the default. A yes holds for this session and is kept in `omb-session-accounts.json` in the agent directory. With `-p` it ends with an error that names the
    account and the words to use it.
  - A session that was planning asks the same for the model from before the plan, which comes back after it. After a no, and with `-p`, the model with which a new session would begin takes its place.
  - Only a file in omb's own store of sessions says what the user chose. In a file from elsewhere, also one of `--session-dir` and one that `--fork` has copied into the store, omb ignores that record
    and the roles of its preset that name such an account, and asks. omp goes by the file, so one from somebody else can choose the account that pays.
  - The catalogue's list for a role without a model, such as `claude-haiku-5-5` for `@smol`, passes over the other providers. If that leaves nothing, the default has the role and then the model of
    the session. It is the same for agents, pictures, completions, the judge and extensions.
  - A name without a provider, such as `haiku`, never means such a model: not in a role, `enabledModels`, an agent's file or `--model`; a `task` call takes whole names only. When no other provider
    has it, `--model` and `/model` refuse it, a role goes on as above, an agent runs on its parent's model, and the user is told how to write the name so that it counts.
  - A session does not start on such a model by itself, with or without a default. When there is no other, it stays on its model and shows what is wrong with the key, or it does not start and says
    whose list of models could not be fetched.
  - The ARN of an inference profile names `amazon-bedrock`.
  - It is the same when the user has no other provider at all. omp then starts on the machine's account; omb starts nothing, says which account it has found and through what (`AWS_ACCESS_KEY_ID`, a profile,
    the role of a container or of an EC2 instance, a login of `gcloud`), and names the option and the setting to use it. `/model` and `omb models` list its models as before. A key in a variable that is for
    that provider alone (`AWS_BEARER_TOKEN_BEDROCK`, `GOOGLE_CLOUD_API_KEY`) is one that the user gave.
- **What you took last does not decide which provider a name means** (`ModelChoices.usage_decides`). In omp a model that was used last goes before `modelProviderOrder`, also for a role, for
  `task.agentModelOverrides` and for an agent's own model. So one choice in `/model` moves all of them to another provider, whom you then pay, and nothing says so. In omb the order of use is for lists alone.
  A name without a provider goes to the provider that `modelProviderOrder` or omp's own order names first, also when you type it. omb went by omp's order before. The first screen after that says once ever which
  roles and agents of yours go to another provider now, and how to pin them, and once for each folder the same of those that a project brings (`packages/ca_cli/moved_names.blood`). What could not be compared,
  for instance because the screen was closed or a list of models did not come, is tried again at the next start. A run with `-p` says nothing and leaves it to the next screen.
- When an agent runs on its parent's model because omb cannot use the one that the user has chosen for it, omb says so in one line. omp says nothing.

- **An update keeps the frontmatter that a skill has.** `enabled`, `hide` and `disable-model-invocation` stay as in omp. All members that omb does not know stay too, with the same values; omp drops those. Comments of YAML and the way a value is spelled are not kept. When the frontmatter is no valid YAML, a member without a value, or with one that cannot be read for certain, is left out.
- **A skill is never half written** (`managed_skills.blood`). omp empties `SKILL.md` and then writes it, so a full disk leaves nothing of the old one. omb writes a file beside it and puts that in its
  place. Changes of several omb processes wait for each other, and a new skill that cannot be written leaves no empty directory. It is the same for `learned.md`, except that a link of the user's there is followed, and refused when it leads nowhere.
- On macOS managed skills and lessons require a filesystem that exposes held directories through `/.vol`.
- A skill is changed and deleted through the open directory of all skills, so that a link put in the way meanwhile leads nowhere. Links inside of a skill that is deleted are removed and not followed.

## Left out on purpose

- Mirrors of a registry on another thread. Tasks here share one registry.
- What a registry does for child sessions that share extensions (`dispose`, providers that only have request handlers), and the lists of providers without a key that wait until somebody reads the whole catalogue: they save memory and work.
- The trial in which the auth broker and the gateway load extension providers (`provider-trial.ts`), and what collab clients see of the presets (`modelPresetsState`).
- `tryResolveStartupModelRole`, `withStartupModelRoleCatalog` and the path of `resolveCliModel` for a role's exact name: they save work at the start and give the same answer.
- The provider `apple`, which is for macOS.
- `utils/sliced-work.ts`: it cuts work into pieces for a single thread. Tasks do that here.

## Differs

- Keys of a `compat` block that this release does not know are reported, as upstream does, but not kept. Upstream sends unknown members of `openRouterRouting` and `vercelGatewayRouting` along with a request.
- Notes about a scope (`No models match pattern ..`) and warnings of a selector are returned and not logged.
- The address of a LiteLLM provider, and of one with `injectV1: false`, is put in order as text. Upstream parses it, which also changes the case of the host.
- `modelOverrides kind ignored` is logged each time the catalogue is made, not once.
- A server of llama.cpp or LM Studio that gives no list is not asked for its other facts. Upstream asks for all at once.
- With `models.offline` a list comes from a server only when its provider is named or the user asks for new lists (`omb models refresh`); all others are read from the disk, and no local server is looked for. omp asks for all.
- Discovery: each provider's models are there as soon as it has answered. Upstream gathers answers for 100 ms, and two refreshes of the same provider at once share one request; here each asks. There is no limit of 15 s around a whole provider, only the limits of each request. Ollama is asked for the facts of one model after the other. A refused TLS certificate of a local server counts as "not reachable".
- Scores and speeds that lists bring along (`int`, `tps`) are kept for the whole run. Upstream forgets the old ones at a full refresh.
- `ModelRegistry.await_refresh` looks every few milliseconds whether the refreshes have ended.
- A price that the user's plan covers is struck out with U+0336 behind each character. omp hands its screens a span with a style.
- `switch_preset` changes the settings and returns the model and level for the session to take. The order of role changes, the session file and the report of a model that could not be taken are the session's.
- `AuthSettingsSync.follow` looks at the settings when it is called, and tells the caller which providers to refresh. Upstream listens to changes and refreshes them itself.
- `read_session_models` keeps nothing between calls. Upstream keeps the last answer until its inputs change.
- `with_reset_fence` gives the recent mark to its body, and the body marks its own request with two calls.
- `Model.resolveHeaders` is a name in `headers_source`; `ModelRegistry.model_headers` resolves it.
- **Messages have no values of `models.yml`.** omp repeats an unknown `type`, `input` or `reasoningDisableMode`; omb names the entry and what is allowed, because a key may stand there by mistake.
- **Addresses in the log and in warnings** have no user, password, query or fragment. omp logs the whole `baseUrl`. When a password with a `/` in it may have cut the host short, only the scheme is shown.

## Tests

`oracle/` records upstream's answers, and the tests compare all of them.

| Fixture | Holds |
|---|---|
| `resolve.jsonl` | selectors under four settings over all bundled models: fixed ones, among them those of upstream's tests, and random ones. For each: `parseModelPattern`, `resolveModelRoleValue`, `resolveConfiguredModelPatterns`, `expandRoleAlias`, `resolveExplicitModelRole`, `resolveCliModel`, `modelSelectorProviderHint`, `splitCliModelSpeed`, `resolveExactModelIdentity`, `resolveModelFromString`, `resolveModelOverride` with `exactOnly`, `resolveProviderModelReference`; also `resolveModelScope`, `resolveAllowedModels`, `pickDefaultAvailableModel`, `resolveRoleChain` |
| `registry.jsonl` | 65 `models.yml` files with settings. For each: every field of the models concerned, their headers as a request gets them, both windows, the error and the warnings |
| `default.jsonl` | sixteen sets of keys, on a machine at Amazon and on another: which providers are available, which have a key of their own, and the model that `pickDefaultAvailableModel` starts with |
| `session.jsonl` | saved selectors, the models of agents with their fallback to another key, fallback chains and their walks, and what screens show of roles, under five settings |
| `discovery.jsonl` | answers of made-up servers for each protocol of `models.yml`, among them wrong ones, and the models and states that come of them |
| `auth.jsonl` | 568 main settings files with account policies, reserve, broker and sealing, many of them wrong, and what upstream reads or refuses |
| `list.jsonl` | the bundled models of eleven providers: their order and 38 searches (456 in all) for each of twelve different histories of recent models and roles, drawn at random, and every price that looks different. No line is there twice |

Values in `pin_and_fence_tests.blood` for the hash of an account and the names of lock files are what upstream's functions returned.

Upstream's own tests are mostly not ported case by case. The replays run upstream's code on inputs of their own, many of them taken from those tests, but nobody has matched each upstream case with a replayed one. By file:

| Upstream test | Here |
|---|---|
| `model-resolver`, `provider-default-selection`, `online-tiny-candidates` | in part, by `resolve.jsonl` and `session.jsonl`; not the defaults of Devin and Cursor accounts |
| `config/models-config-validation`, `model-registry` | in part, by `registry.jsonl` and `discovery.jsonl`; not the lists from `models.db` that older releases wrote, Copilot accounts, Bedrock ARNs and proxies |
| `model-discovery`, `lm-studio-fix`, `model-registry-endpoint-type` | in part, by `discovery.jsonl`; not the kept answers of the look at a server's type |
| `default-model-ambient-bedrock` | by `default.jsonl` |
| `model-presets` | the cases about settings and models, in `model_presets_tests`; those about a running session, its file, `cfg://` and several instances belong to `ca_session` |
| `config/provider-icons` | ported, except the two about icons that a whole process shows, and the check of single pixels |
| `credential-pin`, `reset-fence`, `retry-fallback-reason` | the rules are tested; the parts with a session file or a provider belong to `ca_session` |
| `role-info`, `retry-fallback` | in part, by `session.jsonl`; a retry in a running session belongs to `ca_session` |
| `model-browser` | order, search, prices and roles, by `list.jsonl` and `list_tests`; the drawing belongs to the views |
| `auth-storage-rotation`, `auth-storage-minimax-login` | belong to `omb_ai_auth`; `stored_auth_tests` checks the way from there to a request |

Not ported and not covered: `model-merge-reuse`, `model-registry-cache-headers`, `model-registry-create`, `model-registry-default-config`, `model-registry-kiro-accounts`, `model-registry-lazy-loading`, `model-registry-litellm-usage`, `config/config-file`, `env-endpoint-discovery-warning`.

Without a counterpart here: `config/model-registry-yield` and `model-provider-discovery-timeout` (see "Differs"), and `model-registry-runtime-cleanup`, `model-registry-runtime-provider`, `runtime-provider-login-key-precedence` and `cli-extension-providers` (providers of extensions are missing). The other test files that the plan gives to this package drive a whole session (`advisor-*`, `agent-session-*`, `agent-end-*`, `collab-*`, `compact-*`, `image-attachment-autoresize`, `session*`, `status-line-*`) or a web search, and belong to those packages.
