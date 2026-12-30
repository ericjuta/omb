# Parity with upstream

Sources: `plan-mode/approved-plan.ts`, `journal.ts`, `plan-autosave.ts`, `plan-files.ts`, `plan-handoff.ts`, and `prompts/system/plan-*.md`.

The prompts are upstream's, byte for byte; a test compares their hashes.

Different on purpose:

- The plan of a session is always a file in its own `local://`. Upstream also follows a path of the working directory that a session's file
  names. The review writes to the plan, so a session file from somebody else could choose a file to be changed. omb takes `local://PLAN.md`
  instead. For the same reason a plan that is a link is only read and written while the link stays in `local://`.
- A plan of more than 4 MB, and one that is no regular file, is refused.
- The name of a plan with `%`, `?` or `#` in it is written so that its address still means the file.
- When two plans were changed in the same instant, their order is that of the directory, as upstream; neither says which is newer.

Elsewhere: `plan-tools.ts` is in `omb_ca_builder`, `plan-toc.ts` in `omb_ca_plan_view`, the settings are in `omb_ca_settings`, and the rule for the
model of the role `plan` (`model-transition.ts`) is in `omb_ca_cli`.

`plan-protection.ts`, which keeps results of reading the plan when old results are taken out, is in `omb_ca_session`.

Upstream's tests that are not here: `plan-autosave.test.ts` for the settings panel (`omb_ca_settings` has them) and for `--plan-yolo`, which omb
does not have; `plan-tools.test.ts` for the description of `task`, which omb makes from the session at each prompt.
