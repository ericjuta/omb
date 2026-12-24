# Parity of omb_ca_builder

Port of `system-prompt.ts` with its prompts, of the approval half of `extensibility/extensions/wrapper.ts`, and of the parts of `tools/registry.ts`, `secrets/` and `internal-urls/` that the tools `read`, `write`, `edit`, `grep`, `ast_grep`, `glob` and `bash` need.

## Missing

- All other tools of upstream; `MISSING_TOOL_NAMES` has their names.
- `tools.interceptor`: a call is refused while the setting is on.
- Addresses other than `local://`, `conflict://` and `help://`. The prompt does not mention them.
- Context files, skills and rules: the prompt has places for them, and nothing finds them yet.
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
- The placeholder key is upstream's file, so both programs write the same placeholders for the same secret.
