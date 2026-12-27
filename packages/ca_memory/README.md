# omb_ca_memory

What omb remembers of a project between sessions: the setting `memory.backend`. Port of upstream's `memory-backend` and `sharpshooter`. `PARITY.md` says what each backend does in omp, what is here and what differs.

| File | Holds |
|---|---|
| `backend.blood` | `memory_prompt`: the block of the session's memory in the system prompt; `memory_warnings`: what the settings ask for and omb does not do |
| `banks.blood` | names of the directories, one for each project, and texts cut to a number of tokens |
| `decisions.blood` | the three files of `sharpshooter`, and their block |
| `deltas.blood` | its queue: one file for each decision that is not in the files yet |
| `extract.blood` | finds decisions in a prompt of the user and puts them into the queue |
| `consolidate.blood` | lets a model rewrite the files with the queue |
| `command.blood` | `/memory`: its pages, and the end of all that was remembered of a project |
| `state.blood` | when that was last done, whether it failed, and when it is due again |
| `models.blood` | which model is asked, and the request |
| `prompts.blood` | upstream's prompts and tools for it, word for word |
| `hub.blood` | runs this beside a session: `MemoryHub`, `MemoryDoor`, `serve_memory` |

## Rules

- Never read `memory.backend` with `cfg.memory_backend`: ask `omb_ca_settings.chosen_memory_backend`. The first one lets a project turn a memory on.
- The files are omp's, and omp may run at the same time. Replace a file, never write into it. Only who holds the lock `consolidate` changes the three files and the state, and he removes from the queue just what he has read. Adding to the queue needs no lock.
- Requests go through `SideRequests`: it hides secrets, keeps to the limit on cost, and notes the cost in the session file. An answer has the secrets in it again, so it goes through `fit_to_remember` before it is written.
- Nothing here holds up a session, and a failure is a line in the log.
- What is remembered comes back in every later prompt and goes to every provider. So it is written without known secrets and without what looks like a credential (`omb_ca_models.redact_memory_secrets`).

`learn` and `manage_skill` are tools of `omb_ca_builder`; the file of the lessons is in `omb_ca_models`.
