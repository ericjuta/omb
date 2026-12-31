# omb_ca_discovery

Finds what users and projects configure for the agent: context files (`AGENTS.md`, `CLAUDE.md`), skills, rules, commands, prompts, hooks, tools, MCP servers, SSH hosts, extensions and settings. It reads omp's directories, those of Claude Code, Codex, OpenCode and `.agent(s)/`, installed plugins and extension packages. Port of `src/discovery` and parts of `src/extensibility` of omp's `packages/coding-agent`; [PARITY.md](PARITY.md) lists what differs and what is missing.

## Load items

`omb_ca_contract_api.load_capability` asks each provider and joins the answers. This package has the providers:

```blood
provide {
    omb_ca_contract_api.DiscoveryFiles.Cached, omb_ca_discovery.DiscoverySettings.Live(scope), omb_ca_discovery.HostHomes.FromEnv, omb_ca_discovery.PrimaryCheckout.Git,
    omb_ca_discovery.PluginRoots.Installed, omb_ca_contract_api.CapabilityProviders.Installed, omb_ca_contract_api.ProviderSwitches.Settings(scope),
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
| `PluginRoots` | which plugins and extension packages there are. Provide one for the whole program: it holds the directories of `--plugin-dir` and `--extension` |
| `HostHomes` | the Windows user's home under WSL |

Provide a new `DiscoveryFiles.Cached` for a scan that must see changed files.

## Plugins

Before the first scan, tell `PluginRoots` what the command line named, and after every install or removal call `PluginRoots.clear()`:

```blood
omb_ca_discovery.PluginRoots.set_plugin_dirs(plugin_dirs)
omb_ca_discovery.PluginRoots.reset_extensions(no_extensions)   // true: only those that are named
omb_ca_discovery.PluginRoots.add_extensions(extensions, home, cwd)
```

A session with extensions of its own gives them in `LoadOptions.extension_roots` instead. `plugin_entries(plugin, kind)` finds the files that an npm plugin's manifest names, and `project_registry_path(cwd)` the registry of the project's plugins.

### Install, upgrade and remove

`MarketplacePaths` and its functions install plugins of marketplaces for the user or the project, `PluginManager` npm packages, Git repositories and linked directories:

```blood
provide { omb_ca_discovery.PluginTools.Live(bun_program, secrets), omb_ca_discovery.ExtensionTrial.Missing } {
    let p = omb_ca_discovery.MarketplacePaths.usual(cwd, true)
    let _ = omb_ca_discovery.add_marketplace(p, "owner/repo")?
    let _ = omb_ca_discovery.install_plugin(p, "name", "marketplace", omb_ca_discovery.InstallOptions {})?

    let m = omb_ca_discovery.PluginManager.at(cwd)
    let installed = m.install("github:owner/repo", omb_ca_discovery.PluginInstallOptions {})?
    let checks = m.doctor(false)?
}
```

`PluginTools` runs Git and Bun and fetches catalogs. `secrets` are the names of the variables with omb's own keys, which neither gets. `ExtensionTrial` loads the extensions of a new npm plugin to see whether they work; the program that has the extension host gives a layer for it. `auto_update(cwd, mode)` is for the start of omb, in a task of its own.

Before a plugin may be used, these say what it is. None of them runs anything of it:

| Call | Result |
|---|---|
| `copy_plugin_tree(from, to)` | copies a plugin without `.git`, and refuses links that lead out of it, link loops, pipes, sockets, devices, and more than 20,000 files or 256 MiB; the digest covers every path, mode and content |
| `read_plugin_tree(dir)` | the same digest of a copy, to see whether somebody has changed it |
| `plugin_powers(dir, form)` | what a session gets from it: code, MCP and language servers with their commands, hooks, tools, commands, skills, rules and prompts. Ask for the copy, not for a clone with its `.git` |
| `compare_powers(before, after)` | what an update makes new, changes and removes |

Where a plugin and its packages come from is decided by these. Installing does not use them yet:

| Call | Result |
|---|---|
| `classify_install_target(typed, marketplaces)` | what a user has asked for: a folder, a plugin of a configured marketplace, a repository, or an npm package. `name@word` without a marketplace `word` is an error; `npm:name@word` means the package |
| `fetch_npm_plugin(name, version, to, work)` | puts an npm package into the new folder `to`, without what it needs |
| `add_plugin_packages(dir, work)` | fetches what the copy of a plugin needs from npm into its `node_modules`, and lists it with versions and checksums |

Bun never works in a plugin's folder: a plugin's `.npmrc`, `bunfig.toml`, `.env` or linked `node_modules` would tell it where to send keys, what to run and where to write. It gets a folder in `work` with a `package.json` that omb wrote, and what it leaves is taken back with `copy_plugin_tree`. `work` is a folder that only the user may enter; use one for each install, and remove it afterwards. Repositories, archives, addresses and folders are refused as dependencies, also deeper down.

Addresses of repositories and catalogs must be `https://`, `ssh://` or `git@host:path`, without a login, a query or a `#` part, and no archive. Only a folder that the user has typed may be on this machine.

`PluginStore` changes what is installed, all of a change or nothing. Nothing calls it yet:

```blood
let s = omb_ca_discovery.PluginStore.open(p, omb_utils.FileLockOptions.new())?   // locks, and undoes what was left unfinished
defer omb_ca_discovery.PluginStore.close(move s)
let installs = s.records(.Install, .User)?                                       // strict: a broken file is an error
let copy = s.add_copy(fetched)?
// Describe copy.dir, compare it with s.records(.Receipt, .User)?.receipt(old_dir)?, and ask. Without a yes: s.discard(copy)?
let dir = s.place(copy, "market___plugin___1.0")?
let c = omb_ca_discovery.PluginChange {}
c.link(s, .User, package, .Some(dir))?
c.set(installs, "plugin@market", .Some(entries))
c.set(s.records(.Receipt, .User)?, dir, .Some(receipt.record()))
s.apply(c)?
omb_ca_discovery.PluginRoots.clear()
```

`read_plugin_records(p, kind, scope)` reads the same without the lock.

A plugin that a project names counts only when its directory lies in the project or is the copy in the user's cache, and never in the place of one that the user has. `ListedRoots.warnings` has the reason for each that is left out.

What is written and removed: `marketplaces.json`, and below `~/.omp/plugins` and the project's `.omp/plugins` the registries, `package.json`, `bun.lock`, `omp-plugins.lock.json`, `node_modules/<package>` and the two caches, and by the store `omb-plugins.lock`, `omb-journal.json` and `omb-receipts.json` beside the user's registry. A registry can come with a repository, so a path in one never makes anything outside of the cache go. Only functions in `plugin_files.blood` and `plugin_store.blood` remove something.

Loading the MCP servers of an Agent Plugin that starts a program makes its data directory, `<plugins>/data/<name>-<16 hex digits>`.

## Other calls

| Call | Result |
|---|---|
| `load_skill_path(path, cwd)` | the skills that `--skill <path>` names; join them with `with_explicit_skills` |
| `is_skill_listed`, `filter_skills_by_allowlist` | which skills a prompt lists |
| `parse_skill_invocation(text)`, `parse_rich_skill_invocation(rich)` | the `/skill:<name>` in a draft |
| `build_skill_prompt_message(skill, input)` | the message the model reads for a skill, and its details for the transcript |
| `load_skill_prompt(skill)` | the text of a skill, from the new version if its plugin was upgraded meanwhile; the session gives a `SkillHolder` |
| `load_file_commands(cwd, roots, bundled)`, `expand_file_command(text, commands)` | commands that are Markdown files, and what `/name arguments` stands for |
| `RoutingHints`, `ask_for_hints` | short hints about groups of tools, which a small model writes once |
| `filter_extensions`, `mcp_overview`, `command_preview`, `tool_file_header` | what `/extensions` shows |
| `expand_at_imports(text, path, home)` | a context file with its `@path` imports filled in |
| `parse_agent_fields(front_matter, ..)` | an agent from the front matter of its file |
| `skillshare_store_dir`, `skill_store_path`, `parse_skills_lock` | where installed registry skills are |

## Hostile files

Files come from repositories. One that is larger than 32 MiB, a FIFO, a device, a link loop or broken YAML is passed over, and the others are still found. Invalid UTF-8 is read with replacement characters.
