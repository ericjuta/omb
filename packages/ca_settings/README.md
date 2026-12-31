# omb_ca_settings

Every setting of omp, the layered store that reads and saves them, key bindings, and `agent.db`. Port of slice C2 of upstream's `packages/coding-agent`. `PARITY.md` lists what differs.

```blood
fn run(cwd: str) needs { omb_ca_settings.SettingsStore, std.tasks.Tasks } fails { omb_utils.Error } {
    let s = omb_ca_settings.SettingsStore.init(omb_ca_settings.SettingsOptions { cwd: .Some(cwd.clone()) })?
    let _ = omb_ca_settings.with_settings_background(|| -> bool {
        // Here goes the program.
        (try omb_ca_settings.SettingsStore.set(s, omb_ca_settings.key.TEMPERATURE, std.json.Value.from_f64(0.2))) is .Ok(_)
    })
}
```

- `omb_ca_settings.key` names each setting, and `omb_ca_settings.cfg` has a typed function for each: `cfg.temperature(s)`. A `Scope` is an instance or a view on one: an overlay, the operator's grant authority, a preset preview.
- Values come from, highest first: session overrides, the environment, `--config` files, the project's files, `config.yml`, the default. `SettingsStore.provenance` says which.
- `set` changes memory at once. `with_settings_background` saves about 100 ms later and follows edits of the files; `flush` saves now and returns when the file is written; closing the layer saves the rest. Saves keep the file's comments and other processes' edits.
- The store keeps only its state. Files are the work of `SettingsDisk`: `SettingsDisk.Direct` does it at once, for tests and small programs. A program with many layers makes a `SettingsDesk`, forks `serve_settings_disk` and provides `SettingsDisk.Asked`, so that locks, processes and `agent.db` are not copied into every layer that reads a setting. End the desk after the store's layer.
- `subscribe` sends changes to a channel. A subscriber without a scope follows the scope that drives process-wide effects (`hold_effects`).
- `AgentStorage` is `agent.db`: usage counts, model speed, cache, notices. It asks an `AgentCredentials` service for logins; `AgentCredentials.Absent` has none.
- `ProjectTrust` remembers which extensions, MCP servers, language servers and `.envrc` files of a project the user allowed, in `project-trust.json` in the agent directory. Who asks brings a key and a digest over all that decides what would run. `has` says whether the project decides what is at a path.
- `Keymap`, `SpaceHold`, `ConfigValues` (`!command` values), `ConfigFile`, prompt templates and the rows of the settings panel are plain modules beside it.

## Adding a setting

Upstream's settings are generated, not typed in: `oracle/dump_settings.ts` lists them from upstream, and `oracle/generate_tables.py` writes `tables/`, `keys.blood`, `choices.blood` and `cfg.blood`. A check that one setting needs is in `checks.blood`. `oracle/keybindings.ts` does the same for the actions. Settings that only omb has are in `oracle/own_settings.json`; their descriptions say so. What omb words or sets otherwise is in `oracle/own_words.json`.

A setting that upstream takes out goes from the tables with it. When its successor could turn on what a user had turned off, `migrations.blood` carries the choice over, and `removed_settings.blood` names the old key once.

Fixtures come from the other scripts in `oracle/`; each says at its top how to run it.
