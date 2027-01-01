# Parity of omb_ca_cli

Port of `cli/args.ts`, `cli/flag-tables.ts`, `cli/initial-message.ts`, `cli/startup-cwd.ts` and the parts of `main.ts` and `cli/file-processor.ts` that print mode needs.

## Session launch

`main.ts` sets the two environment flags and overrides the thinking display setting. `sdk.ts` normalizes the agent name for rule selection. `program.blood` applies these choices before building tools and prompts. The name does not replace the agent ID. `--no-rules` still disables rule discovery.

- `--no-title` reaches the approved-plan name in `plan_host.blood`. omb has no background title model or prewarming to suppress.
- The extension host does not pass the SDK's full agent identity to extensions. The rule name is not a substitute for that interface.
- The automatic restrictions for RPC, RPC UI and ACP in `main.ts` need those modes first. They remain errors, not aliases for print mode.
- `--untrusted-project` (19.9.1) does what the variable `OMP_UNTRUSTED_PROJECT=1` does, for this run and all that it starts: see `ca_settings/PARITY.md`. It can only take trust away: `--untrusted-project=false` does so too, and a variable with `1` stays as it is. Before a command of omb (`omb --untrusted-project grep`) it is refused as in omp, and omb names the variable, which all commands obey. Relative paths of `--config`, `--extension`, `--hook`, `--skill` and `--plugin-dir` start in the agent directory then, and there are no language servers.
- `--yolo` is the session's value of `tools.approvalMode` and nothing beside it. A mode that the user saves in `/settings` counts for the next call, also in running agents, and `/restart` does not bring the flag back. The same goes for `--max-cost`. `--approval-mode` wins over `--yolo`.

## Refused by name, status 2

- Every flag in `MISSING_FLAGS`, the modes `rpc`, `rpc-ui` and `acp`, `--resume` without an id in a print run, and every tool in `omb_ca_builder.MISSING_TOOL_NAMES`.
- What serves the making of omp, with a text that says it is not planned: the commands `debug`, `dry-balance`, `gallery`, `predict`, `render`, `if-bench`, `wm-bench` and `size-bench`, the slash commands `/debug` and `/perf`, and the flags `--smoke-test` and `--prepaint`. `--prepaint off` is taken without a word, because omb draws nothing before it has started. A value of `--prepaint` that omp does not know is refused the same way.
- **Stricter on purpose:** every prompt on the command line that begins with a built-in slash command, whether omb has it or not, and `/skill:..`. omp with `-p` obeys `/compact`, `/handoff`, `/retry` and `/mcp reauth`, and sends all others to the model as text, which costs money. The names are those of the screen (`packages/ca_tui/commands.blood`), and as there they come before a command file of the user with the same name, and end at a colon. That counts also for the first prompt of a session with a screen. What stdin or `@file` brings is text, as in omp. For `/add-dir`, `/remove-dir`, `/dirs`, `/move` and `/cd`, `--add-dir` and `--cwd` do the same.
- A command file of the user goes to the model as it was typed in a run with `-p`, where omp puts in its text.
- Sound and films as `@file` (status 1). A picture on stdin too; omp makes a text of its bytes. A picture as `@file` goes along as in omp, but up to 20 MB, as on the screen (omp: 25 MB), and a broken one is an error, because every later request of the session would fail.
- A file that is no text, no picture and no document as `@file` (status 1). omp puts its bytes into the prompt as text. Documents (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.epub`) become text as in omp; one that cannot be read is named on stderr too.
- An auth broker (`auth.broker.url`).
- Extensions and hooks that may be there to forbid or hide something and use something omb does not have yet (`packages/ca_exthost/PARITY.md` says which these are), with status 1, the file and what it uses. Others that do so are left out, with a warning on stderr that names both. `--no-extension <name or path>` leaves one out and says so on stderr; omb does not start when that fits none or several. `--no-extensions` leaves out all of them, and so does `--no-tools`, as in omp, with a line for each. omp has only the latter; its setting `disabledExtensions` works in omb too, but omp obeys the same file.
- After the first session extensions that do not start no longer end omb: `packages/ca_exthost/PARITY.md`, "Extensions that do not start in a later session".
- A command of an extension goes to the model as text, where omp runs it, in a prompt of `-p`, in the first prompt on the command line, and when you send it before omb has read the list of commands.


## Faster answers cost more

**`tier.openai: priority` now costs more.** Until b9, omb ignored the settings `tier.openai`, `tier.anthropic`, `tier.google` and `tier.devin`, and refused `--service-tier`. Now they count, as in omp: with `priority` or `ultrafast` in one of them, omb asks that provider for faster answers for each request of the conversation, and the provider charges more for them. Whoever has such a setting from omp pays more with omb from this version on, without having changed anything. While it is so, the status line has a mark beside the model.

- To pay the usual price: `/fast off` for this session, or `tier.openai: none` in the settings.
- A session that goes on keeps the choice that was made in it, also when the settings say something else.
- Agents take the same speed as the session, unless `tier.subagent` or `task.agentServiceTierOverrides` says otherwise.
- The level `auto` (`/effort auto`, `defaultThinkingLevel: auto`) sends a small request to a judge before each prompt of the user, which costs too.

## Jobs in the background

- `async.maxJobs` limits the jobs of the session at the top and its agents together, as in omp. A command without a place is waited for.
- The jobs of a session end with it, whatever their command does. omp can hand some to its daemon; in omb `o2ctl services add` does that, by request.
- When the transcript of an agent cannot be saved, or was deleted with the session above it, the user is told once in the session at the top. omp writes it to its log only.
- Approvals that the user has stored for good in omp count in `always-ask-cached`. omb asks nobody and stores none.


## Sessions as files

`export_command.blood` answers `/export`, `/dump` and `--export`; what the files hold is in `packages/ca_export/PARITY.md`.

- `--export <file> [output]` hides known secrets by the user's settings and by those of the project that the session is about, with its `.env`. When it cannot load them, it writes nothing. omp writes them out. The projects that the conversation was in before `/move` count too; what cannot be looked up there is a warning.
- `--export`, `/export`, `/dump` and `/dump all` write nothing, also not to the clipboard, when the conversation or one of its agents names a saved secret that is not open, such as with a locked keyring. `--export` opens those of all branches and agents; a running session knows only those that its branch named when it began, so `/export` and `/dump` can refuse what `--export` writes. `/dump` looks at the names in all branches, though it copies only the open one.
- `--export` warns about named secrets that nobody has saved, and, with the search for secrets on, when the folder of the session is gone, since the secrets of its project are then not known. Values that commands got from an `.envrc` are never known to it, because it runs no programs.
- `--export` with a file that is no session is an error. omp makes a page without a conversation.
- While a session runs, its page shows the turns that are whole. The answer under way is not in it.
- `/export` says when it replaced an older file, and which agents it had to leave out. Over SSH it opens no browser.
- `/export` and `/dump` read the user's words like a command line, so a path with blanks needs quotes.
- `/changelog` shows omp's changes, those that omb does not have too. omb keeps no list of its own.

## Services

`services.blood` starts omb's daemon (`packages/ca_daemon`) when a session first needs it and keeps one connection to it.

`omb ps` takes the actions and flags of `omp ps`, with these differences:

- On a terminal omp opens a monitor that keeps itself current. omb prints the list, as omp does with `--plain`.
- A list starts no daemon. Without one it shows what the store says, and services that a daemon left behind when it was killed as exited.
- It sees omb's services only. omp's own daemon keeps a list of its own.

`omb worktree` (`wt`) lists the copies that omb made for agents and removes those that are left. Differences from `omp worktree`:

- `clear` shows what it would remove and asks once. Without a terminal, or with `--json`, it needs `--yes`. omp does not ask.
- There is no `--all`: a copy whose omb runs, or that a program works in, is never removed. Nor is one that has no readable mark of its owner, or holds anything that is no part of a copy.
- The mark also says on which machine, since which start of it and in which container the number of the process holds, since several can share a home. A copy from another machine or container is `unknown` and stays: its omb may run there. omp would take it for orphaned. Machines are told apart by `/etc/machine-id`: with a home that cloned machines with one id share, a copy in use on one of them can be shown as left on another.
- `worktree.base` counts only from the user's own settings, for sessions too. omb warns when a project asks for another place. omp follows the project.
- The list also says how old and how large each copy is and how many files the agent changed in it. For that omb reads no settings of git, so a file that a filter changes (Git LFS) counts as changed. With a repository inside, or a file whose name is not UTF-8, it says that it cannot tell.
- Worktrees that omp, `/wt` or `add` made are not shown, and `clear` never removes them.
- `add` follows omp 19.9.1. A try that fails leaves no new branch behind, except with `-B`. omb says that it runs a `post-checkout` hook, unless `-q` is given, and what the hook prints cannot draw. `worktree.clone` counts only from your own settings.

`/wt` and the settings of worktrees, `session_worktree.blood`:

| Command or setting | omp 19.9.1 | omb |
|---|---|---|
| `/wt` | moves the running session; the hook runs after the move | goes there as with `/move`, with the same questions and hidden secrets; the hook runs first, in the form for waiting, and Escape stops it. Jobs, agents or an unsaved conversation that would be lost are asked about |
| `/wt` again, when the screen stayed open | has no such case | goes to the one that is ready. It is compared with its source again, and omb asks first when it lacks something |
| `worktree.cleanSource` | `reset --hard` and `clean`, without a question or a look at the copy | asks every time, only when the worktree has all changes by content, compared again on arrival. Files that have come since or that change meanwhile stay |
| `worktree.onStart` | a dialog on the screen | asked on the terminal before the screen opens; No unless you say yes. Not with `--session-id`, also when that id is new |
| `worktree.onExit` | asks on the screen; `force` removes everything | asks on the terminal after the session has ended, and without a terminal the worktree stays. `remove` and `force` still ask when something may be lost or is needed: uncommitted or hidden edits, submodules with something in them, commits that only a detached HEAD has, a program or session that works there, and an ovnfs checkout's own branches, tags, notes or stash. A signal or `/restart` removes nothing |
| All `worktree.*` settings | a project can set them | only your own settings count; omb warns when a project asks for others |
| `worktree.cleanSource: true`, and `worktree.onExit` with `remove` or `force`, in a file of `--config` | count | do not count, because the file can be the project's: the source is not cleaned, and at the end omb asks. Such a file can still turn the cleaning off, or name something milder for the end |


## Commands without a session

`cli_commands.blood` reads the words of `omb models`, `config`, `agents`, `session`, `skill`, `usage`, `secrets`, `token`, `auth`, `ssh`, `plugin`, `install` and of the commands in the sections below with omp's rules for options, prints their `--help`, and ends with omp's status: 1 for a mistake. What omb lacks ends with 2 and one sentence, and none of these words becomes a prompt. `oracle/cli_commands.ts` and `oracle/usage.ts` recorded what omp prints; run them as `packages/ca_memory/PARITY.md` says, with `OUT` for `fixtures/cli_commands.json` and `fixtures/usage.json`.

| Command | Differs from omp |
|---|---|
| all | complaints on stderr have no colour, but for some of `ttsr` and `shell`. Text from files, servers and providers draws nothing on the terminal and stays on its line |
| `models`, `usage` | start no extension: one line says how many were left out, and `--no-extensions` leaves that line out. `--extension` is refused |
| `config` | **stricter on purpose:** never prints a key, a password, an address with a login in it or a text that looks like a known key, not even with `get`; omp prints it. In JSON such an entry has `"redacted": true` and no `value`. A value that is refused is not repeated when the setting is a secret. It saves as `/settings` does, in the user's own file, so it refuses what the screen refuses and does not write over a file that it cannot read. For a setting that omb does nothing with, it says so on stderr |
| `models`, `usage`, `skill list`, `config list` and `get` | leave a settings file that they cannot read where it is, the user's and the project's, and say what is wrong with it: somebody may be writing it. omp moves it aside, but for `usage`. Settings of very old versions (`settings.json`, `agent.db`) are not taken over by them either, only by the next session or `config set` |
| `config init-xdg` | says too that omb then uses these folders, and that existing sessions and logins are not moved |
| `config list` | has omb's own settings too, and their defaults |
| `agents unpack` | replaces a link by a file with `--force`, and never writes to where it leads |
| `session lease` | sees sessions of omp too. `pack`, `unpack`, `moved` and `import-claude` are refused: a session that has moved away would have to be forked when it is resumed, which omb does not do yet |
| `skill list` | the other actions (`search`, `install`, `uninstall`, `update`, `publish`, `token`) are refused: omb does not use the registry |
| `usage` | asks what `/usage` asks. The report shows how many saved resets there are and when the next one ends, but gives no warning before it ends |
| `usage reset` | asks before it spends, and shows the account and the reset. Without a terminal it needs `--yes` and the full `<provider>/<account>:<reset>`; omp spends at once. The attempt is written down with its request id, so a lost answer never leads to a second reset, also from another process: after a minute omb asks for the same one again under the same id. omp then sends a new request. An answer with a status of 500 or more counts as lost, whatever code it has. Base URLs from `models.yml` are not used |
| `secrets`, `token`, `auth`, `ssh`, `usage reset` | refused in the shell of an agent and in its `eval` cells, also when the command drops the mark of the shell, because omb looks at what the programs above it were started with. That stops accidents and is no security boundary: an agent's commands run as the user. macOS hides the environment of Apple's own programs, so omb sees less there |
| `token`, `auth export`, `auth key` | print on a terminal only with `--reveal`, and make the file behind a `>` private first. A token of a Claude subscription is not printed, and is left out of an export with a line that says so |
| `auth import` | warns about a file that others can read. It stores nothing when the store has encrypted credentials, or `auth.encrypt` is on, and the keyring gives no key; omp then stores the new ones as plain text |
| `auth key -` | asks whether every omb and omp is closed, and needs `--yes` without a terminal. The previous key goes into `agent.db.previous-key` (then `-2` and so on), which only the user can read, before the keyring changes, and never to stdout. The output names every such file. The one with the key that is in use again goes once the keyring has shown that it has that key. omb refuses while another profile has credentials that the new key does not open; omp leaves them unreadable. What an open omp stores after the change stays under the previous key |
| `ssh` | a port is digits only; omp also takes `22x` |
| `usage --redact` | hides each known name also inside other texts, whatever its capitals: all metadata, notes, labels, the reason why a login was lost. omp hides it only where it is a whole field, so an address or a second field can still name the account. Without `--redact` too, JSON never has the login of an address |
| `usage clients` | reads only this machine's store, because omb has no auth broker. `--redact` hides the machines and the ids of installations; omp ignores it there |

### Plugins

`omb plugin` and `omb install` (`plugin_command.blood`, `plugin_trial.blood`) have the actions and flags of omp 19.8.11 and answer in its words. `packages/ca_discovery/PARITY.md` has what a change does to the files, and what the question says.

| | omp | omb |
|---|---|---|
| `install`, `link`, `upgrade`, `enable` and `features` for something with code, `marketplace add` | done at once | a question at the terminal, on stderr. Only `y` and `yes` count. No flag, variable or setting answers, and there is no `--yes`. What was typed before the question is thrown away; where that fails, no answer counts |
| `uninstall`, `disable`, `config set` and `delete`, `features --disable`, `marketplace remove` and `update` | no question | no question either: the command that the user has typed is the decision |
| Each of these changes | anywhere | only with stdin and stderr at a terminal, and not in the shell of an agent or its `eval` cells. Else status 2, before anything is fetched. That stops accidents and is no security boundary, as for `secrets` |
| After a no | | the other plugins of the command go on, and it ends with 1 |
| The extensions of a new plugin | loaded in omp itself | loaded once after the yes, in a process of their own with the variables of a session but without keys, for at most a minute. It has no terminal, so nothing of it can write over the next question. It is no sandbox: the code has the rights, the files and the network of the user, and a program that it starts in a session of its own can go on. A plugin that changes its own files meanwhile is not installed |
| `install` with several names | reads each when its turn comes | reads all of them before the first question |
| `omb install x` beside a folder `x` | links the folder | an error that names both ways to say it: `./x` for the folder, `omb plugin install x` for the plugin |
| `link` with several folders | links the first and says nothing of the others | refused |
| `upgrade` without a name | leaves out those that fail | names each that fails, and ends with 1 |
| `features --enable` and `--disable` | begin with no feature when nothing was chosen before | begin with those that are on by default |
| `config list` and `get` | print a value that the plugin does not declare, and with `--json` secrets too | print neither: a new version can have dropped the name of a key, and a name can be mistyped |
| `--json` | some answers stay text | objects |
| `doctor --load-extensions` and the setting `plugins.doctor.loadExtensions` | load them | the same, but this runs their code, so only you can ask for it, at a terminal: elsewhere the flag is refused, and the setting leaves them out. A plugin whose files were changed since you approved them is not loaded |
| `uninstall --dry-run` | says what it would remove, also when nothing is there | says that it is not installed |
| `list` | the project's plugin hides one of the user with the same id | the other way round. It also says which plugins are linked and which omb has not checked |
| A login in an address | is repeated in answers | is refused, and never repeated |

### One tool, or the prompt

`omb read`, `find`, `search` (also `q` and `web-search`) and `render-system` follow omp 19.8.11, and 19.9.1 where an error of `find` is one line. They run in a session that is kept nowhere (`tool_once.blood`, `run_once.blood`).

| Command | Differs from omp |
|---|---|
| all | known secrets are hidden. `session.maxCost` holds, and what requests have cost stands on stderr |
| `read`, `find`, `search` | the approval mode and `tools.approval` count as in a run with `-p`, so a call that would need a question is refused |
| `find`, `search` | work although `find.enabled` or `web_search.enabled` is off, because the user has named the tool himself |
| `find` | takes the settings of the folder where it runs. omp takes those of the folder that is searched. It never asks Spotlight, which omb does not have |
| `search` | prints the result as the model reads it, where omp draws the card of the tool. `--compact` prints ten lines of the answer and the sources without what they say. `--limit` below 1 is refused |
| `read` | `issue://`, `pr://` and `omp://` are not there, nor is `:transcript` of 19.9.1 |
| `render-system` | tells extensions that it is a run without a screen, also when it prints the prompt of the screen |

### Rules and the shell

- **`omb ttsr list`, `test` and `scan`** (`ttsr_command.blood`, `ttsr_scan.blood`). As in omp none of them asks the question of a rule that has one, and `scan` leaves such a rule out. omb says so, and a scan of the project without `--json` says how many it left out.
  - A scan does not parse a file in which no word of the pattern stands. omp takes the name of a metavariable with a digit, such as `$A1`, for such a word, and misses files.
  - A folder whose name looks like a pattern, such as `[id]`, is scanned. omp finds nothing in it.
  - A file that grows past `--max-bytes` during the scan counts as large.
- **`omb shell`** (`shell_console.blood`) runs the shell that `bash.engine` or `OMB_SHELL_ENGINE` names; omp always runs its own.
  - Output is cleaned as for the tool `bash`: no colours, and a carriage return becomes a line break. It is never shortened. Commands get the variables of a run without a terminal, such as `PAGER=cat`.
  - The `.envrc` of a project is loaded when you have allowed it before. The console does not ask; it says that the file is left out. omp's console loads none.
  - At an empty prompt Ctrl+C leaves only when it is pressed twice, so that one which comes just after its command has ended does not close the console. With text typed it clears the line.
  - The line has one row, and its history is that of this run.

### Recordings

`omb play` shows a recording of `/record`, the newest one unless you name a file. It needs a terminal for input as well as output. Of the rows in the file only text, colours and links to `http:`, `https:` and `mailto:` reach your terminal. Without a name it plays nothing from a directory that belongs to somebody else. `omb clip`, which sends a recording away, is not there.

### Completion

`omb completions <bash|zsh|fish>` prints the script, which asks the hidden `omb __complete` for models and sessions. That starts no session, asks no server, reads no login and changes no file.

- The scripts offer only what omb has: no flag, action or command that it would refuse.
- `--cwd` and `--add-dir` offer folders. A flag of omb itself that takes free words, such as `--goal`, offers nothing. omp offers files for all of them.
- A session whose id has signs that a shell could misread is left out.

## The start with other models, offline, or with a profile

| | omp | omb |
|---|---|---|
| A preset that a project defines, or one of your own that a project picks with `modelPreset` | is used without a word | is used too, and a line on stderr names the model that answers, because it may cost more. The same line comes after `--preset` |
| `--offline` (`models.offline`) | services that read web pages, lists of models and the look for a newer Codex at npm still go out | none of these: pages are read without such a service, `models.dev` is taken from the disk, and only the session's own provider is asked for its models. Each request that a session makes beside its conversation, also for an extension, goes to that provider or fails |
| `--no-spotlight`, `--no-prewalk` | turn these off | are taken and change nothing, because omb has neither |
| `--resume-prefix`, and the message that tells a terminal how to bring the session back (OSC 7577) | is sent with each run and again after Ctrl+Z | is sent when the session opens, and when a new one gets its file. The command in it has `--resume`, since omb lacks `--restore`, and never a key |
| `--alias` | looks only at its own block in the file, at the form of the name and at the reserved words of the shell | refuses also a builtin of the shell, a name that your shell's files give a meaning already, and the name of a program in your `PATH`. A file that is no UTF-8 is left as it is |
| `--alias` for bash on macOS | always `.bash_profile`, which hides `.bash_login` and `.profile` | the first of the three that is there. In `.profile` it writes an `alias` and no function, because `sh` reads that file too |
| `--license` | its own notices | the licences of omb and of what is part of it, each by its place in this repository |

`--offline` is no firewall. MCP servers, commands, the pages that the agent opens and your own logins still reach the network.

`--motion`, `--spinner-interval` and `--max-fps` stand above the settings and variables of the same meaning for one run, as in omp.

## Logins and lists of models

`logins.blood` opens `agent.db`, the same file as omp's, once the settings are read, as `main.ts` does. Tokens are renewed in a task beside the session. When a signal ends omb, that task still stores a token it has asked for. Those requests go through `PI_PROXY`.

omb asks providers for their models when omp does: beside the session, if the list in `models.db` is missing or a day old, and before it when the model of the command line, of the settings or of the session is not known. The end of the session does not wait for the answers.

When a provider has no usable key, `--model`, `/model` and the start with a saved or default model say why instead of "not found", and the list of `/model` says which providers may lack models for that reason (`packages/ca_models/PARITY.md`).

When omb cannot use the default model or that of the session (no usable key, a list that could not be fetched, a provider that is turned off or gone, a name that nobody has), omp goes on with a model of another provider and warns. omb does so only when it opens its screen and no prompt is on the command line, so that you see the warning before anything is sent. Else it stops with the reason, because the other provider may cost money: with `-p`, `--mode`, a pipe, or a prompt on the command line. A setting that names no provider, such as `opus`, is as in omp. A next model that you have written into `retry.fallbackChains` is your own choice: omb goes on with it everywhere at the start, and says so.

When the login of that model is locked in the keyring, no other provider stands in, on the screen neither: omb opens with the model, or another one of the same provider, and says that the login is locked; where nothing is shown before the first request, it stops. The same holds when nothing is set and the start would take that provider. `--model`, `--api-key`, a later provider in the list of your default and `retry.fallbackChains` still count. `omb token` says that the login is locked. It is the same after the provider has ended a login for good, when there is another key that it would bill differently. `/logout` lists such logins too, as "locked login" or "ended login" with their account, and takes them away. omp's list leaves them out.

A role whose model is written as `openai/some-model` means the provider OpenAI, also for a model that omb does not know: the default, `smol` and all others, at the start, when you go through the roles and with `/model`. In omp another provider answers when it lists that text as an id, as OpenRouter does. A gateway that you have set up yourself and that has such an id still answers. With `--model` it is as in omp, and omb says which provider answers. As in omp, the model of `--model` is the default while omb runs. Only when you name a role there whose model the project's settings decide does the session run on it without making it the default, because calls of `task` may name the default's model for an agent.

What omb does with the settings about accounts:

| Setting | In omb |
|---|---|
| `auth.accountPolicies`, `retry.usageReservePct` | as in omp: they order the accounts. No policy forbids one: an account in its reserve is still used when there is no better one, and a request does not wait for a report that is not there yet |
| `retry.usageAwareFallback` with `retry.usageReservePolicy: fail-closed` | as in omp: no request once all accounts are in their reserve or spent |
| the same with `confirm` or `auto` | before each prompt omb goes on with the next model of `retry.fallbackChains` that has a key and quota. omp asks first with `confirm` when it has an interface |
| `retry.fallbackChains`, `modelFallback`, `fallbackOn`, `fallbackRevertPolicy`, `rateLimitWalksChain` | as in omp, but for what `packages/ca_session/PARITY.md` names |
| `auth.encrypt: true` without a usable keyring | omp stores logins as plain text; omb stops. Only `omb read` of local files goes on, without any login; for an address or a question about a picture it stops too |
| `auth.broker.url` | refused; omb does not use the logins of this machine instead |

`omb login [provider]` offers every login of omp, Claude subscriptions included. Differences from `omp login`:

- It says first which program the provider will take it for (`PROGRAMS` in `login_command.blood`), and asks whether to go on. omb uses the client ids of omp, some of which belong to programs of the vendors.
- What the user types as a key or a code is not shown. No error repeats what was typed.
- After a pasted key it says whether the provider has accepted it, could not be asked, or was not asked. omp says "Logged in" each time.
- The list shows the ids beside the names.
- A page is opened only at a terminal, and not over SSH. There omb takes the address that the browser ended at.
- For providers whose models omb cannot use yet it says that the login is good for omp.

Not here: `/login` and `/logout`, and the logins of extensions.


## Local commands

`commands/grep.ts`, `cli/grep-cli.ts` and `commands/toks.ts` at `6259f67`. Both use the command parser and return before loading environment files, settings, credentials, extensions or sessions. As with `models`, put the command first, optionally after a profile. Use `omb -- grep` to send the word as a prompt.

- `grep [pattern] [path]` searches from `.` by default. Hidden files are eligible; `--no-gitignore` disables ignore filtering. `-g` filters by glob, `-l` limits matches (default 20), `-C` sets context (default 2). Count mode (`-c`) wins over files (`-f`); neither shows context. Unlike omp, omb strips terminal control sequences from paths, the pattern, matches and context when stdout is a terminal. Piped output is unchanged. See `packages/xfs/PARITY.md` for search and walker differences.
- `toks [--json] <input...>` joins words with spaces, reads an existing file, rejects directories and otherwise counts literal text. Rows use the offline encodings of `omb_utok`. Unlike omp, omb prefixes estimated counts with `~` and adds `"estimated": true` to those JSON rows. Unmarked counts are actual tokenizer results; see `packages/utok/PARITY.md` for the fallback vocabularies.

## Differs

- When the project's `.env` has variables that omb does not use, one line on stderr says so at the start: at most eight names, and no values. The rule stands at `project_env` in `packages/utils/env.blood`.
- `--version` prints `omb/<version>`; `--help` lists only what works.
- Without `-p` and with a terminal, omb opens its interactive mode. `packages/ca_tui/PARITY.md` says what that lacks.
- The commands are those that `omb --help` names, with `stats` and `launch`. At any other command of omp, such as `omp bench`, omb stops with status 2 before it starts a session, and says how to send the word as a prompt (`omb -- bench`). It takes a word as a command exactly where omp does, so also behind flags: `omb -p stats` is none of omb's prompts. `oracle/subcommands.ts` recorded omp's table and 1527 command lines. Run it again with each new omp, the way `packages/ca_memory/PARITY.md` says, with `OUT` for `fixtures/subcommands.json`.
- `ps`, `worktree` and `login` go first; only `--profile` may stand before `login`. omp finds them behind other flags too and drops those.
- `omb help` prints the same as `--help`, whatever follows. For words of `omp plugin` such as `omp list`, omp ends with status 1 and omb with 2; both name the command, here `omb plugin list`.
- The name in hints is `omb`.
- While omb runs, a settings file can make the rules for the agent stricter, but not looser; `packages/ca_settings/PARITY.md` has the list.


## /settings

`settings_host.blood` reads the values for the screen of `omb_ca_settings_view` and saves its changes in the user's file. Secrets are asked for in the form of a login.

- A new theme is drawn at once, and motion, shimmer, spinners and the frame rate change at once. Everything that omb reads anew for each call or each command, such as the approval mode, counts at once too. What a session reads when it starts, such as the default thinking level, retries, compaction and hidden thinking, counts from the next session on. omp applies more of it to the running session.
- The page "Installed" (`plugins_page_host.blood`) has a switch for each plugin, and the features and settings of those from npm. A change waits in the same line as `/plugins`, and counts from the next session or after `/reload`. **Stricter on purpose:** turning on a plugin or a feature with code asks first, as `/plugins enable` does. What the plugin calls a secret, and an address with a login in it, is shown as dots and typed in the form of a login. Only settings that the plugin declares can be set. When the project sets one, omb saves yours and says that the project's comes first. Of the features only the one that you turn changes in your own list, never by the project's list. A text with several lines is not edited there; `omb plugin config set` takes it.
- Missing: the preview of the status line, and the choices that omp learns while it runs (`composer.shape`, `todo.backend`, `live.inputDevice`, `live.outputDevice`).
- `/fork` closes the session, copies it and opens the copy, as `/resume` opens another session. omp goes on in the same process state. If the copy cannot be made, the session before is opened again. Jobs and agents in the background end with the closed session; in omp they go on. So `/fork` names their number, and only a second `/fork` right after it goes ahead.
- `/fork pane`, `/fork window` and `/fork tab` (`fork_tern.blood`) save the session and let Tern's own command begin omb with `--fork` beside this pane or in a new tab; a window is a tab, as in omp. This session goes on, also in the middle of an answer. The words go to Tern as a list. When Tern does not answer within 10 seconds, omb says that and does not try again. It refuses without Tern, inside tmux or another multiplexer, with `--no-session`, and with `--api-key`, since the key would stand in the command of the fork. In omp plain `/fork` opens a pane in Tern, too; here it always goes on in this one. omp also gives the fork the model, the level and the cache key of the moment; here the copy has the model and the level from the file.
- A pane that Tern wakes from its sleep keeps its old picture until the conversation is drawn, 10 seconds at most. Only the first session of the run does that.
- **Settings that are gone** (`generate_image.enabled`, `speechgen.enabled`) are named once at the start of the interactive mode, with what `media.enabled` is now. omp says nothing.
- `omb config list` has the settings of omp 19.9.1. `features.yieldToAsk` is `off`, where omp has `auto`, and `btw.ternActions` and `composer.predictions` are `false`, where omp has `true`. The recorded list was brought to 19.9.1 from the sources.

## The folders of a session

`folders.blood`, with `/add-dir`, `/remove-dir`, `/dirs`, `/move` and `--add-dir`. The session's file has its further folders, so they come back with it. As in omp they give the prompt their context files and a list of them, and nothing else: no settings, extensions, MCP servers, skills or rules of such a folder count. omp has no limit on which folders its tools may use, and neither has omb: `tools.restrictedFolders` is what keeps one away, and it holds for a further folder too. Only what a language server may change follows the list, from the next call on.

| What | omp | omb |
|---|---|---|
| `--add-dir` with a folder that is not there | says nothing | a warning, and goes on |
| `workspace.additionalDirectories` of a project | counts | **stricter on purpose:** only after the user's yes, as language servers may change files there |
| That setting, changed while a session runs | the session follows | counts for the next new session |
| `/add-dir` while agents work | they hear of it with their next prompt | they keep the folders they began with; one that the user takes away is gone for them at once |
| An agent with a copy of the repository for itself | has the further folders | has none, so that nothing it changes there escapes the patch |
| `/restart` | adds the folders of `--add-dir` again | goes by the file of the session, so one that was taken away stays away |
| `/move` | in the same process; when a step fails, all go back | the session ends, its file, the settings and the process go to the other directory, and the session is opened there as at any start. When a step fails all go back, the session is opened where it was, and the reason stands above it. If even the way back of the file fails, the session goes on with the file where it is, and the reason names the place |
| The project's `.env` after `/move`, and with a session of another project (`/resume`, `--resume`) | the one of the directory in which omp was started | that of the directory in which the session goes on, with the line about unused variables. Its values are hidden as at a start there. Of the project before, omb uses nothing any more: no key and no variable for a command. Your own `.env` files are not read again |
| What is hidden after `/move` | the values of the `.env` and of the `secrets.yml` that omp has read at its start | those of the project of now, and those of every project that the conversation was moved from: `.env`, `.omp/secrets.yml`, and in the same process what an `.envrc` had set. That holds for its agents, after `/clear`, `/fork` and `/tree`, for a plan that goes into a session of its own, and for `/export` and `--export`; a session of `/new` hides only its own. A project that had `secrets.enabled: on` keeps its secrets, your own (your variables and the `secrets.yml` in the agent's directory) and the known shapes of keys hidden also where the settings say `auto`; only `off` ends that. What the project of now has in its `.env` and `secrets.yml` is then not hidden, as at a start there |
| Where a conversation was before | the notice `session-move` | that too, and an entry `omb_moved_from` in the session's file, which omp passes over: the folder, which of the three files it had, and whether omb looked for secrets there. When omb opens the session again it reads the `.env` and `.omp/secrets.yml` of that folder again, only to hide, and nothing else there. What it cannot look up any more, and what an `.envrc` had set, it names once by folder and file |
| Lasting answers to questions (`Always in this session`) after `/move` | stay with the session | stay with the session |


## Commands about the session

`session_commands.blood`, `side_questions.blood` and `secrets_command.blood`; how the screen shows them is in `packages/ca_tui/PARITY.md`.

- **Stricter on purpose:** `/delete` asks first. The file goes only when the session has ended. When it cannot be removed, the session is opened again with the reason. Its prompts, titles and statistics go from omp's databases as in omp.
- `/model` (`hub_host.blood`) shows what omb has already and asks no provider. The models that can lead a session are those that `/switch` offers, so `enabledModels` and `--models` count. "Recent" has the last 15 that you took: first those taken in omb, from `omb-recent-models.json` in the agent directory, then those that omp has in `agent.db`. omp writes that table at each choice and also decides by it which provider a name without one means. omb never writes it, so a choice in omb changes nothing in omp, and decides nothing by either list (`packages/ca_models/PARITY.md`). A file at that place which omb has not written is left alone, and a link stays a link. "Not signed in" has only providers without a login: one whose models your settings leave out is not there.
- `/context` counts on this machine and asks no provider.
- `/agents` writes only into your own settings, at once, and says when the project's, a `--config` file or this session's come first. **Stricter on purpose:** omp's has an agent written by a model there, and omb's makes no request.
- `/usage` (`usage_host.blood`) shows for each account how old its numbers are. Refresh asks a provider again when its numbers are a minute old, and at most once a minute, also when it did not answer; when nobody was asked the sheet says so. Whoever does not answer keeps his numbers with their age, also one of two accounts. Accounts are told apart by the login or key that was asked, and else by address and organisation. omp's Refresh shows the reports that it keeps until they are due, 5 minutes by default. The command itself does the same in both. The map of the last year is read from the database of `/stats`; omb does not count the sessions for it, and says when there is none, when another program is writing it, and when it cannot read it.
- `/session` shows the address of the provider without a login or a query in it.
- `/session pin` holds for this run of omb, as in omp. While the agent works it is refused.
- `/btw` costs what a request costs, counts for `--max-cost` and `session.maxCost`, and is not sent at the limit. The session's file has the cost (`model_usage` with the purpose `btw`), and not the question. Question and answer are files in `btw-history/` of the session's directory, in omp's form and with secrets hidden. One question may take 30 rounds of lookups and 15 minutes; omp sets no limit. Each round is a request of its own, and none goes out once the limit on cost is reached. omb takes no lock on the files.
- **What a side question may do in Tern is narrower on purpose.** Until the user turns `btw.ternActions` on it gets none of Tern's commands, and says how to turn them on when a question needs them. omp has the setting on, and without it still lists the blocks and reads what stands in them (`tern ls`, `tern capture`). It cannot read Tern's manual or open a session of Tern. A file or folder that it opens must be one that `read` may see. Where the user's rule for `bash` is to ask or to deny, it gets no command of Tern at all, and none while `toolInterceptor.enabled` is on or an extension listens to `tool_call` or `tool_result`: omp lets the extension hear of them.
- A branch of `/btw` is a copy of the session with the question and its answer behind it, and the session here stays. It asks before it ends work in the background.
- `/secrets` never shows a value, and takes none behind the command. A value is typed or pasted into a field that shows only its length. **Stricter on purpose:** the session's file gets an entry `omb-saved-secret` with the name, so the value stays hidden when the session goes on later, on whatever branch, unless `secrets.enabled` is `off` then; omp hides it only if a prompt on the branch names it. If the store cannot be opened at that start, a warning names the secret. omb hides a value before it saves it, also in a session that began with `secrets.enabled: off`, and saves none that it cannot hide. The system prompt and the descriptions of tools hide it from the next request on, also in a run that is under way. A value that is replaced stays hidden in this session until it is opened again. The history of prompts (`history.db`) keeps what you type, so also such a value in a prompt; omp does the same. `/secrets rm` says when the value goes out in clear again. A prompt of omb cannot name a secret yet (`@s:name`), so what `/secrets` does here is to hide the value. Agents that work already do not know of a new one; those that start later do.
- `/forget-approvals` says so when what was approved for good could not be removed. omp only logs it.
- `/record` (`record_host.blood`) hides more than omp does: also what the session has learned to be secret, and the entries of `secrets.yml` that are patterns. When `secrets.yml` cannot be read, the recording does not begin. While you answer a login, write a text for a setting, or type a slash command with something like a key in it, the recording keeps the picture from before. A secret that the session learns only after it was shown stays in what is already written.
- `/stats` listens on `127.0.0.1` only and refuses another `--host`. Its page "Frustration" has no judge, as with `omb stats`. Without a browser on this machine the address goes to your clipboard, and omb says which `ssh` command to run on your own machine. `/trace` opens the same page at this session. The address on the screen does nothing without the key, which is never shown there.
- A recording and the page of `/stats` end with the screen of the session, so also at `/new` and `/resume`. In omp they go on.
- `/commit` without changes says so. omp pays for a turn that finds that out.
- `/review` (`review_host.blood`) asks what is to be read as in omp: against a base branch, what is not committed, one of the last 20 commits, a pull request on GitHub, or your own instructions. `/review #12`, `/review owner/name#12`, `/review pr://owner/name/12` (or `pr://12`) and `/review <address>` take a pull request at once, and what stands behind it are instructions for the reviewers. The rules for what is left out and for the number of reviewers are omp's. A command `/review` of your own, or of an extension, goes before it.
  - **Stricter on purpose:** before anything goes to a model, a question names the files, what is left out, and how many reviewers start, because each is an agent that costs money. The request tells the agent to start exactly so many. omp starts at once.
  - **Stricter on purpose:** files in a folder of `tools.restrictedFolders` are left out and named, and the changes of what is left out are not in the request either.
  - A pull request is fetched with `gh`, only when you have named one. Its text stands in a fence and is named as untrusted. When it is long, the reviewers read it from `local://review-pr-<number>.diff`; omp has `pr://` for that, which omb lacks.
  - The question says how many new files git does not know, which are not reviewed.
  - Missing: merge requests of GitLab, the list of open pull requests, those that the conversation has named, another folder (`/review <dir>`), Jujutsu, and notes on lines (`/annotate`). With `-p` the text `/review` goes to the model as it stands, where omp sends a request for one reviewer.
- `/force` (`dials_command.blood`) says too, once a conversation has begun, that naming a tool can make the provider read it anew once at the full price. The call is judged and asked about like any other. As in omp, a model that can only be told to call some tool, and not which one, is refused.
- `/extended-context` says too which window the model has now, whether that counts only from the next prompt on, and from which size a request costs more. omp says only that it is on or off.
- `/skillful off` in a conversation that has the list says too that the list stays in it until the next session, because taking it out would break the prompt cache. `/skillful on` says that the list comes with the next prompt. omp does the same with the prompt and says neither.
- `--provider-session-id` takes only printable characters of Latin-1, and ends with status 2 at others. omp takes any, and then no request can carry it in a header.

## /todo

`/todo export` does not write through a link: it names the target and leaves it alone. omp writes to where the link leads. Links in the folders above the file are followed. A regular file is replaced as in omp, and the message says so.


## Plan mode

`plan_host.blood` has `/plan`, the review and what follows an approval, `plan_prompt.blood` the tools and what the model hears. `--plan <model>` and `PI_PLAN_MODEL` name the model that plans, as in omp; they do not begin with planning. The setting `plan.defaultOnStartup` does.

| | omp | omb |
|---|---|---|
| `--plan` without a model | is ignored | is an error that says what to do |
| Printing with `plan.defaultOnStartup` | says that it is ignored, and names `--plan-yolo` | the same |
| "Approve and execute" | leaves plan mode, then opens a new session | the old session stops planning when it has closed. What stands in the message box comes along. If a login or a form is open the plan stays unapproved |
| Approving while a login or form is open, or typing when a plan is proposed | the review opens anyway | nothing opens over it; a line says that `/plan-review` shows the plan |
| `/plan` while the agent works, to leave | stops the run | the same; if the run does not end within 30 seconds planning goes on |
| `/plan <text>` when plan mode cannot begin, or ends with it | the text is dropped | the text comes back into the message box |
| A summary that fails or has nothing to do before the work | the work goes on with the model that has planned | the same |
| Agents that work when planning begins | go on | go on until that work is over |
| Agents that are started or woken after that, by a message, a pool, another agent or the user | only those that the planning session starts itself read alone; every other one keeps its tools | only read, and get their tools back when the planning ends. One that the planning session has started itself keeps reading alone, as in omp. An answer to a message comes with the end of the turn, since `write` to `agent://` is refused too |
| "Approve and execute" after `/add-dir` | the new session has the folders of the settings alone | it has those of the session that planned too |
| `/new` while planning | the new session has the model from before the planning | the same |
| `/clear`, `/move` and `/fork` while planning | the process goes on planning, with the model that it has | the same, although omb opens the session again. One that no file has yet begins anew and goes on planning; with `--no-session` its files in `local://`, the plan among them, stay behind |
| Going on with a session that planned where `plan.enabled` is off | it plans no longer, without a word; after `/move` it goes on planning | it plans no longer, and a warning says so |
| Beginning with planning (`plan.defaultOnStartup`, or a session that was closed while it planned) | while omp starts, before the first prompt | when the screen has opened, so that the renewal of a login does not hold it up. Prompts of the command line, and what the user sends meanwhile, wait for that and go out with the rules of planning. When the planning cannot begin, what the user has sent comes back into the message box; prompts of the command line go out, as in omp |
| The role `plan` gets another model while the session plans | the session goes over | the same, from `/roles` and from keeping a model for the role |

Missing: `--prewalk` and `/vibe`; an extension that begins or ends plan mode, opens the review, answers it, or hears of it (`plan_review_requested`, `plan_review_resolved`); the review for guests of a shared session; `/plan` over ACP and RPC.


### `--plan-yolo`

`plan_yolo.blood`. The session's own model plans, and the first plan that it proposes is carried out by the model of `--plan-yolo-into`. Only the plan is approved so: a tool that needs a yes still asks, or is refused with `-p`.

| | omp | omb |
|---|---|---|
| The approval | happens in the call of `propose`, and the same run goes on with the other model | the run ends with the proposal, and the work is a run of its own |
| `plan.enabled` is off, or `--no-tools` | plans all the same, or cannot | is refused at the start |
| The other model cannot be reached when the plan is there | the call of `propose` fails | the work does not begin, and the model that has planned does not do it instead |
| `models.offline`, and the other model is of another provider | the call fails | on the screen you review the plan; with `-p` omb stops |
| `/plan` meanwhile | is refused | ends the planning, and with it the option |
| `/clear`, `/fork`, `/move`, `/restart` or `/new` before the plan is there | the process keeps the option | the next session does not have it: it goes on planning where it did, and you review the plan |


## Goals and loops

`goal_host.blood` has `/goal`, `/guided-goal` and `--goal`, `goal_prompt.blood` the tool and what the model hears, `loop_host.blood` the condition of `/loop`. What omb does more strictly is in `packages/ca_goals/PARITY.md`, `packages/ca_session/PARITY.md` and `packages/ca_tui/PARITY.md`.

| | omp | omb |
|---|---|---|
| An extension with a tool `goal` | the names meet | there are no goals then, and `/goal` says so |
| The command of `--while` and `--until` | runs in a shell of its own that lives as long as the session | runs in a shell of its own that ends with it, so a `cd` or a variable of one round is gone in the next |
| `--max-cost` and a loop with `loop.mode: reset` | each round is a new session, which counts anew, so the loop never comes to the limit | all rounds count together, with their agents, also with `--no-session` (`limits.blood`); so do `/clear`, `/fork` and `/move`. `/new` and `/resume` begin anew, as in omp. `--max-time` counts from the start of the program in both |

Missing: goals and loops with `--mode rpc` and ACP, as these modes are.

## The options for models, skills and copies

| | omp | omb |
|---|---|---|
| `--models` | limits `/model` and Ctrl+P, and the start; when nothing matches another model may answer | counts instead of `enabledModels` until omb ends, so also for `/model` after a change of the settings. When nothing matches omb stops |
| `--fork` of a session of another project | the copy knows nothing of the other project | what the conversation holds of that project's `.env` and `secrets.yml` stays hidden, as after `/move` |

## Language servers

- **Deliberate: none starts in a project before you allow it**, also those that omb knows by itself, because they run code of the project. The question comes at the start, after those about MCP servers and extensions, and once for all servers that are there. With `-p` they are left out, with a line on stderr. `lsp.projectServers: own` in your own settings starts those that you have installed without a question. `packages/ca_lsp/PARITY.md` has the rules, and what is missing.
- When omb cannot keep your yes, it counts for this run.

## MCP servers

`mcp_servers.blood` connects the user's servers. With `-p` the run waits for them (`OMP_MCP_TIMEOUT_MS`, `OMP_MCP_REQUIRE_READY`), with omp's warnings. The interactive mode opens at once and connects them in the background; the first prompt waits up to 1.5 seconds for them. Later changes are taken over before the next prompt. `/new` and `/resume` keep the servers, unless the session is in another directory. An agent that `task` starts uses the servers of the session at the top.

As in omp, and easy to miss:

- `--tools read` leaves the tools of MCP servers on. A run that may only read is `--no-tools --tools read`.
- `--tools` does not know the names of servers' tools, not even of those that are there.
- An agent has the tools of all servers that the session has, also when its definition has a list of tools. `mcp:` in the definition chooses servers, and the setting `task.agentMcp` replaces that choice. In a list, `*` is a name like others. A chosen name that no server has is a warning in the log.
- An agent reads the instructions of its own servers only.
- A server with more than 12 tools is also a global in `eval`, and with `mcp.evalNamespaces` every server is that and nothing else: see "Servers as globals in `eval`" in the `PARITY.md` of `omb_ca_mcp`.

`oracle/project_servers.py` of `packages/omb` compares all this with what omp did.

Differences:

- **Deliberate: omb asks before a project loosens your rules.** The question stands beside the prompt, shows your value and the project's for each setting, and holds up nobody. A run with `-p` says in one line on stderr what the project wanted, and uses your own rules. Which settings these are is in `packages/ca_settings/PARITY.md`. omp takes them unasked.
- **Deliberate: servers of a project are not started before you allow them.** That is every server from a file of the project (`.omp/mcp.json`, `mcp.json`, `.mcp.json`, those of Claude Code, Codex and OpenCode) and from a plugin that only the project's registry names. The interactive mode asks at the start, with what each one runs, contacts and gets; your prompts do not wait for the answer. A no is not stored, so the next start asks again. A yes holds for this project, this entry and what the question has shown of it; when any of that changes, you are asked again, also because one of your own variables is there no more and a default counts. `enabled`, `timeout`, `instructions`, `requestIdFormat` and `platforms` do not count as a change; what files named in an OpenCode entry contain, and values that the project's `.env` gives, do. With `-p` such servers are left out, with a line on stderr. `/mcp trust` asks again, and what you add yourself with `/mcp add` is allowed, unless one of your own servers has that name: then you are asked. What a yes does not cover is the code that such a server starts: when the project changes a script that an entry only names, nobody asks again. The answers are in `project-trust.json` in your own directory. Your own servers are not affected.
- **Deliberate: what the question shows.** The program, its arguments, directory and addresses as they will be used, with the project's values filled in. Of your own variables you see only the names, and of a file outside of the project its real path and whether its content goes to the program or to which host. Values that the project gives to variables and headers are shown, except where the name looks like that of a key, token or password. A variable of the project's `.env` with such a name is shown where it decides the program or the directory; in an argument it is not, and the question says so. The hosts of the address and of the login are always named, read as the connection reads them, also when a variable of yours is in them.
- **Deliberate: a project's server gets a stored login only when it was made for its own address.** Any other `credentialId` counts as none, and the login itself says where it is renewed, never the project's `tokenUrl`. A login without that has to be made anew when it ends. Programs that a project names get no stored login, and `/mcp reauth` refuses them. `/mcp reauth` and `/mcp unauth` write nothing into a file for a project's server; one with an `Authorization` header of its own has to lose it first.
- **Deliberate: an address of a project's server that could be read in two ways is refused**: one with a user name before the host, with a variable that has no value, or with a blank or control character. So is one that cannot be read or begins with neither `http:` nor `https:`. The same holds for the addresses of its login.
- **Deliberate: a project can take servers away, but give none.** `mcp.enableProjectConfig` is off when you or the project have it off, and of `mcp.allowedServers` those count that are in both lists. `--only-mcp` and files given with `--config` stand above both; an empty list allows all. `disabledProviders` of the project is added to yours for servers and does not replace it. A project's server with the name of one of yours takes its place only after a question that says so; until then yours runs.
- The tools of servers are given to the model as tools. omp only names them in the prompt, as commands for `bash`, and accepts a direct call too. omb's shell has no such commands yet, so the request has more tools and the prompt no list.
- When servers change while a conversation runs, omb keeps the prompt and the list of tools as they were sent, so that the provider's cache stays good, and tells the model in the notices that omp uses. As in omp they are renewed before the first request, after a compaction, when the cache has gone cold and with `context.applyToolChangesImmediately`. A tool that is new changes the list at once in omb and costs the cache once, because a server that can be used goes before one miss: omp's model can run the tool as a command without being given it. This ends when omb's embedded shell has tool commands. When a reply does not say how long its cache lasts, omb goes by the last one that did and else by the model's short time; omp goes by the kind of login.
- Changes are taken over between prompts, not during a run. An agent keeps the tools it started with, and Cursor's models those of the session's start.
- The prompts of servers are not offered, only listed by `/mcp prompts`.
- `/mcp` has omp's subcommands, except that `/mcp add` without an address or a command says how to use it: omb has no form for it. It works in the interactive mode only. With `-p`, omb refuses every prompt that begins with `/mcp` (status 2). omp carries out `/mcp reauth <name>` there and sends all others, such as `/mcp add ..`, to the model as text. A test cannot be stopped with Escape, and lists have no colors.
- omp shows one line about connecting servers and changes it. omb writes a line when it begins and one when all are done. It does not say when a server goes away or comes back later.
- The resources of servers are read as in omp: with `mcp://`, under the servers' own schemes, and for a `skill://` name that no skill has. Only `read` knows them: in omp `bash` can also use `mcp://` addresses as files.
- With `mcp.notifications` the agent hears of changed resources as in omp, in the interactive mode only. While it works, omp puts all changes of a step into one message; omb sends one for each time that `mcp.notificationDebounceMs` ends. At most 100 resources wait at once. Extensions, which hear of every notification in omp, are not there yet.
- Servers can ask the user with a form, while a tool runs and while a resource is read, in the interactive mode. A message that the user sends instead closes the form of a tool, but not that of a resource.
- `mcp.shared` is on by default, as in omp: the first session with a server that is a program starts omb's daemon, which runs it for all sessions. What differs is in `ca_mcp/PARITY.md`, "Shared servers".
