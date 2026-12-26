# omb_ca_memory

What omb remembers of a project between sessions: the setting `memory.backend`. Port of upstream's `memory-backend` and `sharpshooter`. `PARITY.md` says what each backend does in omp, what is here and what differs.

| File | Holds |
|---|---|
| `backend.blood` | `memory_prompt`: the block of the session's memory in the system prompt; `memory_warnings`: what the settings ask for and omb does not do |
| `banks.blood` | names of the directories, one for each project, and texts cut to a number of tokens |
| `decisions.blood` | the three files of `sharpshooter`, and their block |

## Rules

- Never read `memory.backend` with `cfg.memory_backend`: ask `omb_ca_settings.chosen_memory_backend`. The first one lets a project turn a memory on.
- The files are omp's, and omp may run at the same time. Replace a file, never write into it.
- What is remembered comes back in every later prompt and goes to every provider. So it is written without known secrets and without what looks like a credential (`omb_ca_models.redact_memory_secrets`).

`learn` and `manage_skill` are tools of `omb_ca_builder`; the file of the lessons is in `omb_ca_models`.
