# omb_ca_cli

The command line of omb, and the one place where all services of the program meet.

`run_program(words)` runs omb and returns its exit status. The program in `packages/omb` links the C code in and calls it.

| File | Holds |
|---|---|
| `args.blood` | `parse_args`, all flags of omp, and `missing_feature`, which names those omb cannot serve yet |
| `start.blood` | the directory, the prompts from stdin and `@files`, and opening the session |
| `model.blood` | which model answers and how hard it thinks |
| `program.blood` | the layers, stage by stage |
| `logins.blood` | the stages for the accounts in `agent.db`, and the settings about them |
| `login_command.blood` | `omb login` and its screen, and the same login inside the interactive mode |
| `screen_host.blood` | what the interactive mode asks for: other sessions, models, thinking levels and accounts |

## Stages

Each stage in `program.blood` provides what the next one needs:

`run_program` (environment, log, signals) → `run_launch` (settings, HTTP, databases) → `run_with_settings` (models, sessions) → `run_with_models` (secrets) → `run_with_secrets` (tools) → `run_with_tools` (providers) → `run_with_host` (the session with printing), or `show_session` (the session on the terminal, with `omb_ca_tui`).

`/new` and `/resume` end one session and start the next: `run_sessions` goes through `run_with_models` again with the command line that `args_after` makes.

A new service goes into the bundle of the first stage that can make it. `omb_ca_exec`'s and other packages' layers for tests never belong here.

## Tests

`args_tests.blood` and `login_command_tests.blood` need nothing. Tests that start the program are in `packages/omb/README.md`.
