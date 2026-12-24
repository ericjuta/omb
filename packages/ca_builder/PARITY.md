# Parity of omb_ca_builder

Port of `system-prompt.ts` with its prompts, of the approval half of `extensibility/extensions/wrapper.ts`, and of the parts of `tools/registry.ts`, `secrets/` and `internal-urls/` that the tools `read`, `write`, `edit`, `grep`, `ast_grep`, `glob` and `bash` need.

## Missing

- All other tools of upstream; `MISSING_TOOL_NAMES` has their names.
- `tools.interceptor`: a call is refused while the setting is on.
- Addresses other than `local://`, `conflict://` and `help://`. The prompt does not mention them.
- `skill://` and `rule://`. Until `UrlHandlers` has them, the prompt lists skills and rules without the three sentences that send the model to these addresses; `POINTERS` in `system_prompt.blood` has them. With the scheme they come back by themselves.
- Rules with a trigger (`condition`, `astCondition`, `question`). As in omp they are not in the prompt; that they do nothing yet is a warning for the user, but for the rules that come with omb.
- `SYSTEM.md`, `APPEND_SYSTEM.md` and templates for the system prompt are not looked for.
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
- A trigger with an expression that omp's engine refuses and omb's takes counts as one that works.
- The placeholder key is upstream's file, so both programs write the same placeholders for the same secret.

## Tests of the prompt

`oracle/prompt_context.py` starts omp 19.8.11 in 27 trees and keeps the system blocks of its first request. `prompt_context_tests.blood` makes the same trees and compares every line. `MISSING_LINES` and `MISSING_SENTENCES` there name what omb lacks: addresses, and the paragraph about `report_issue`.

| Test of omp | Here |
|---|---|
| `system-prompt-context-dedup.test.ts` | ported |
| `system-prompt-dedup.test.ts`: context files and always-apply rules (3 of 9) | ported, partly as recorded trees |
| `system-prompt-dedup.test.ts`: `SYSTEM.md` and the footer (6), `system-prompt-at-imports.test.ts` | need `SYSTEM.md` and `APPEND_SYSTEM.md`; imports in context files are a recorded tree |
| `capability/rule-buckets.test.ts` | ported in `omb_ca_contract_api`; the recorded trees cover the buckets with real files |
| `cli-no-context-files.test.ts` | the session's half is a recorded tree; subagents are missing |
| `sdk-skills.test.ts` | `skillPaths` without other skills is ported, the search for skills is tested in `omb_ca_discovery`; the rest needs a session that finds skills again |
| `system-prompt-inventory.test.ts` | needs the inventory of tools, preludes and delegation |
