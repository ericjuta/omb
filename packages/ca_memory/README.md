# omb_ca_memory

What omb remembers of a project between sessions: the setting `memory.backend`. Port of upstream's `memory-backend`, `sharpshooter`, `memories`, `mnemopi` and `hindsight`; the engine behind `mnemopi` is `omb_mnemopi`. `PARITY.md` says what each backend does in omp, what is here and what differs.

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
| `local_files.blood` | the files of `local`: read for the prompt, and written whole |
| `local_jobs.blood` | which earlier sessions wait to be looked through, in omp's tables of `agent.db` |
| `local_rollouts.blood` | an earlier session as a model is given it |
| `local_work.blood` | lets models look through sessions and write the project's memory |
| `memories.blood` | the engine, the files or the server for the parts of a session: the service `Memories` |
| `bank_config.blood` | its banks and models, as the user has set them |
| `bank_desk.blood` | the open banks: finding, storing, changing, and the jobs for models |
| `relevance.blood` | the judge that says which of the memories that were found fit |
| `bank_models.blood` | the model that finds facts, and the key for OpenRouter |
| `bank_pages.blood` | its pages of `/memory`, and the end of a project's banks |
| `remote_config.blood` | the server, the bank and the tag of a project for `hindsight` |
| `remote_server.blood` | the requests to it |
| `outbox.blood` | what waits for it, a file for each memory, in omp's format |
| `operations.blood` | what became of the memories that the server has taken, in omp's format |
| `mental_models.blood` | the texts that it keeps for the system prompt |
| `remote_memory.blood` | it in a session: `ServerSide`, behind `Memories.Of` |
| `recalled.blood` | what was recalled for the first prompt, in the prompt and in the file of the session |
| `said.blood` | what was said, as it is stored and searched with |
| `hub.blood` | runs this beside a session: `MemoryHub`, `MemoryDoor`, `serve_memory`, `serve_banks`, `serve_local` |

## Rules

- `Memories.Of` is a large layer, and the tools and the prompt need it. So a program provides it once, beside the session, and gives the session `Memories.Asked`, a door to a desk (`packages/ca_session/README.md`, "Desks"). `scripts/layers` shows when that is broken.
- Never read `memory.backend` with `cfg.memory_backend`: ask `omb_ca_settings.chosen_memory_backend`. The first one lets a project turn a memory on.
- The files are omp's, and omp may run at the same time. Replace a file, never write into it. Only who holds the lock `consolidate` changes the three files and the state, and he removes from the queue just what he has read. Adding to the queue needs no lock.
- Requests go through `SideRequests`: it hides secrets, keeps to the limit on cost, and notes the cost in the session file. An answer has the secrets in it again, so it goes through `fit_to_remember` before it is written.
- A bank is asked while a lock is held, a model never: embed a query before, and leave the rest to a job (`work_off_banks`).
- Nothing here holds up a session but the first recall, which waits for a Hindsight server as long as `hindsight.recallTimeoutMs` says, with `mnemopi` up to 10 seconds for the vector of its query and as long for a judge (`mnemopi.recallRelevance`), and a failure is a line in the log.
- Only the task of `serve_banks` sends the outbox. Whoever has something for the server puts it there and rings (`MemoryDoor.ring`).
- What is remembered comes back in every later prompt and goes to every provider. So it is written without known secrets (with `secrets.enabled: auto` only those with a name, see `PARITY.md`) and without what looks like a credential (`omb_ca_models.redact_memory_secrets`).

`learn` and `manage_skill` are tools of `omb_ca_builder`; the file of the lessons is in `omb_ca_models`.
