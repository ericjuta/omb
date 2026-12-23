# omb_catalog

The models omb knows, what they cost, and what their endpoints accept.

```blood
let .Some(m) = omb_catalog.bundled_model("anthropic", "claude-opus-4-6") else { return }
let efforts = omb_catalog.get_supported_efforts(m)
```

A `ModelSpec` is what a user, a provider's list or the bundle states about a model. `build_model` applies the rules to it and gives a `Model`, in which everything a request needs is settled. Bundled rows are built already.

```blood
fn local_model() -> omb_catalog.Model needs { omb_catalog.RuntimeRules, std.sys.Clock } fails { omb_catalog.PolicyError } {
    omb_catalog.build_model(omb_catalog.ModelSpec {
        id: "qwen3-coder", name: "Qwen3 Coder", api: "openai-completions", provider: "lm-studio", base_url: "http://127.0.0.1:1234/v1", input: [.Text], ..omb_catalog.ModelSpec.empty()
    })?
}
```

Outside of a host with extensions, provide `omb_catalog.RuntimeRules.None()`.

## A provider's own list

`refresh_provider_models` gives the models of one provider: the bundled rows, what models.dev publishes, what the provider lists, and what the cache has of an earlier list. The strategy says whether it may ask.

```blood
fn models_of(provider: str, key: str) -> Vec<omb_catalog.Model> needs {
    omb_catalog.Fetch, omb_catalog.ModelsDev, omb_catalog.ModelCache, omb_catalog.RuntimeRules, omb_catalog.VariantAliases, omb_catalog.CodexClient, omb_catalog.CopilotBilling,
    omb_utils.Dirs, omb_utils.Env, omb_utils.Os, std.sys.Clock, std.sys.Fs, std.sys.Random, std.Log,
} fails { omb_catalog.DiscoveryError, omb_catalog.PolicyError } {
    omb_catalog.refresh_provider_models(provider, omb_catalog.ProviderConfig { api_key: key }, .OnlineIfUncached)?.models
}
```

| Service | In omb | Without network or files |
|---|---|---|
| `Fetch` | `Fetch.Live`, over `omb_http.Http` and `omb_http.Http2` | `Fetch.Offline` |
| `ModelsDev` | `ModelsDev.Live()` | `ModelsDev.None()`, `ModelsDev.Of(json)` |
| `ModelCache` | `ModelCache.Live(path)`, the same `models.db` as upstream's | `ModelCache.None()` |
| `CopilotBilling` | `CopilotBilling.Live()` | `CopilotBilling.None()` |

Requests for Codex need `CodexClient`, the Codex version to present. Work it out once at the start, as it is part of the names of cache entries:

```blood
let record = omb_utils.get_codex_client_version_path(.None)
let state = omb_catalog.resolve_codex_client_version(record)
// Provide CodexClient.Fixed(state.version). When state.needs_refresh, run
// refresh_codex_client_version(record) in the background; the next start uses its result.
```

GitHub Copilot, Cursor, Devin, Kiro, Kimi, Cline and Codex are asked under the same client identity as by oh-my-pi. `PARITY.md` lists the values, and the few that differ for other services.

`models.json` and `rules.json` are upstream's files. Parsing them takes too long at every start, so `bun scripts/generate-data.ts` turns them into tapes that are read in place, one provider at a time. `bun scripts/generate-protocols.ts <upstream packages/catalog>` writes the message types of Cursor and Devin.

`PARITY.md` lists what differs from upstream, and what each service is told about who asks.
