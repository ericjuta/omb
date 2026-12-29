# omb_ca_plan

The parts of plan mode that need neither a session nor a screen.

| File | Holds |
|---|---|
| `approved_plan.blood` | titles of plans, and which file `propose` means |
| `plan_files.blood` | finding, reading and writing the plans in `local://` |
| `plan_autosave.blood` | copies of approved plans outside the session |
| `journal.blood` | what the session's file keeps: the plan, and the model from before it |
| `prompts.blood`, `texts.blood` | upstream's prompts, and the texts made from them |

A plan is a file in the session's own `local://`. Every function that touches one takes `root`, the directory that `local://` stands for,
and refuses an address that leads anywhere else, also one that was read from a session's file.

Who does what else: `omb_ca_files` refuses writes outside `local://` while a session plans, `omb_ca_builder` has the tool `propose`,
`omb_ca_session` keeps the mode, `omb_ca_plan_view` shows a plan for review, and `omb_ca_cli` carries out what the user decides.
