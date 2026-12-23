# Parity with omp 19.8.11 (6259f67)

Sources: `packages/coding-agent/src/discovery`, `src/extensibility/skills.ts`, `src/skillshare/manifest.ts` (reading only) and `parseModelInstructionFile` of `src/session/model-instructions.ts`.

## How it was compared

`oracle/discovery.ts` runs omp's own code over directory trees and records what it finds. `discovery_tests.blood` builds the same trees and compares items, their order, contents, shadowed items, warnings and providers. Warnings are compared as a set, because omp's order depends on which file is read first. All 562 trees agree:

| Recording | Trees | What |
|---|---|---|
| `discovery.jsonl` | 58 of omp's tests, 160 random | context files, rules, skills, `loadSkills`, imports, `loadFilesFromDir` |
| `kinds.jsonl` | 39 of omp's tests or made for this, 120 random | commands, prompts, instructions, hooks, tools, settings, system prompts, model instructions, MCP servers, SSH hosts, extension modules |
| `plugins.jsonl` | 75 of omp's tests or made for this, 110 random | plugin registries, `--plugin-dir`, `--extension`, extension packages, npm plugins, Claude Code's plugins, Agent Plugins |

The recorder sorts directory listings, since omp takes the order of the file system for hooks and packages of tools. Hashes in the names of data directories are left out of the comparison, because they depend on the machine's paths; a test of its own checks one.

The oracle needs a copy of omp with its packages installed. Start it with an empty environment, as its first lines say; it stops when HOME is not in its scratch directory. `OMB_DISCOVERY_CASES` names another recording for the test.

## Missing

- Finding skills again after a plugin was upgraded (`rediscoverSkills`), the inventory, and the managers of plugins and marketplaces.
- Shortened skill descriptions (`skill-descriptions.ts`) need a model.
- `skill://` addresses belong to the package for internal addresses.

## Differences

| Where | omp | here |
|---|---|---|
| Files over 32 MiB | read, or out of memory | left out, with a warning in the log |
| Imports | 256 files of any size | also 64 MiB of text in all |
| Names that are not UTF-8 | listed with replacement characters | left out |
| WSL | asks `cmd.exe` and `wslpath` for the Windows home | uses `USERPROFILE` only |
| ovnfs checkouts | found by itself | the program looks once and provides `PrimaryCheckout.Known` |
| Skillshare | an unreadable marker or bad version stops the provider | a warning, the other skills load |
| Invalid JSON in `skills.lock.json` | JavaScriptCore's wording | our parser's |
| `$&` in the path of a plugin | replaced by JavaScript's `replaceAll` | taken as it is |
| `Include` in SSH files | `**` goes into directories; no limit | `*` within one directory; 4,096 files |
| Members of the wrong type, as `"command": 5` | passed on | taken as missing |
| A name in front matter that is no text | stays a number or list | written out |
| Order of hooks and packages of tools | that of the file system | sorted by name |
| A plugin registry with `null` as an entry | no provider of plugins works | a warning, the others load |
| `null` in `plugin-overrides.json` | npm plugins are not loaded | taken as missing, with a warning |
| A feature's entries as one text | one entry for each character | none |
| Extensions of one session | an async scope around its start | `LoadOptions.extension_roots` |

## Tests of omp

Ported as recorded trees: `skills.test.ts`, `autolearn-discovery.test.ts`, `capability/rule-agents.test.ts`, `discovery/builtin-rules-md.test.ts`, `discovery/claude-md.test.ts`, `discovery/custom-context-files.test.ts`, `discovery/disabled-extensions.test.ts` (first case), `discovery/helpers.test.ts`, `skillshare/discovery.test.ts`, `discovery/agents-monorepo-skills.test.ts`, `discovery/at-imports.test.ts`, `discovery/builtin-hooks.test.ts`, `discovery/claude-commands.test.ts`, `discovery/mcp-json.test.ts`, `discovery/opencode.test.ts`, `discovery/opencode-claude-commands.test.ts`, `discovery/ssh-config.test.ts`, `discovery/agent-plugins.test.ts`, `discovery/claude-plugins.test.ts`, `discovery/claude-plugins-tools.test.ts`, `marketplace/project-scope.test.ts`, `plugin-loader.test.ts`, `plugin-manifest-paths.test.ts`, `plugin-stale-lockfile-entry.test.ts` and `plugin-unreadable-root.test.ts`. Ported as Blood tests: the caches of `claude-plugins.test.ts` and `plugin-loader.test.ts`, `discovery/agent-fields.test.ts`, `skill-prompt-message.test.ts` and `parseSkillInvocation` of `skills.test.ts`.

Dropped from these files:

| Case | Why |
|---|---|
| `skill://` reads (4 in `skills.test.ts`, 1 in `skillshare/discovery.test.ts`) | the handler is in another package |
| system prompt without hidden skills | the builder of the prompt is in another package |
| Windows home under WSL (3) | the programs are not started; see above |
| completion suggests what can be called | needs the completion provider |
| settings refuse paths in `contextFiles.extra` | tested in `omb_ca_settings` |
| dashboard states and package modules (5 in `disabled-extensions.test.ts`) | needs the inventory and extension packages |
| tools of an agent without a list | needs the tool registry |
| a masked body (`skill-prompt-message.test.ts`) | needs the secret store; the code path has no test here |
| `parseFrontmatter` (3) | tested in `omb_utils` |
| dashboard's view of commands (2 in `opencode-claude-commands.test.ts`) | needs the inventory |
| `ssh.json` before `~/.ssh/config` | the recording would depend on the machine's `/etc/ssh`; the shared rule for shadowing is tested |
| one warning for callers at the same time (`claude-plugins.test.ts`) | two scans that start together may both read, and both warn |
| `loadSkillPromptBody` in a plugin | the body is already substituted when the skill is loaded |
| listing and removal in `project-scope.test.ts` | needs the marketplace manager |
| `substitute-plugin-root.test.ts` | the function works on single texts here; the recorded trees cover it |
