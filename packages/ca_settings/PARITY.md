# Parity with upstream `packages/coding-agent`, slice C2

The settings, their checks and the fixtures are those of omp 19.9.1, recorded with Bun 1.5.0.

## What is here

| Upstream | Here | Checked by |
|---|---|---|
| all `*/settings.ts`, `config/all-settings.ts`, `config/registry.ts` (definitions), `config/setup-version.ts`, `config/status-line-schema.ts`, `config/motion-presets.ts` | `tables/`, `keys`, `choices`, `cfg`, `setting` (generated) | `fixtures/settings.json`: each definition, default and choice |
| checks and parsing in `registry.ts`, `config/account-pools.ts` (validation), `agent-spotlight.ts`, `cache-retention.ts`, `compaction-threshold.ts`, `frame-rate.ts`, `spinner-interval.ts` | `checks`, `compaction_threshold` | `fixtures/checks.jsonl`: each setting with the same values and texts |
| `config/settings.ts` | `instance`, `layers`, `store`, `load`, `save`, `migrations`, `kind_roles`, `theme_shade`, `project_source`, `config_overlays`, `yaml_file` | `fixtures/store.jsonl`: scenarios replayed step by step; `fixtures/migrations.jsonl`; `store_live_tests` |
| `config/yaml-reconcile.ts` and the parts of the npm package `yaml` it uses | `yaml/` | `fixtures/yaml_edits.json` |
| `utils/atomic-file.ts`, `utils/config-file-sources.ts`, `utils/model-patterns.ts` | `atomic_file`, `load`, `model_patterns` | the store's fixture, `fixtures/small.jsonl` |
| `session/agent-storage.ts` | `agent_storage` | `agent_storage_tests`, `fixtures/agent_db_schema.txt` |
| `config/keybindings/*` | `keybindings/` | `keymap_tests`, `fixtures/small.jsonl` |
| `config.ts`, `config/claude-paths.ts` | `config_dirs` | `small_tests` |
| `config/config-file.ts`, `resolve-config-value.ts`, `prompt-templates.ts`, `provider-endpoint-type.ts`, `closest-value.ts`, `service-tier.ts`, `inline-tool-descriptors-mode.ts`, `auxiliary-model-policy.ts`, `model-settings.ts` | `config_file`, `config_values`, `prompt_templates`, `endpoint_type`, `closest_value`, `service_tier`, `derived` | `small_tests`, `service_tier_tests`, `fixtures/small.jsonl` |
| `config/settings-defs.ts`, `settings-ui.ts` | `settings_panel` | `small_tests` |
| `utils/command-args.ts` | `command_args`; it belongs to the utilities slice, and is here because prompt templates need it | `fixtures/small.jsonl` |

## Not here yet

- `ui/keys/hints.ts` and `ui/theme/service.ts`: they need `omb_tui`.
- `SessionAccountPoolScope` of `account-pools.ts`: it needs the model registry and the credential store.
- Credentials in `agent.db`. `AgentStorage` asks the service `AgentCredentials`, whose layer `Absent` has none. `omb_ca_cli` has one that copies logins out of a damaged file; it lists none.
- The `yield_schema` filter of prompts, which is for the tool contracts.
- Choices that upstream fills while running (themes, composer shapes) are marked `.Runtime`. The interface supplies them.

## Behaviour that differs

- **Settings of omb's own:** `lsp.projectServers` (`packages/ca_lsp/PARITY.md`), `tui.native` (`packages/ca_tui/PARITY.md`), `bash.engine` and `bash.trackChanges` (`packages/ca_exec/PARITY.md`). They count only when the user has set them, never from a project. omp ignores them. `irc.showMessages` (`packages/ca_tui/PARITY.md`) is also one of omb's own; a project may set it, since it only shows or hides lines.
- **`features.yieldToAsk` is off by default**, where omp has `auto`: each look at how a turn ended is a request that nobody asked for. Only the user's own settings turn it on.
- **`read.transcripts`** is also a setting of omb's own, and off: without it `read` refuses `:transcript`, which sends a recording to a model in one more request. omp has no such switch. A project can turn it off, but not on.
- **`read.nativeVideo`** is a setting of omb's own too, and off: a model that takes videos gets a grid of pictures, where omp 19.9.1 always sends it the video. A video costs about 300 tokens for each second in every later request. A project can turn it off, but not on.
- **`btw.ternActions` is off by default**, where omp has it on, and a project cannot turn it on: other blocks of Tern can show anything, and what a side question reads of them goes to a provider.
- **`composer.predictions` is off by default**, where omp has it on, and a project cannot turn it on: after each turn it sends one more request over the whole conversation. `/settings` shows it as off, also when only a project says `true`.
- **What was turned off stays off.** 19.9 took out `generate_image.enabled` and `speechgen.enabled`; `media.enabled`, on by default, has their place. A file that turned one of them off has `media.enabled: false` in omb, unless it sets that itself. The old keys stay in the file, the rest of it counts, and the program names them once a year for each file (`removed_settings.blood`). omp forgets the old keys without a word, and media is on.
- **`OMP_UNTRUSTED_PROJECT=1`** leaves out what the project configures, here its settings, prompts, agents and the files of `config_dirs`, and starts relative paths of `--config` and `PI_CONFIG_FILES` in the agent directory, as in omp. The program makes the paths of `--config`, `--extension`, `--hook`, `--skill` and `--plugin-dir` whole in the same way before anything reads them. All items of a project that `load_capability_with` finds go too: context files, rules, skills, commands, hooks, tools, MCP servers, SSH hosts. The readers that look at the project by themselves are closed one by one and named in the `PARITY.md` of `ca_discovery`, `ca_secrets`, `ca_mcp`, `ca_exec`, `ca_builder`, `ca_memory` and `ca_lsp`. In four places omb leaves out more than omp: the `.envrc`, keys in the project's `.env`, `plugin-overrides.json`, and the `AGENTS.md` files that the tree of the workspace names. Open, as in omp: `eval` takes the Python of a virtual environment in the project, and a tool reads any file of the project that the model asks for. The secrets of the project's `.env` stay hidden, and so do those that a conversation has from a project that it has left.
- **The new order of `compaction.methodOrder`**, `handoff` before `snapcompact`, counts for whoever has not set one, as in omp. omp tells of a changed default only for `steeringTarget` (`config/default-changes.ts`), which omb leaves at `steer`, so that notice is not here.
- **A project cannot make tool calls out of text.** `tools.textToolCalls: true` and a form in `tools.format` count only from the user, because a call that the model repeats from a file could run. A project can turn both off. omp takes them from a project too.
- **A project cannot take back what the user has turned off.** A project's `disabledProviders` and `disabledExtensions` are added to the user's. A setting counts as the project's only where the project's file gives it a value that the setting takes; otherwise the user's stays, and the log names a value that does not fit. In omp a project can replace the list and clear a setting, and a value that does not fit gives the default.
- **A project cannot take away what the user hides from recordings.** Its `stream.redactPatterns` are added to the user's (`screen_redactions`); in omp they replace them.
- **A project may loosen the user's rules only after a yes** (`project_rules.blood`). The rules are those that no file can loosen while omb runs, see below, compared with what the user's own file and the defaults say. A project makes them stricter at once: its `deny` counts, also when an `allow` beside it does not. What would loosen one counts after the user has allowed just that value for that folder; the yes is kept in `project-trust.json` in the user's directory, and another value is a new question. Judged is what the setting's reader gets in the session's folder, not what is written; what omb cannot tell is asked about. A stricter rule of the project that was in force stays when its file changes while omb runs, and the next start asks. Until then, after a no and in a run with `-p`, the user's own value counts. A yes counts at once and for the agents of the session too. `--config` and the command line are the user's and stand above. In omp a project's file sets all of this unasked. The default mode is `yolo`, as in omp, so who has set nothing is not asked about it.
- **Changes are sent, not called.** `subscribe` sends to a channel. Upstream calls listeners once per tick, and process-wide effects synchronously. A subscriber here applies the change when it reads the channel, and may get several changes of one setting; it then reads the value as it is now.
- **No scope by context.** Upstream's `withActiveSettings` finds the settings of the running session by async context. Callers here pass a `Scope`; `SettingsStore.find` looks one up by directory.
- **No cached combinations.** `combine` and `map` keep a computed value until an input changes. The functions of `derived` compute anew.
- **No mirror for workers.** Threads share the store.
- **A held grant authority is brought up to date** by the next call of `grant_authority` on its scope. Upstream returns a new view and leaves the old one as it was.
- **The log and the errors about a settings file have none of its values**, because a key or token may stand where it does not belong. omp logs the value it ignores or keeps, unknown entries of lists and the value that fails a check, and names tags, anchors and keys of a file that it cannot edit in place. omb gives the setting with the type found, what a schema expected, or the kind of error with its line and column. Paths in a map, such as the name of an agent, are still named. An error for a value that the user sets in omb quotes it, as in omp.
- **A file cannot loosen the agent's rules while omb runs** (`rule_guard.blood`, after `SettingsStore.guard_rules`). omp takes over every change of a settings file at once, so a model that may write files without being asked, as in the mode `write`, can turn its own approvals off in the middle of a session. In omb such a change counts from the next start; one that makes a rule stricter counts at once, and so does everything the user sets in omb. This holds for the user's file, the project's and those of `--config`, also when a save takes over what others wrote, and when a change in omb joins the `--config` files again. When omb goes to another folder, the rules are those of a start there: what the new project's files say counts, looser only with the user's yes, and nothing of the old project is left; what the user's file and `--config` were held to stays. So only a command of the user may change the folder, never the model. Settings that are made for another folder during a session (`clone_for_cwd`) are guarded like those they come from. The rules are `tools.approvalMode`, `tools.approval`, `tools.approvalKeys`, `tools.restrictedFolders`, `toolInterceptor.*`, `bash.enabled`, `bash.gitGuard`, `bash.allowCompoundCommands`, `bash.patterns`, `bash.allowedEnvVars`, `bashInterceptor.*`, `launch.enabled`, `session.maxCost`, `secrets.enabled`, `workspace.additionalDirectories`, `shellPath`, `eval.py`, `eval.js`, `goal.enabled`, `goal.continuationModes`, `loop.mode`, `ovnfs.path`, `models.offline`, `models.noJudge` and the addresses that get the user's words, files or logins, such as `searxng.endpoint`. The switches for MCP servers are not among them: there a change counts at once, as in omp. The log names what was held; `SettingsStore.held_rules` gives their keys to the screen.
- **What a project may start is remembered** (`project_trust.blood`, `project-trust.json`). omp runs a project's extensions, MCP servers, language servers and `.envrc` unasked.
- **Work in the background needs `with_settings_background`.** Upstream uses timers and an exit hook. Here the layer saves when it closes.
- `agent.db` that another process replaced is noticed by comparing the file before each use. Upstream shares a list of callbacks between its stores for that.
- A group such as `theme` that holds a text in the file is replaced on a save where upstream throws a `TypeError`.
- Saving a file with YAML directives or tags is refused with an error, rather than losing them.
- The words of a syntax error are this parser's, after the same start.
- Files are created with their final mode, not changed afterwards.
- Custom themes are read for their shade only, without checking them against the theme's schema.
- `glob_match` follows `Bun.Glob`. Bun gives up on some patterns with a brace or class next to a `**` inside a name, such as `{a,b*,}**/[^a]*` on `/*gpt//gpt`; the match is found here. 8 of 12,000 random pairs differ for this reason.
- Settings are checked in the order of the settings panel; upstream checks them in the order its modules happen to load. With two bad values, another one can be named.
- A description cut at 60 UTF-16 units inside a surrogate pair loses the half that upstream keeps.
- Branches for Windows are left out.

## Upstream's tests

Tests replayed from upstream's behaviour keep their name in `oracle/store.ts`. Counts are of `it` and `test` in the source.

| File | Tests | Ported | Left out |
|---|---|---|---|
| `settings-manager` | 54 | 46 | Windows' `EPERM`; two that change a link while it is walked, by a mock of `readlink`; changing a default through a returned object, which are copies here; a listener that throws; provider limits on a live stream (session slice); two about warnings of other providers' project files, which come with discovery |
| `config/settings-registry` | 18 | 16 | cached combinations; an effect registered inside an effect |
| `config/settings-reload` | 9 | 9 | |
| `config/settings-entry-writes`, `config/settings-yaml-comments`, `settings-group-shadowing` | 13 | 13 | |
| `settings-reload-cwd` | 17 | 17 | |
| `settings-live-routing` | 6 | 6 | without model selection and account health, whose inputs are checked instead |
| `service-tier-migration`, `config/account-pools` | 10 | 10 | |
| `config/cache-retention` | 5 | 4 | reading a session file |
| `config/compaction-threshold` | 11 | 6 | five about compaction itself and the model hub |
| `config/keybindings`, `keybindings-widget-keymap`, `config/space-hold` | 22 | 22 | key events are given by id |
| `config/provider-endpoint-type`, `inline-tool-descriptors-mode`, `discovery/pi-config-dir`, `config/config-file`, `config/settings-option-conditions`, `config-value-fd-inheritance`, `model-config-live-headers` | 17 | 17 | |
| `config/settings-panel-clear` | 3 | 2 | without the window; the third, about an override of the session, is in `omb_ca_settings_view` |
| `modes/components/settings-layout` | 4 | 3 | the rendered menu |
| `config-cli-credentials` | 4 | 1 | the `config` command |
| `prompt-templates` | 54 | 43 | the prompt of subagents, and slash commands, which use the same `render_arg_template` |
| `agent-storage-model-perf` | 11 | 10 | samples of a subagent |
| `agent-storage-sqlite-compat` | 9 | 9 | without the memory store |
| `agent-storage-quarantine-salvage` | 6 | 3 | three about the credential store |
| `storage-errors`, `storage-exit-lifecycle` | - | 2 | the agent store's own; the others are for history and credentials |

The other test files that the plan lists for this slice only read or set a setting while they test something else: the session, the interactive mode, the ACP server, the SDK, tools and the status line. They belong with those.
