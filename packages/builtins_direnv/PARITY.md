# Parity of omb_builtins_direnv

Port of `direnv.rs`, `direnv/dotenv.rs` and `direnv/shells.rs` in upstream's `crates/builtins` (omp 19.9.1), which follow direnv 2.38.2 (MIT, `LICENSE-direnv`), for the subcommands that only tell something: `version`, `status`, `dotenv`, `dump`, `hook` and `help`, with `--version` and `--help`.

## Left to the installed direnv

omb asks before it loads an `.envrc`, and that question is about the installed direnv (`omb_ca_exec`). So nothing here loads or allows one, starts a program, evaluates text of a shell or writes a file. `direnv_lacks_option` is true for these, and the shell runs the program on `PATH`:

- no subcommand, for which omp prints the help, and one that is not known;
- `allow`, `permit`, `grant`, `block`, `deny`, `disallow`, `revoke`, `edit`, `exec`, `export`, `reload`, `prune`, `fetchurl`, `stdlib`, `log`, `current`, `apply_dump`, `show_dump`, `check-required`, `dotenv-snapshot`, `watch`, `watch-dir`, `watch-list` and `watch-print`;
- `dump SHELL FILE`, which writes a file.

Without an installed direnv, one line says what is here, with status 1. The same line answers `dump` when `DIRENV_DUMP_FILE_PATH` names a file: `direnv_lacks_option` does not see the environment. `help` lists all subcommands, as omp's does.

## Differences

- **The reason in the message about a broken `direnv.toml`** is that of Blood's parser: `expected '=' after a key`, where omp says ``key with no value, expected `=` ``. Line, column and the line shown are those of the `toml` crate, but the mark is always one `^`, and for some errors, as a second value or a wrong date, the place is a few columns further on.
- `dump` and `dotenv` for `gzenv` pack with Blood's DEFLATE. The bytes differ from omp's, what they unpack to does not.
- A `DIRENV_WATCHES` that unpacks to more than 64 MiB counts as none.
- `DIRENV_FILE` and `DIRENV_WATCHES` are read by `status` as in omp, but omb leaves them out of what commands get. So a loaded `.envrc` shows only when a command sets them itself.
- `dump` prints what the shell exports, and in omb this is less than in omp for the same reason.

## Tests

Upstream has 6 tests in `dotenv.rs` and `shells.rs` and 10 in `tests.rs`. Ported are the 6, without the removal of variables, which only `export` needs, and from `tests.rs` those of the configuration, of `version`, and the parts about `status` and `dotenv` of `allow_and_deny_keep_direnvs_own_lists` and `stdlib_callbacks_print_bash`, with lists that the test writes. The others are about subcommands that are not here: `export_of_a_blocked_envrc_reports_once`, `exec_runs_the_command_in_the_restored_environment`, `required_approval_watches_the_input_and_its_marker`, `watch_list_imports_pre_2_32_3_field_names` (`status` reads such a list in the comparison), `dumps_decode_and_apply`, `stdlib_names_a_dump_command_external_programs_can_run`.

`oracle/compare.py` runs the same command lines here and in omp's shell and compares status and both outputs. On 2026-12-31 (seed 20261231) that were 3312: 2409 of `dotenv` over 799 made-up files in three shells each, 425 of `dump`, 53 of `hook`, 355 of `status` with 16 configurations, in folders without, with an allowed, a denied, a new and a changed `.envrc` and others, 36 with a loaded one, and 34 of `version` and `help`. None differed. The lists of allowed and denied files were omp's own work, and no file had changed afterwards. To run it:

```sh
export OMB_WS=$(mktemp -d)
scripts/pkg check builtins_direnv
cp packages/builtins_direnv/oracle/dispatch.blood.in "$OMB_WS/builtins_direnv/packages/builtins_direnv/dispatch.blood"
(cd "$OMB_WS/builtins_direnv" && "$HOME/.cache/omb/blood" build omb_builtins_direnv.main --dev -o "$OMB_WS/dispatch")
python3 packages/builtins_direnv/oracle/compare.py OMP "$OMB_WS/dispatch" SCRATCH
```

`OMP` is a program that runs `OMP DIR LINE` in the shell of an installed omp, inside `scripts/offline` and with a scratch home.
