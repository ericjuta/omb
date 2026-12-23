# Parity with omp 19.8.11 (6259f67)

Sources: `packages/coding-agent/src/discovery`, `src/extensibility/skills.ts`, `src/skillshare/manifest.ts` (reading only) and `parseModelInstructionFile` of `src/session/model-instructions.ts`.

## How it was compared

`oracle/discovery.ts` runs omp's own code over directory trees and records what it finds: 58 trees from omp's tests and 160 random ones, with 1 to 415 questions each. `discovery_tests.blood` builds the same trees and compares items, their order, contents, shadowed items, warnings and providers. Warnings are compared as a set, because omp's order depends on which file is read first.

The recordings cover context files, rules, skills, `loadSkills`, imports and `loadFilesFromDir`. **Not compared yet:** commands, prompts, instructions, hooks, tools, settings, system prompts, model instructions and SSH hosts. They are ported from the source and checked only by the compiler.

The oracle needs a copy of omp with its packages installed. Start it with an empty environment, as its first lines say; it stops when HOME is not in its scratch directory. `OMB_DISCOVERY_CASES` names another recording for the test.

## Missing

- MCP servers (`mcps` of every tool).
- Extension modules, extension packages, Claude Code marketplace plugins and Agent Plugins. `load_capability` does not list these providers.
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
| Settings that are not text where text is expected | passed on | taken as missing |

## Tests of omp

Ported as recorded trees: `skills.test.ts`, `autolearn-discovery.test.ts`, `capability/rule-agents.test.ts`, `discovery/builtin-rules-md.test.ts`, `discovery/claude-md.test.ts`, `discovery/custom-context-files.test.ts`, `discovery/disabled-extensions.test.ts` (first case), `discovery/helpers.test.ts`, `skillshare/discovery.test.ts`, `discovery/agents-monorepo-skills.test.ts`, `discovery/at-imports.test.ts`. Ported as Blood tests: `discovery/agent-fields.test.ts`, `skill-prompt-message.test.ts` and `parseSkillInvocation` of `skills.test.ts`.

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
