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
| `ModelAuth` | where keys come from | `model_auth`, `api_key_resolver` |
| Fallbacks | which model follows one that failed | `retry_fallback_chains` |

## Selectors

A `ModelPool` is a view of a list of models with the rows that count. `ModelPool.of(models)` is an open pool: an upstream in a selector pins any model that takes one. `ModelPool.allow_list(models)` is a limit, in which only the listed routes exist. Use it with the answer of `allowed_models`; an empty list then means that no model may be used, never that another one may be taken.

Nothing here is logged. Warnings come back as text in `ModelMatch.warning`, `CliModel.warning` and `ModelScope.notes`.

## Keys and headers

`ModelRegistry.key` answers `StreamHost.api_key`: for the first try, again for the same account after a refusal, and with `last_chance` for another account. A provider that is turned off gets no key, however its model was found. `NO_AUTH` stands for a provider that wants none.

A header or key in `models.yml` may be the name of a variable or a `!command`. Neither is looked up when models are listed. A model names its set in `headers_source`, and `ModelRegistry.model_headers` finds the values right before a request.

`ModelAuth.Environment` knows `--api-key` (`set_runtime`), `models.yml` and the environment. It has no stored logins.

`PARITY.md` lists what is missing and what differs from upstream. `oracle/` has the scripts that record upstream's answers.
