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

`models.json` and `rules.json` are upstream's files. Parsing them takes too long at every start, so `bun scripts/generate-data.ts` turns them into tapes that are read in place, one provider at a time. `bun scripts/generate-protocols.ts <upstream packages/catalog>` writes the message types of Cursor and Devin.

`PARITY.md` lists what is missing and what differs.
