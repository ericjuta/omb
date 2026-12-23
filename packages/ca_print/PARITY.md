# Parity of omb_ca_print

Port of `modes/print-mode.ts` and `modes/persistence-failure.ts`.

## Differs

- omp waits until its output has been read and saves the end of the session after that. omb saves and gives up the session first.
- A failed write of another kind ends omp with a crash report, and omb with one line and status 1.

## Missing

- `--output-schema`, `--max-time`, `--max-cost`, `/skill:`, `/compact`, `/handoff`, `/retry` and `/mcp reauth`: `omb_ca_cli` refuses them by name.
- Waiting for MCP servers, background jobs, advisors and the export of telemetry.
- The notice that `plan.defaultOnStartup` is ignored.
