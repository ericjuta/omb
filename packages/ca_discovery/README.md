# omb_ca_discovery

Finds what users and projects configure for the agent: context files (`AGENTS.md`, `CLAUDE.md`), skills, rules, commands, prompts, hooks, tools and settings. It reads omp's directories and those of Claude Code, Codex, OpenCode and `.agent(s)/`. Port of `src/discovery` and parts of `src/extensibility` of omp's `packages/coding-agent`; [PARITY.md](PARITY.md) lists what differs and what is missing.

## Load items

`omb_ca_contract_api.load_capability` asks each provider and joins the answers. This package has the providers:

```blood
provide {
    omb_ca_contract_api.DiscoveryFiles.Cached, omb_ca_discovery.DiscoverySettings.Live(scope), omb_ca_discovery.HostHomes.FromEnv, omb_ca_discovery.PrimaryCheckout.Git,
    omb_ca_contract_api.CapabilityProviders.Installed, omb_ca_contract_api.ProviderSwitches.Settings(scope),
} {
    let files = omb_ca_contract_api.load_capability(.ContextFiles, omb_ca_contract_api.LoadOptions { cwd: .Some(cwd) })?
    let skills = omb_ca_discovery.load_skills(omb_ca_discovery.LoadSkillsOptions { cwd: .Some(cwd), ..omb_ca_discovery.LoadSkillsOptions.from_settings(scope) })?
}
```

The home directory comes from `omb_utils.Os`, omp's own directory from `omb_utils.Dirs`, variables from `omb_utils.Env`. A test provides `Os.Fixed`, `Env.Of` and `Dirs.Live`, so it cannot reach the user's files.

| Service | What it is for |
|---|---|
| `DiscoverySettings` | the settings that switch sources: `Live(scope)`, or `Of(options)` without settings |
| `PrimaryCheckout` | the main checkout behind a worktree. `Git` knows Git's worktrees. For ovnfs checkouts provide `Known(omb_ca_util.worktree_origin(cwd, program))` |
| `HostHomes` | the Windows user's home under WSL |

Provide a new `DiscoveryFiles.Cached` for a scan that must see changed files.

## Other calls

| Call | Result |
|---|---|
| `load_skill_path(path, cwd)` | the skills that `--skill <path>` names; join them with `with_explicit_skills` |
| `is_skill_listed`, `filter_skills_by_allowlist` | which skills a prompt lists |
| `parse_skill_invocation(text)`, `parse_rich_skill_invocation(rich)` | the `/skill:<name>` in a draft |
| `build_skill_prompt_message(skill, input)` | the message the model reads for a skill, and its details for the transcript |
| `expand_at_imports(text, path, home)` | a context file with its `@path` imports filled in |
| `parse_agent_fields(front_matter, ..)` | an agent from the front matter of its file |
| `skillshare_store_dir`, `skill_store_path`, `parse_skills_lock` | where installed registry skills are |

## Hostile files

Files come from repositories. One that is larger than 32 MiB, a FIFO, a device, a link loop or broken YAML is passed over, and the others are still found. Invalid UTF-8 is read with replacement characters.
