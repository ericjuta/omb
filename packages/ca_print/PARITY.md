# Parity of omb_ca_print

Port of `modes/print-mode.ts` and `modes/persistence-failure.ts`.

## Differs

- omp waits until its output has been read and saves the end of the session after that. omb saves and gives up the session first.
- A notice that calls written as text did not run goes to standard error, as a warning does.
- A run that ends because the output limit kept cutting its calls has status 1, and standard error says why. omp prints the words beside the last call and has status 0.
- What the program itself has to tell the user goes to standard error too: that new agents wait for threads, and that the transcript of an agent is not saved. omp writes the latter to its log only.
- A failed write of another kind ends omp with a crash report, and omb with one line and status 1.

## Missing

- `--output-schema`, `--max-time`, `/skill:`, `/compact`, `/handoff`, `/retry` and `/mcp reauth`: `omb_ca_cli` refuses them by name.
- Waiting for MCP servers, background jobs, advisors and the export of telemetry.
