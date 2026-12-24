# Parity of omb_ca_builder

Port of `system-prompt.ts` with its prompts, of the approval half of `extensibility/extensions/wrapper.ts`, and of the parts of `tools/registry.ts`, `secrets/` and `internal-urls/` that the tools `read`, `write`, `edit`, `grep`, `ast_grep`, `glob` and `bash` need.

## Missing

- All other tools of upstream; `MISSING_TOOL_NAMES` has their names.
- `tools.interceptor`: a call is refused while the setting is on.
- Addresses other than `skill://`, `rule://`, `local://`, `conflict://` and `help://`. The prompt does not mention them.
- A `skill://` name that no skill has can be a resource of an MCP server in omp. omb does not ask the servers.
- Rules with a trigger (`condition`, `astCondition`, `question`). As in omp they are not in the prompt; that they do nothing yet is a warning for the user, but for the rules that come with omb.
- `TITLE_SYSTEM.md`, and reading prompt files again within a session (`/reload`).
- Skills that an extension hides, and the message that lists the skills when `skillful` is turned on in a session.
- The file tree of the workspace, instructions for single models (`modelInstructions`), and `report_issue`.
- `secrets.yml` and secrets with a name. Secrets are found in the environment and by their shape.
- Extensions, hooks and stream rules around calls. `PARITY.md` of `omb_ca_contract_api` has upstream's order.

## Help documents

`help://read/sources` and `help://read/urls` are upstream's. These parts are replaced by a sentence that omb cannot do it yet, and come back when the constant in `help_urls.blood` is set:

| Part of `help://read/sources` | Constant | Comes with |
|---|---|---|
| filters `file.json?q=` with their options | `READS_JSON_QUERIES` | `read` of JSON files (`tools/read-json.ts`) in `omb_ca_files` |
| metadata of executables | `READS_BINARY_METADATA` | `tools/read-binary.ts` |
| assembly, and the link to `help://eval/dsm` | `READS_BINARY_VIEWS` | a disassembler and the tool `eval` |
| video | `READS_VIDEO` | video in `read` |

`help://read/urls` has the lines of the schemes that omb has: only `help://` so far. A scheme brings its line in `scheme_reference`; those of `proc`, `ssh`, `issue`, `pr`, `mr` and `git` are still to come. The documents of `eval` (`judge`, `helpers`, `agents`, and those of its namespaces) come with that tool.

## Differs

- `help://<tool>` knows the tools of this build, also one that is switched off in the session. Only the words of the refusal differ: "has no doc topics" instead of "No tool".
- A context file that is there and cannot be read, or is larger than 32 MB, is a warning for the user. omp leaves it out in silence.
- omp uses what it has when finding these files takes more than five seconds. omb waits.
- What is wrong with `SYSTEM.md`, `APPEND_SYSTEM.md` or a found template is a warning for the user too; omp writes it to its log. An `APPEND_SYSTEM.md` that cannot be read adds nothing. omp then sends the model the path of the file as if it were its text.
- Finding the file of a `skill://` address never answers for one that is still to be made, since skills are not written through their addresses.
- A trigger with an expression that omp's engine refuses and omb's takes counts as one that works.
- The placeholder key is upstream's file, so both programs write the same placeholders for the same secret.

## Links in skills

As in omp, `read` and `grep` follow a link in a skill also to files outside of it: skills are often linked into place. Written paths (`..`, absolute ones, with percent codes too) never lead out. Two cases are strict: a skill of an Agent Plugin stays in the directory of its plugin with all links followed, and a walk with `contain_skill_paths` (`glob`) stays in the directory of the skill.

## Tests of the prompt and of skill and rule addresses

`oracle/prompt_context.py` starts omp 19.8.11 in 45 trees and keeps the system blocks of its first request. `prompt_context_tests.blood` makes the same trees and compares every line. `MISSING_LINES` and `MISSING_BLOCK` there name what omb lacks: addresses, and the paragraph about `report_issue`.

`oracle/subagent_prompt.py` lets omp start an agent with `task` in 3 trees and keeps the blocks of the agent's first request.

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
