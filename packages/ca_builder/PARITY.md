# Parity of omb_ca_builder

Port of `system-prompt.ts` with its prompts, of the approval half of `extensibility/extensions/wrapper.ts`, and of the parts of `tools/registry.ts` and `internal-urls/` that the tools `read`, `write`, `edit`, `grep`, `ast_grep`, `glob`, `bash` and `web_search` need, and of the tools `ask`, `todo`, `checkpoint`, `rewind`, `context_notes`, `new_context`, `manage_skill` and `learn` (`fixtures/session_tools.json`, recorded with Bun 1.5.0). `task`, `yield`, `wait` and the addresses `proc://`, `agent://` and `history://` are in `omb_ca_task`, `eval` is in `omb_ca_eval`, `find` in `omb_ca_find` and `lsp` in `omb_ca_lsp`.

## Missing

- All other tools of upstream; `MISSING_TOOL_NAMES` has their names.
- Of `ask`: diagrams (their source is shown instead), pasted pictures in answers, speech, the notification `ask.notify`, and what was already filled in when a message of the user closes the form.
- After `manage_skill` and `learn` the list of skills in the prompt stays as it was until the next start. `skill://<name>` finds a new skill at once.
- Of `todo`: a list that is made with the first message (`todo.eager`), and other places for the list (`todo.backend`).
- The rules of `toolInterceptor`: while `toolInterceptor.enabled` is on, every call is refused. omb says so once when it starts; the agent only reads that the user has turned it on.
- Addresses other than `skill://`, `rule://`, `local://`, `conflict://`, `help://`, `proc://`, `agent://` and `history://`; `omb_ca_cli` adds `mcp://` and the schemes of MCP servers. The prompt does not mention the others.
- Rules with a `question`. As in omp they are not in the prompt; that they do nothing yet is a warning for the user.
- `TITLE_SYSTEM.md`, and reading prompt files again within a session (`/reload`).
- Skills that an extension hides.
- Instructions for single models (`modelInstructions`), and `report_issue`.
- Extensions and hooks around calls. `PARITY.md` of `omb_ca_contract_api` has upstream's order.


## Plan mode

- While a session plans, `write` and `edit` reach `local://` alone, also for changes that `ast_edit` or a conflict had prepared before, and also when a cell of `eval` calls them. Agents that start or go on get the tools that read. `propose` is there only then, only as a tool and never as a command of `bash`, and a cell cannot call it.
- An extension's `write` is never called while the session plans, whoever calls it: omb's own takes its place, as in omp. Another tool of an extension that takes the place of omb's own, such as `edit`, runs as in omp.
- As in omp, `bash`, the tools of MCP servers and the user's extensions are not refused: the rules in the prompt forbid them to change anything, and calls need the same approval as always. `manage_skill`, `learn` and the tools of the memory go on too.
- When a question of `ask` has a time limit, it has none while the session plans, as in omp.

## The tool `goal`

There while the session has a goal that goes on, or while the agent asks for one after `/guided-goal`; in omp it is there as long as goal mode is on. As in omp, reading the goal needs no approval, and changing it counts as a write. Only the model itself may call it, not a cell of `eval`.

## Help documents

`help://read/sources` and `help://read/urls` are upstream's. This part is left out, and comes back when the constant in `help_urls.blood` is set:

| Part of `help://read/sources` | Constant | Comes with |
|---|---|---|
| assembly, and the link to `help://eval/dsm` | `READS_BINARY_VIEWS` | a disassembler |

`help://read/urls` has the lines of the schemes that omb has: `help://` and `proc://` so far. A scheme brings its line in `scheme_reference`; those of `ssh`, `issue`, `pr`, `mr` and `git` are still to come. Of the documents of `eval` omb has `judge`, `helpers`, `agents` and `commit`; those of the other namespaces are still to come. The block of the prompt about `commit` is there in sessions that have `eval`.

## Differs

- **The question about a call that code has made says so**: `Called by: the Python cell "Title"`. omp's question does not.
- What `manage_skill`, `learn` and `context_notes` write has placeholders in the place of known secrets. omp writes what the model sent, and a skill or a lesson goes to every provider later on.
- `retain`, `learn` and `memory_edit` ask like a write, and `memory_edit` asks each time when it deletes a memory or writes another text over one: `packages/ca_memory/PARITY.md`.
- **To delete a skill is asked about each time**, in every mode but `yolo`, and the question says that there is no copy. In omp the mode `write` and a yes for the session cover it. A yes for the session to `manage_skill` holds for one action: one to `create` is none to `update`, and the same for a skill that `learn` writes.
- With `OMP_UNTRUSTED_PROJECT=1` the prompt does not name the `AGENTS.md` files below the working directory and the further folders. omp names them. The tree itself is there in both.
- A call of `manage_skill` without a description or a body gets a sentence that says so; omp answers with the error of its schema.
- `ask` refuses a form with `<input type=password>`, which omp shows: the model reads the answer and the session file keeps it.
- For a conflict write the gate fixes the file keys before it checks restrictions or asks the user. The checks, grants and write use those same keys, even when another call registers more conflicts. This applies to calls from the loop and from other tools.
- **A tool that writes a file with omb's own rules always asks**, in every mode but `yolo` (`own_rules_file` in `omb_ca_files`). omp does not: in the mode `write` a model can change `tools.approvalMode` there without a question. `tools.approval`, an earlier approval of the folder or for the session and an extension do not answer it; without somebody to ask, the call fails. It holds for `write`, `edit` and Cursor's delete, for agents under a session too, and goes by where the file really is: behind links and `..`, also when it does not exist yet, and for members of an archive or a database.
  - The files: those that settings are read from (the user's, the project's, `--config`); every file directly in an `.omp` or in the agent directory, so also `models.yml`, `secrets.yml`, `agent.db`, `approval-cache.db` and `.env`; `extensions/`, `hooks/`, `tools/` and `plugins/` there; the whole directory `memories/`, `hindsight-outbox/` and the banks at `mnemopi.dbPath`, because their texts stand in later prompts; the same in `omp/` below `XDG_DATA_HOME`, `XDG_STATE_HOME` and `XDG_CACHE_HOME`, also when it is not there yet; and the `.env` of the working and the home directory, which can name another agent directory. `.omp`, the agent directory and these folders count themselves, so that no link or file takes their place, and an `.omp` that is a link counts where it leads.
  - Files of MCP servers such as `mcp.json` are written like any other file, as in omp.
  - Not covered: a command that the user's own rules allow, such as `sed -i *` in `bash.patterns` or `bash: allow` in `tools.approval`, changes these files without a question. So do tools of MCP servers in the mode `write`: omb does not know which of their arguments are files. A hard link to such a file, which only a command can make, is not recognized. `ast_edit` asks when `resolve` is to make the change, because only then the files are known; that holds in a restricted folder too, where omb also asks before the preview. omp looks only at the working directory there.
- **A tool that writes a file inside of a git directory always asks** in the same way (`guarded_file` in `omb_ca_files`, `is_program_place` in `omb_vcs`): git runs the hooks there, and its settings can name programs. So does one that writes the user's own settings for git, `~/.gitconfig` and `git/config` in `$XDG_CONFIG_HOME` or `~/.config`, in a repository or not, also when they are not there yet or are links; the question then says that they are these. omp does not ask in the mode `write`. Reading is as in omp.
  - What counts: every path with a `.git` in it, in capitals too; what a `.git` file or link leads to, with the common directory, for the repository around the session's directory and the one around the file; every directory with `HEAD`, `objects` and `refs` (or `commondir`) in it, so also a bare repository; every file named `HEAD`, and `objects`, `refs` and `commondir` beside one, so that nobody puts a repository together; files and directories of the tree that a link in the git directory, its `hooks` or its `info` leads to; and in the checkout the directory of `core.hooksPath` and the files of `include.path` and `includeIf`, whichever of git's settings names them.
  - `.gitignore`, `.gitattributes`, `.gitmodules` and `.github` are written like any other file.
  - Not covered, beside what is said above about commands, MCP servers and hard links: files outside of the checkout that git's settings include, and a `core.hooksPath` there; the user's start files for a shell, such as `~/.bashrc`; what a file of `includeIf` names while its condition does not hold (such as another branch), what `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` or `GIT_DIR` in the environment name, and scripts of the project that a hook calls, such as `.husky/pre-commit` behind `.husky/_`.

- **The patch of an agent with a copy for itself asks as `edit` would**, and each time when it makes, changes or removes a link (`ToolOrigin.always_ask`).
- **`resolve` and `reject` are tools** beside `ast_edit`. omp runs them as commands of `bash` when there is one, and leaves them out where a session's tools are fixed.
- **`resolve` applies only the change that it was judged by.** When another one is the newest by the time the call runs, it fails and asks the model to look at the preview and call again. omp applies the newest one. `reject` drops the newest one, as in omp.
- `find` stays among the tools of a session when its judge refuses the account, and then answers that it is disabled. omp takes it away. Neither changes the hints in the descriptions of `grep` and `glob`.
- `help://<tool>` knows the tools of this build, also one that is switched off in the session. Only the words of the refusal differ: "has no doc topics" instead of "No tool".
- A context file that is there and cannot be read, or is larger than 32 MB, is a warning for the user. omp leaves it out in silence.
- In the file tree of the workspace a control character in a name is shown as `�`, so that no file of the project can write a line of the prompt. omp writes names as they are.
- A further folder of the workspace (`--add-dir`) that cannot be read is a warning too, and its other files still count.
- An agent looks at the workspace anew for its own prompt. In omp it gets the tree of the session that started it.
- After a change of the model (`/model`) the prompt keeps what `inlineToolDescriptors: auto` and `tools.format: auto` meant for the first one. Tools go out as text for a model that needs it all the same.
- Which parts of the prompt are instruction files and skills, for `/context`: omp notes the places while it builds the prompt, and omb finds them by what its own templates write around them (`prompt_sources.blood`). With a template of yours nothing is found, and what is in it counts as the prompt; omb does not say so, as omp does when the prompt was changed later. A file whose text looks like the end of a file with another one behind it is cut there, and its rest counts as the prompt. This is only for showing.
- An interactive session has no line about LaTeX and colors, which the screen does not draw.
- omp uses what it has when finding these files takes more than five seconds. omb waits.
- What is wrong with `SYSTEM.md`, `APPEND_SYSTEM.md` or a found template is a warning for the user too; omp writes it to its log. An `APPEND_SYSTEM.md` that cannot be read adds nothing. omp then sends the model the path of the file as if it were its text.
- Finding the file of a `skill://` address never answers for one that is still to be made, since skills are not written through their addresses.
- A trigger with an expression that omp's engine refuses and omb's takes counts as one that works.

## Writes to services

`service_writes.blood`. In omp a write to `proc://` is a call of the tier `exec` of the tool `write`, and `tools.approval.write: allow` covers it. omb is stricter, because text that is typed into a shell or a database console runs commands:

- Typing and `/mode` need two permissions, that of `write` and that of `bash`. The stricter one counts. A session without `bash` may do neither.
- The user's rules for `bash` forbid typed text and ask about it. A rule that allows a command does not allow the text: the program that reads it need not be a shell.
- With `bash.gitGuard` on, text with a git command that the guard would judge is refused, and the model reads to run it with the tool `bash`. Nobody is asked, and what may only hide such a command is typed: `packages/ca_exec/PARITY.md`.
- An approval is for one write. omp remembers it for the address in `always-ask-cached`, also for `/kill`.
- The question names the service and shows all keys.
- Not judged: what the program makes of the text, such as a Python call that starts git. Plan mode changes nothing here, as it changes nothing for `bash`.

## Links in skills

As in omp, `read` and `grep` follow a link in a skill also to files outside of it: skills are often linked into place. Written paths (`..`, absolute ones, with percent codes too) never lead out. Two cases are strict: a skill of an Agent Plugin stays in the directory of its plugin with all links followed, and a walk with `contain_skill_paths` (`glob`) stays in the directory of the skill.

## Tests of Cursor's server

`cursor_tests.blood` stops a real command once it has written its process number, and looks that no process of that number is left.

## Tests of the prompt and of skill and rule addresses

`oracle/prompt_context.py` starts omp 19.8.11 in 45 trees and keeps the system blocks of its first request. `prompt_context_tests.blood` makes the same trees and compares every line. `MISSING_LINES` and `MISSING_BLOCK` there name what omb lacks: addresses, and the paragraph about `report_issue`.

`oracle/subagent_prompt.py` lets omp start an agent with `task` in 3 trees and keeps the blocks of the agent's first request.

`oracle/prompt_settings.py` does the same under the settings `includeWorkspaceTree`, `includeModelInPrompt`, `inlineToolDescriptors`, `tools.format` and `personality`, in 16 trees whose files have fixed times (`prompt_settings_tests.blood`).

`oracle/skill_urls.py` lets omp read 78 `skill://` and `rule://` addresses, right and wrong ones, and `skill_urls_tests.blood` compares each answer of the tool `read`.

| Test of omp | Here |
|---|---|
| `system-prompt-context-dedup.test.ts` | ported |
| `system-prompt-dedup.test.ts`: context files and always-apply rules (3 of 9) | ported, partly as recorded trees |
| `system-prompt-dedup.test.ts`: `SYSTEM.md` and the footer (6) | recorded trees |
| `system-prompt-at-imports.test.ts` | recorded trees |
| `system-prompt-template.test.ts`: which file wins, broken and empty ones, one for a model (13 rows) | recorded trees and `prompt_context_tests.blood` |
| `system-prompt-template.test.ts`: eager tasks, mounted commands, preludes, instructions for models, settings that are refused | need these features; the settings are tested in `omb_ca_settings` |
| `sdk-system-prompt-template.test.ts` | needs a session that builds its prompt again |
| `skill-url-containment.test.ts` | ported, but for the shell's file system |
| `skill-protocol-customdirs.test.ts` | reads are recorded; collisions of names are tested in `omb_ca_discovery` |
| `skill-url-plugin-upgrade.test.ts` | a replaced, a removed and a new skill are ported; subagents, RPC and shared searches need these |
| `internal-urls/rule-protocol.test.ts` | reads are recorded; a layer has the rules of its own session only |
| `capability/rule-buckets.test.ts` | ported in `omb_ca_contract_api`; the recorded trees cover the buckets with real files |
| `cli-no-context-files.test.ts` | the session's half is a recorded tree; subagents are missing |
| `sdk-skills.test.ts` | `skillPaths` without other skills is ported, the search for skills is tested in `omb_ca_discovery`; the rest needs a session that finds skills again |
| `system-prompt-inventory.test.ts` | needs the inventory of tools, preludes and delegation |
