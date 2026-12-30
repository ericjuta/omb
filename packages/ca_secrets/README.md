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

- `Secrets.None` hides nothing. `Secrets` sees every later `register`, `activate`, `reconfigure` and `load` of its session. The system prompt and the tools do not: whoever calls these methods during a session must build both again, with `omb_ca_session.concealed_prompt` and `concealed_tool`. Nothing in omb calls them during a session yet.
- Use `conceal_messages` for the messages of a request, not `conceal` one by one: a name that is safe in one message can show a secret of another.
- Give every event of a reply to `mask_event` with one `ReplyMask` for that reply, or let `mask_reply_stream` do it. Text is held back only while it may be the start of a secret or placeholder.
- `mask_error` is for the text of a failed request, `conceal_result` for the result of a tool.
- `PlaceholderKeys` gives the key when the first placeholder is made. `PlaceholderKeys.File` reads or makes the installation's key file.
- `names_not_open` tells which names in a transcript have no value here. Ask it before a transcript is written for others: `load` only logs a store or a key that it cannot open.
- `SessionSecretsSetup.of_project` is for another project than the one omb was started in; it reads that one's `.env`.
- `omb_ca_util.PromptSecrets.OfSecrets` lets prompts name saved secrets.
- `SecretObfuscator` is the same without a service, for one task.

Secrets come from `secrets.yml` in the agent's directory and in the project's `.omp`, from variables with names such as `API_KEY`, from passwords in addresses, from known shapes of keys, and from the names that the user wrote in a prompt. A `secrets.yml` that cannot be read or has a wrong entry is an error, and the session must not send anything. omp only warns there. `SessionSecretsSetup.former` has the projects that a conversation was moved from: their secrets are hidden too.

### What is hidden

With `secrets.enabled: on`, or `auto` once a session has a secret with a name, the provider gets placeholders in

- the messages of the conversation, results of tools, skills, rules and notices,
- the system prompt: `AGENTS.md` and other context files, rules, the list of skills, appended files, instructions of MCP servers, and what an agent is told at its start,
- descriptions, schemas and examples of tools, also those of MCP servers,
- requests beside the conversation, and those for a summary.

Without a known secret in it, a prompt stays the same byte for byte. The placeholder of a secret is the same at every start, so the provider's cache stays valid.

Not hidden are

- secrets that omb does not know: with `auto` all without a name, and with `on` those that are neither listed nor in a variable nor of a known shape,
- the values that an `.envrc` sets for commands (`bash.direnv`) until omb has loaded it. With `on` that is before the first request if the user has allowed the file, else right after the yes. One in another directory is loaded by the first command there,
- names of tools and of their parameters, since calls are found by them,
- pictures,
- what a tool sends itself, such as a search on the web, a page that is fetched or a call of an MCP server: a tool that runs gets the real value,
- what was sent before the secret was known. In the system prompt and the tools, a secret that becomes known during a session is hidden from the next time they are built.

A `pattern` of a schema with a secret in it no longer fits the real value. Values of an `enum` that `mode: replace` gives the same `replacement` can no longer be told apart.

`UserSecretStore` is the table of named secrets in `agent.db`. Values are sealed with the key of the operating system's keychain when there is one.

`detect_pasted_secrets` finds what looks like a secret in text that a user pastes, and `secret_ends` gives the few characters of it that may be shown.

## Cost cap

`CostGate` counts what a session spent. `check` refuses the next request at the cap, and `record` returns a warning once. There is one for a session and everything it starts: `CostGate.Of(settings, cost_so_far(settings, recorded))`, where `recorded` is the cost that the session's file has.

## Skills from a registry

`SkillshareClient` asks a registry. `pack_skill`, `install_skill_packages`, `update_skill_packages`, `uninstall_skill_packages` and `bump_skill_version` do the work of omp's commands without their output. `SkillInstallHooks` asks the user before a skill with programs is installed.

An archive's SHA-512 is compared with the registry's before it is unpacked, and all of it is checked before the first file is written. Absolute paths, `..`, links and devices are refused. Files are written into a new directory that is then renamed, so an incomplete skill is never used.

See `PARITY.md` for the differences from omp.
