# omb_ca_secrets

Keeps secrets away from models, logs and session files, stores the secrets that a user gave a name, stops a session at its cost cap, and packs and installs skills from a registry.

## Secrets

A secret is replaced by a placeholder such as `$$ABCDEFGHIJKL:M$$`. Placeholders are the same as omp's, byte for byte, for the same key file, so omp and omb read each other's sessions. Only a tool that runs gets the secret back.

```blood
let session = SessionSecrets.new(SessionSecretsSetup.new(cwd, omb_ca_settings.cfg.secrets_enabled))
session.load(branch, inherited)?                       // before the first request; an error means: send nothing
let cell = session.secrets()
provide { Secrets.Of(move cell) } {
    let safe = Secrets.conceal("password: hunter2")    // for the model, the terminal and the file
    let args = Secrets.reveal_arguments(call.arguments)  // for the tool that runs
}
session.release()
```

- `Secrets.None` hides nothing. `Secrets` sees every later `register`, `activate`, `reconfigure` and `load` of its session.
- Use `conceal_messages` for the messages of a request, not `conceal` one by one: a name that is safe in one message can show a secret of another.
- Give every event of a reply to `mask_event` with one `ReplyMask` for that reply, or let `mask_reply_stream` do it. Text is held back only while it may be the start of a secret or placeholder.
- `mask_error` is for the text of a failed request, `conceal_result` for the result of a tool.
- `PlaceholderKeys` gives the key when the first placeholder is made. `PlaceholderKeys.File` reads or makes the installation's key file.
- `omb_ca_util.PromptSecrets.OfSecrets` lets prompts name saved secrets.
- `SecretObfuscator` is the same without a service, for one task.

Secrets come from `secrets.yml` in the agent's directory and in the project's `.omp`, from variables with names such as `API_KEY`, from passwords in addresses, from known shapes of keys, and from the names that the user wrote in a prompt. A `secrets.yml` that cannot be read or has a wrong entry is an error, and the session must not send anything. omp only warns there.

`UserSecretStore` is the table of named secrets in `agent.db`. Values are sealed with the key of the operating system's keychain when there is one.

`detect_pasted_secrets` finds what looks like a secret in text that a user pastes, and `secret_ends` gives the few characters of it that may be shown.

## Cost cap

`CostGate` counts what a session spent. `check` refuses the next request at the cap, and `record` returns a warning once. There is one for a session and everything it starts: `CostGate.Of(settings, cost_so_far(settings, recorded))`, where `recorded` is the cost that the session's file has.

## Skills from a registry

`SkillshareClient` asks a registry. `pack_skill`, `install_skill_packages`, `update_skill_packages`, `uninstall_skill_packages` and `bump_skill_version` do the work of omp's commands without their output. `SkillInstallHooks` asks the user before a skill with programs is installed.

An archive's SHA-512 is compared with the registry's before it is unpacked, and all of it is checked before the first file is written. Absolute paths, `..`, links and devices are refused. Files are written into a new directory that is then renamed, so an incomplete skill is never used.

See `PARITY.md` for the differences from omp.
