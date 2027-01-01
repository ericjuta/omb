# Parity with omp 19.8.11 (6259f67)

Sources: `packages/coding-agent/src/discovery`, `src/extensibility` (`skills.ts`, `skill-descriptions.ts`, `slash-commands.ts`, `plugins`, and the data of `inventory`), `src/skillshare/manifest.ts` (reading only) and `parseModelInstructionFile` of `src/session/model-instructions.ts`.

## How it was compared

`oracle/discovery.ts` runs omp's own code over directory trees and records what it finds. `discovery_tests.blood` builds the same trees and compares items, their order, contents, shadowed items, warnings and providers. Warnings are compared as a set, because omp's order depends on which file is read first. All 489 trees agree:

| Recording | Trees | What |
|---|---|---|
| `discovery.jsonl` | 58 of omp's tests, 160 random | context files, rules, skills, `loadSkills`, imports, `loadFilesFromDir` |
| `kinds.jsonl` | 39 of omp's tests or made for this, 90 random | commands, prompts, instructions, hooks, tools, settings, system prompts, model instructions, MCP servers, SSH hosts, extension modules |
| `plugins.jsonl` | 75 of omp's tests or made for this, 65 random | plugin registries, `--plugin-dir`, `--extension`, extension packages, npm plugins, Claude Code's plugins, Agent Plugins |
| `commands.jsonl` | 2 made for this | commands that are files, with their arguments filled in; headers of tools and previews of commands |

Two other recorders run sequences of commands and compare each result, each error, and all files with their modes at the end:

| Recording | Sequences | What |
|---|---|---|
| `marketplace.jsonl` (`oracle/marketplace.ts`) | 45, 50 random | marketplaces, plugins from them, upgrades, and about 1,400 comparisons of versions |
| `plugin_manager.jsonl` (`oracle/plugin_manager.ts`) | 25 | npm packages, repositories, linked directories, settings, `doctor`, and about 780 addresses |

Git, Bun and the network are stand-ins in both, so nothing here has installed a package from npm. `plugin_pipeline_tests.blood` runs the real Git on local repositories, and other tests a script in the place of Bun.

omb changes plugins in its own way, so these two recordings are compared without what differs in every sequence: the `+omb.<digest>` in the names of copies, omb's own files, the order of members and lists, Bun's `bun.lock` and the log of its arguments, an empty `node_modules` or `package.json`, and advice at the end of messages. A package is a link to its copy here, and what is in the copy is compared. The user of the tests says yes to every question. What is still not the same on purpose stands in tables at the head of `marketplace_tests.blood` and `plugin_manager_tests.blood`:

| Sequence | What is not compared | Why |
|---|---|---|
| `old catalogs` | all | omp refreshes catalogs by itself; omb does not |
| `broken marketplaces.json` 0 to 4, `broken installed_plugins.json` 0 to 2, `omp-plugins.lock.json` 0 to 2 | all after the first error | a broken file stops omb and stays as it is, which is checked. omp takes it for empty |
| `plugins from Git` | two operations and the files at the end | one plugin has a link to `/`, which omb refuses |
| `a package changes its name` | the files at the end | user and project share one directory in omp; here each content has its own |
| `another project uses the cache` | the files at the end | the list of projects is broken, so omb deletes no copy |
| npm: `an update of a repository that fails` | all | it is about `bun update` and `bun pm cache`, which omb does not use |
| npm: `package.json` 2 and 4, `omp-plugins.lock.json` 0 and 1 | all after the first error | as above |
| npm: `omp-plugins.lock.json 3` | the files at the end | omb keeps a member that it does not know |
| npm: `life of a package`, operation 29 | the answer | uninstalling what is not installed is an error |
| npm: `dry runs and bad names` | words of errors, and four specifiers | omb takes repositories and versions with characters that omp refuses for the sake of a shell, and `../x` is a folder. What is good is tested in `plugin_sources_tests.blood` |
| npm: `failures leave all as before`, `a first install that fails` | an answer each, and a version in `package.json` | omb has written nothing when an install fails. omp leaves an empty `package.json`, or the version of the update that failed |
| npm: `repositories` | three answers and the files at the end | an address with a login is refused; Git's words instead of Bun's; a repository does not take the place of another one whose package has the same name |
| npm: `entries that are there twice` | an answer and the files at the end | `npm:one@1.0.0` works. omp removes an entry `one@0.5.0` for the same package; omb leaves it, and does not list it |
| npm: `project before user` | an answer | the user's package counts before the project's |
| npm: `doctor`, `doctor and marketplaces` | four answers and the files at the end | `--fix` fetches nothing, and restores a link only to files that the user has approved |

The recorder sorts directory listings, since omp takes the order of the file system for hooks and packages of tools. Hashes in the names of data directories are left out of the comparison, because they depend on the machine's paths; a test of its own checks one.

The oracle needs a copy of omp with its packages installed. Start it with `scripts/offline`, as its first lines say; it stops when HOME is not in its scratch directory. `OMB_DISCOVERY_CASES` names another recording for the test.

## Missing

- The parts of `inventory` that belong to the screen or to a running session, and the guard that keeps extension modules from ending the program (`extensibility/utils.ts`), which the host needs in JavaScript.
- The small model for routing hints (`createSkillDescriptionCompressor`) is chosen in `omb_ca_eval`, `hints`, and asked about the namespaces of MCP servers only, not about skills.
- The bundled `/init` belongs to the package for agents; `load_file_commands` takes it as an argument.
- `skill://` addresses belong to the package for internal addresses.
- `cleanOrphanedCache`, which nothing in omp calls.

## Differences

| Where | omp | here |
|---|---|---|
| `OMP_UNTRUSTED_PROJECT=1` | no items and no plugins of the project; relative paths of `extensions`, `--extension` and `skills.customDirectories` start in the agent directory | the same, and its `plugin-overrides.json` does not count either. Nothing can be installed for the project then |
| Files over 32 MiB | read, or out of memory | left out, with a warning in the log |
| Context files and a `SYSTEM.md` that are there and cannot be read | left out in silence | left out, with a warning in the result; the replay of omp's trees skips it |
| Imports | 256 files of any size | also 64 MiB of text in all |
| Names that are not UTF-8 | listed with replacement characters | left out |
| WSL | asks `cmd.exe` and `wslpath` for the Windows home | uses `USERPROFILE` only |
| ovnfs checkouts | found by itself | the program looks once and provides `PrimaryCheckout.Known` |
| Skillshare | an unreadable marker or bad version stops the provider | a warning, the other skills load |
| Invalid JSON in `skills.lock.json` | JavaScriptCore's wording | our parser's |
| `$&` in the path of a plugin | replaced by JavaScript's `replaceAll` | taken as it is |
| `Include` in SSH files | `**` goes into directories; no limit | `*` within one directory; 4,096 files |
| Members of the wrong type, as `"command": 5` | passed on | taken as missing |
| A `sha` or `ref` in a marketplace catalog that is no text | a number, a list or an object fails in the native clone call, in its words | refused by name before anything is fetched, `null` too |
| `${NAME}` and the like in `env` and `headers` of an MCP server | marks which values were filled in only in `env` of Claude Code's plugins | marks which values were filled in, in all files |
| A name in front matter that is no text | stays a number or list | written out |
| Order of hooks and packages of tools | that of the file system | sorted by name |
| A plugin registry with `null` as an entry | no provider of plugins works | a warning, the others load |
| `null` in `plugin-overrides.json` | npm plugins are not loaded | taken as missing, with a warning |
| A feature's entries as one text | one entry for each character | none |
| Extensions of one session | an async scope around its start | `LoadOptions.extension_roots` |
| Installing, updating, linking, turning on something with code, adding a marketplace | done at once | a question first, which says what the plugin brings and what is new; without a yes nothing changes and nothing of it runs. Nothing is asked again for the same files from the same place |
| Where nobody can be asked | the same | no plugin changes at all, and nothing is fetched |
| Extensions of a new plugin | tried in their final place, only for npm packages | tried after the yes in a copy that nothing uses yet, also for plugins of marketplaces and linked directories, since one that does not load stops omb. When a plugin changes its own files meanwhile, it is neither installed nor turned on, because the approval is for other files. A linked directory may change |
| `marketplace.autoUpdate` | refreshes old catalogs at the start; `auto` installs updates | `updates_to_tell` reads the catalogs that are there. `auto` means `notify` |
| A repository whose package calls itself like an installed plugin | takes its place, with its settings | refused, unless the plugin came from the same repository |
| Installing a plugin or feature again that is off | turned on | a question, also for files that were approved before. An upgrade leaves it off |
| A state without `enabled`, or with `null` there | off for a session; installing it again from a marketplace turns it on | off; installing it again leaves it off |
| Installing a plugin of a marketplace again that is off in one of `omp-plugins.lock.json` and `installed_plugins.json` alone | with the first alone, its servers, hooks and skills stay on; with the second alone, its extensions stop without a word | all of it is off and none of its code is tried. That is a question also when the files are the same, and it names what runs now and will stop |
| A registry that variables or settings choose | used without a word | used, and the question and the receipt name its server, with the number that Bun gives to its whole address. Another one than before is new. When Bun leaves no sign of the registry, as with its cache turned off in `bunfig.toml`, the question says that omb cannot tell, each time |
| A version that is no version | shown as it is | `unknown` in the question |
| A tag that names another commit than before | no word | the question says that it has moved |
| Repositories and npm packages | Bun puts them into `node_modules`, and `bun.lock` pins them | omb clones repositories itself, and `node_modules/<package>` is a link to a checked copy in the cache; the receipt has the commit. omb leaves `bun.lock` alone. When omp runs Bun there afterwards, Bun keeps the link, or with a newer version in the registry puts a directory of its own in its place, which omb then shows as not checked; the copy stays as it is (seen with Bun 1.5.0) |
| Links that lead out of a plugin, and its `.git` | copied | refused, and left out |
| Uninstalling a plugin | removes the directory that the registry names, wherever it is | deletes a copy that lies directly in the plugin cache, by its real path, when nothing uses it. Any other directory stays |
| Uninstalling an npm package | runs `bun uninstall` | removes the link and the records. Packages that Bun has put beside it for omp stay until omp runs Bun |
| Uninstalling an npm package that is not there | done | an error |
| Replacing an installed plugin | the old directory goes aside and comes back after a failure | the new one gets a directory of its own, and the old one goes when all is done |
| `node_modules` that is a link out of the plugin directory | written through | refused |
| A marketplace that calls itself like one of Anthropic's own | added | refused, unless it comes from `github.com/anthropics` or from a directory that the user has typed. For other names that sound official the question says that the marketplace has chosen its name |
| `PluginManager.plugin` when user and project have a package of one name | the project's | the user's, on or off |
| Pipes, sockets and devices in a plugin | copying a pipe fails, some others are copied | refused |
| A project that names a plugin with the id of one of the user's | the project's hides the user's, even when its directory is not there, and counts when the user's is off | the user's stays, on or off; the project's is left out with a warning, and marked in the list of installed plugins |
| A package in the `node_modules` of a project's `.omp/plugins` | replaces the user's of the same name; can link to any directory | never replaces one, on or off; it must lie in the project or be a plugin that counts. Any other is left out, with a warning in the log |
| `installPath` in the registry of a project | any directory | one in the project, or the copy of just this plugin in the user's cache, both compared without links. Any other is left out with a warning, and is not found as a package either |
| `.omp` or `.omp/plugins` of a project that is a link | read and written behind the link | the project has no plugins and gets none, with a warning |
| `.lsp.json` and `.dap.json` from a catalog | written after the new copy is in its place | written before the question, so that it has them |
| `doctor` | looks at versions and links | also says whether the files are those that the user has approved, or "not checked by omb" |
| `doctor --fix` | runs Bun for missing packages, wherever a registry says | runs nothing and fetches nothing: it forgets states and features that are gone, and restores links to approved copies. For the rest it names the command |
| `omp-plugins.lock.json` | read once for each manager | read for every change, so changes of another program stay |
| A package specifier that starts with `-` | passed to Bun, which takes it for an option | refused |
| Addresses of marketplaces and of plugins in a catalog | also `http://`, `git://`, folders of this machine and helper programs of Git (`ext::`) | `https://`, `ssh://` and `git@host:path`; a folder only when the user types it as a marketplace |
| Addresses with `.` or `..` as a part of the path, also as `%2e` | taken; whoever fetches takes these parts out first, so the address says another place | refused |
| Addresses with a login, a query or a `#` part, and archives | fetched; the address of a marketplace is stored with its login | refused before anything is fetched, and the message leaves the login out. This also goes for a marketplace that omp has stored |
| A catalog whose server redirects | followed anywhere | only to `https://`, without a login |
| `name@word` when no marketplace is called `word` (`classify_install_target`) | the npm package `name` with the tag `word`, which anybody can publish | an error; `npm:name@word` means the package. Versions and usual tags such as `latest` still mean npm |
| `name@latest` or `name@2.0` when a marketplace is called so | the npm package | an error, because it can be both |
| The packages of a plugin (`add_plugin_packages`) | Bun works in the plugin's folder with all variables, so the plugin's `.npmrc`, `bunfig.toml`, `.env`, `bun.lock` and `overrides` count | Bun works in a folder of omb's own with a `package.json` that omb wrote, without omb's keys. Nothing of the plugin but names and versions counts |
| Dependencies of a plugin from repositories, archives, addresses and folders | fetched | refused by name before Bun starts |
| The same in a package that a plugin needs | fetched | refused, but only after Bun has fetched them: which packages another one needs is known only then. So such a package can have Bun send a request to any address, also in the user's own network, and unpack what comes. Nothing of it runs and nothing is installed, and the error says so |
| A plugin that brings a `node_modules` | Bun fetches what is missing | kept when all that it needs is there, refused when only a part is |
| `peerDependencies` of a plugin itself | fetched along with others | left out, since they are for its host; those of its packages are fetched |
| Scripts of an npm plugin and its packages | those on Bun's own list run | none run |
| Linking a directory that holds the plugin directory | done | refused |
| A name that npm does not allow, as in `omp plugin uninstall a@1` | Bun runs first | refused at once |
| Order of plugins in `Kept settings; cannot verify runtime names for ..` | that in which files were read | sorted |
| Errors about broken `package.json` files | the words of a JavaScript engine | the path and that it cannot be parsed; the replay only checks that both fail |
| Members of `marketplaces.json` that omp does not know | in the list too | they stay in the file, but are not in the list |
| Routing hints | one lock for each hint; the database stays open | one lock for four hints; the database is opened for each call |
| Routing hints at the end of a session | up to four seconds for answers under way | the session's signal ends them |

The replay of omp's trees knows the differences for projects: 28 of the random trees have the plugins of the project inside of it, three of them lose the user's entry of the same id, and "a project's plugin hides the user's" is skipped. `project_plugins_tests.blood` has omb's own rules.

Six files are omb's own and have nothing in omp to compare with: `plugin_pipeline.blood` is the way in which every plugin changes, `plugin_consent.blood` the question, `plugin_tree.blood` checks and copies files and gives them one digest, `plugin_powers.blood` says what a plugin brings, `plugin_bun.blood` fetches packages from npm, and `plugin_store.blood` writes what is installed. No command reaches them yet. A plugin's `.dap.json` is not listed, as omb reads none; whoever ports debug adapters of plugins adds them there.

What Bun does was looked at with Bun 1.5.0 and a registry on this machine, without a network: it writes no `bun.lock` with `--production`; it fetches an archive that a package deeper down names, and says so only in its lock file; it works in a folder further up when a `package.json` there has a list of `workspaces` that fits, looks no further than the first list, and with a `--cache-dir` writes nothing into the home directory. In the lock file it leaves out the address of an archive that begins with `https://registry.npmjs.org/`, also when another registry has named it. Its copy in the cache is called `good@1.0.0@@@1` when it has asked npm's registry, and else `good@1.0.0@@<host>__<hash>@@@1`, with a hash of the address without its login. Of a host with more than 32 characters only the first 12 are there. Packages that come inside of another one have no copy. The tests here use a script in the place of Bun.

What `plugin_store.blood` does in another way than omp, which writes the same files:

| Where | omp | the store |
|---|---|---|
| Two programs that change plugins | the last one to write a file wins | one omb at a time, by a lock on `omb-plugins.lock`. omp knows no lock, so single records are changed, and a file that omp has written since it was read is read again |
| A record that another program has changed since it was read | overwritten | the change is refused, and nothing of it stays |
| Ending in the middle of a change | some files have the new values, others the old ones | `omb-journal.json` has the old values, and the next change of plugins puts them back. A file that was not there before can stay, with nothing in it |
| A state file that is broken, empty, no UTF-8 or a link | counts as empty, or is replaced | an error that names it; the file stays as it is |
| The directory of a new version | `<marketplace>___<plugin>___<version>`, replaced when it is there | `+omb.<digest>` comes after that, and no directory is ever replaced |
| Deleting an old version | when no registry has the same text as its path | when no registry and no link leads to it, by real paths, and only directly in the plugin cache |
| Addresses with a name, password, token or query | written to `package.json` and `marketplaces.json` | refused |
| What was approved | not recorded | `omb-receipts.json` beside the user's registry, for the user alone |

The tests stop a change after every single step that writes to the disk, and undoing it too. That files are on the disk after a loss of power is tested only by the order of the calls. File systems that cannot exchange two files in one step, such as NFS, leave a moment in which a write of omp can be lost.

MCP servers of plugins in Claude Code's format, on purpose: `${CLAUDE_PLUGIN_ROOT}` and `${OMP_PLUGIN_ROOT}` are filled in in the address, the headers and the login too, as in omp's own plugins. omp fills those in without them. A server that is the same as one of omp's own plugins with that is left out as a duplicate.

MCP servers of `opencode.json`, on purpose: `{env:NAME}` and `{file:path}` are filled in only within the texts of an entry. OpenCode and omp fill in the whole file before they read it, so a reference in a name or a comment, or a value with a quote in it, could turn an entry into another one than the user has allowed. A file that is JSON only after it was filled in names no servers here.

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
| dashboard states and package modules (5 in `disabled-extensions.test.ts`) | needs the screen's list of extensions |
| tools of an agent without a list | needs the tool registry |
| a masked body (`skill-prompt-message.test.ts`) | needs the secret store; the code path has no test here |
| `parseFrontmatter` (3) | tested in `omb_utils` |
| dashboard's view of commands (2 in `opencode-claude-commands.test.ts`) | needs the screen's list of extensions |
| `ssh.json` before `~/.ssh/config` | the recording would depend on the machine's `/etc/ssh`; the shared rule for shadowing is tested |
| one warning for callers at the same time (`claude-plugins.test.ts`) | two scans that start together may both read, and both warn |
| `loadSkillPromptBody` in a plugin | the body is already substituted when the skill is loaded |
| `substitute-plugin-root.test.ts` | the function works on single texts here; the recorded trees cover it |
| `git-url.test.ts`, `plugin-install-git.test.ts`, `plugin-install-npm-dedupe.test.ts`, `plugin-install-validation.test.ts`, `plugin-doctor-version-drift.test.ts`, `marketplace/{cache,fetcher,manager,registry,source-resolver}.test.ts`, `slash-command-argument-hint.test.ts`, `skill-description-full.test.ts` | ported: as recorded sequences or in `plugin_safety_tests.blood`, `skill_refresh_tests.blood` and `routing_hints_tests.blood`, except the next lines |
| Bun's cache of repositories, backups and putting them back (`plugin-install-git`, `plugin-install-validation`, `marketplace/cache`) | omb clones repositories itself and never replaces a directory; `plugin_pipeline_tests.blood` stops an update after each step instead |
| pipes that fill up while Bun runs, simultaneous clones, no file left by a failed clone | tested in `omb_vcs`, which runs the programs |
| commands of `omp plugin` (`plugin-install-local`, `plugin-config*`, `plugin-dry-run`, `plugin-uninstall-dry-run`, `plugin-upgrade-multiple`, `plugin-command`, `slash-commands/plugins`, `marketplace/{cli,slash-install-parser}`) | need the command line; what they call is compared above. `classifyInstallTarget` of `marketplace/cli.test.ts` is ported in `plugin_sources_tests.blood`, but for the case in which an unknown marketplace means npm |
| `skill-url-plugin-upgrade.test.ts` through sessions, `skill://` and RPC (most of its 24 cases) | need these; the search for a replaced skill is tested here |
| `skill-descriptions-xdg.test.ts`: choice of the model (5), activity row (2), cost gate, end of a session with answers under way | belong to the session and its `HintModel` |
