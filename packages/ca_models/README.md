# omb_ca_models

Which models there are, which one a name means, and which key a request to it gets. A port of `config/model-*.ts`, `config/models-config*.ts` and their neighbours of upstream `packages/coding-agent`.

## Use it

```blood
provide { omb_ca_models.ModelRegistry.Live(omb_ca_models.RegistryOptions {}, scope) } {
    let choices = omb_ca_models.ModelChoices.read(scope)
    let all = omb_ca_models.ModelRegistry.all(.Some(.Chat))?
    let usable = omb_ca_models.ModelRegistry.available(.Some(.Chat))?
    let request = omb_ca_models.CliModelRequest { provider: args.provider, model: args.model }
    let found = omb_ca_models.resolve_cli_model(request, omb_ca_models.ModelPool.of(all), omb_ca_models.ModelPool.of(usable), choices, choices.preferences())?
}
```

`found.error` is the message for the user. Without a name on the command line, take the role `default` (`match_role_selector("@default", ..)`), and without that role `pick_default_model`. It takes a provider that has a key before one that may find credentials on the machine, as Bedrock does on every machine at Amazon.

The whole catalogue takes much longer to make than the models of one provider. When the user names `provider/id`, try `match_cli_provider` with `ModelRegistry.models_of(provider)` first: it answers exact names and gives `None` for everything else.

## The parts

| Part | What it does | Files |
|---|---|---|
| Selectors | `provider/id@upstream:level`, `@role`, lists and globs. They work on a `ModelPool` and a `ModelChoices`, and read no settings or files | `model_selector`, `model_match`, `model_roles`, `role_models`, `cli_model`, `model_scope` |
| `models.yml` | the schema, repairs, and the checks that leave out an entry with a message | `models_config_schema`, `models_config` |
| Catalogue | bundled models with the settings of their provider, declared models, changes by id, and the window of each model | `model_sources`, `model_compose`, `model_patch`, `custom_models` |
| `ModelRegistry` | the service that keeps the catalogue and answers for keys and headers | `model_registry`, `session_models` |
| Discovery | asks providers which models they have, and keeps the answers in `models.db` | `model_discovery`, `provider_refresh`, `registry_refresh`, `endpoint_type_probe` |
| `ModelAuth` | where keys come from | `model_auth`, `stored_auth`, `api_key_resolver` |
| Fallbacks | which model follows one that failed | `retry_fallback_chains`, `retry_fallback_reason` |
| Presets | named sets of roles | `model_presets` |
| Lists | order, search and prices for the picker and the hub | `model_list`, `provider_icons` |
| Session texts | `AGENTS.md` rules per model, `^model` mentions | `model_instructions`, `model_mentions` |
| Accounts | the account that a session goes back to, and the lock around a saved limit reset | `credential_pin`, `reset_fence` |
| Skills | the skills that omb writes itself, in a directory of its own | `managed_skills` |
| Lessons | what the agent has learned about a project, in omp's file | `lessons` |

## Selectors

A `ModelPool` is a view of a list of models with the rows that count. `ModelPool.of(models)` is an open pool: an upstream in a selector pins any model that takes one. `ModelPool.allow_list(models)` is a limit, in which only the listed routes exist. Use it with the answer of `allowed_models`; an empty list then means that no model may be used, never that another one may be taken.

Nothing here is logged. Warnings come back as text in `ModelMatch.warning`, `CliModel.warning` and `ModelScope.notes`.

## Discovery

A new registry knows the bundled models and those of `models.yml`. `ModelRegistry.refresh` asks for more:

```blood
omb_ca_models.ModelRegistry.refresh(omb_ca_models.RefreshRequest { strategy: .Offline })
```

`Offline` reads what `models.db` has, and `OnlineIfUncached` also asks providers whose list is missing or a day old. A refresh returns when all providers have answered, so run the second in a task of its own; the models of each are there as soon as it has. A provider that does not answer keeps its old list, and `discovery_state` says why. `models.db` is the same file as omp's.

## Presets and lists

`switch_preset` looks the default model up with the roles as they will be, changes the settings only if there is one, and returns the model and level that the session has to take. `read_session_models` gives the models for the picker in their order; keep the answer, and a `ModelRanker` over it, until the settings or the models change.

## Keys and headers

`ModelRegistry.key` answers `StreamHost.api_key`: for the first try, again for the same account after a refusal, and with `last_chance` for another account. A provider that is turned off gets no key, however its model was found. `NO_AUTH` stands for a provider that wants none.

A header or key in `models.yml` may be the name of a variable or a `!command`. Neither is looked up when models are listed. A model names its set in `headers_source`, and `ModelRegistry.model_headers` finds the values right before a request.

`ModelAuth` has two layers:

| Layer | Knows |
|---|---|
| `ModelAuth.Stored(auth)` | all of the below, and the logins and keys in `agent.db`. `auth` is an `omb_ai_auth.AuthStorage` that the caller has loaded and closes |
| `ModelAuth.Environment` | `--api-key` (`set_runtime`), `models.yml` and the environment |

Provide `omb_ai_auth.AuthHost.Config` below `auth`, so that a stored key may name a variable or a command as in omp.

`PARITY.md` lists what is missing and what differs from upstream. `oracle/` has the scripts that record upstream's answers.
