# Parity of omb_ca_cli

Port of `cli/args.ts`, `cli/flag-tables.ts`, `cli/initial-message.ts`, `cli/startup-cwd.ts` and the parts of `main.ts` and `cli/file-processor.ts` that print mode needs.

## Refused by name, status 2

- Every flag in `MISSING_FLAGS`, the modes `rpc`, `rpc-ui` and `acp`, `--resume` without an id, and every tool in `omb_ca_builder.MISSING_TOOL_NAMES`.
- The prompts `/compact`, `/handoff`, `/retry`, `/mcp` and `/skill:..`.
- Pictures, sound and films as `@file` (status 1).
- Models of Cursor, Devin, Antigravity and GitLab Duo. Their servers run tools on this machine or need parts that are not joined yet.
- Logins with a subscription, Claude's above all. omb takes API keys only.
- A `secrets.yml` while `secrets.enabled` is `on`.

## Differs

- `--version` prints `omb/<version>`; `--help` lists only what works.
- Without `-p` and with a terminal on stdin omp opens its interface. omb says that it has none.
- Unrecognised subcommands of omp, such as `omp models`, are prompts for omb.
- The name in hints is `omb`.
- The lines `[Stopped by SIGTERM]` and `[Recovery]` with the command to go on, which omp prints after SIGTERM and SIGHUP.
