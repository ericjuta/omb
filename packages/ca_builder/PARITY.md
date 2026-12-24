# Parity of omb_ca_builder

Port of `system-prompt.ts` with its prompts, of the approval half of `extensibility/extensions/wrapper.ts`, and of the parts of `tools/registry.ts`, `secrets/` and `internal-urls/` that the tools `read`, `write`, `edit`, `grep`, `ast_grep`, `glob` and `bash` need.

## Missing

- All other tools of upstream; `MISSING_TOOL_NAMES` has their names.
- `tools.interceptor`: a call is refused while the setting is on.
- Addresses other than `local://`. The prompt does not mention them.
- Context files, skills and rules: the prompt has places for them, and nothing finds them yet.
- The file tree of the workspace, instructions for single models (`modelInstructions`), and `report_issue`.
- `secrets.yml` and secrets with a name. Secrets are found in the environment and by their shape.
- Extensions, hooks and stream rules around calls. `PARITY.md` of `omb_ca_contract_api` has upstream's order.

## Differs

- The placeholder key is upstream's file, so both programs write the same placeholders for the same secret.
