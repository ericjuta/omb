# Parity of omb_ca_memory

Upstream is omp 19.8.11, `packages/coding-agent/src/{memory-backend,sharpshooter,mnemopi,hindsight,memories}`. The fixtures were recorded with Bun 1.5.0.

## What omp does, and what is here

`memory.backend` chooses one of five; `off` is the default. Files are below `<agent dir>/memories`. In omp's prompt the block of the memory stands before the guidance about `learn`, the instructions of MCP servers and the user's own text. Agents that `task` starts get it too, unless their definition has `memory: false`; sessions with a fixed list of tools do not.

| | `sharpshooter` | `mnemopi` | `local` | `hindsight` |
|---|---|---|---|---|
| Keeps | three files of decisions | facts and transcripts in SQLite | a summary, a longer text, skills, and the lessons of `learn` | nothing: a server does |
| Where | `sharpshooter/<project>-<hash>/` | `mnemopi/mnemopi.db`, `mnemopi/banks/<name>/` | `--<path>--/`, jobs in `agent.db` | `hindsight.apiUrl`; `<agent dir>/hindsight-outbox/` until sent |
| In the system prompt | the files, up to 15,000 tokens | how to use the tools, and what was found for the first prompt, up to 5,000 | summary and lessons, up to 5,000 | how to use the tools, texts of the server, and what was found for the first prompt |
| In the first message | nothing | nothing; a resumed session gets a hidden note about what has changed | nothing | nothing |
| Reads | when the prompt is made | first prompt, `recall`, `reflect`, before a compaction | when the prompt is made; the session file keeps what was read | first prompt, `recall`, `reflect`, before a compaction |
| Writes | after each prompt of the user into a queue, every 5 minutes into the files | every 4 prompts of the user, `retain`, `learn`, and at the end | at the start, from old sessions; `learn` | every 3 prompts, `retain`, `learn` |
| Asks a model | `sharpshooter.model`, else `smol` | the role `memory` (`smol`), or `mnemopi.llmBaseUrl`; embeddings on the machine or at `mnemopi.embeddingApiUrl` | `default` for each session, `smol` for the whole | the server's own |
| Costs | one short request for each prompt of 16 characters or more, up to 2,048 tokens of answer; one with all files, `AGENTS.md`, `CLAUDE.md` and the queue when it is not empty, up to 32,768 | one for each stored text, and embeddings | up to 64 sessions at a start, then one more | outside of the session |
| Tools | none | `recall`, `retain`, `reflect`, `memory_edit`, `learn` | `learn` | `recall`, `retain`, `reflect`, `learn` |
| Here | all of it | the engine (`omb_mnemopi`), not connected | `learn` writes its file (`omb_ca_models`); not read | nothing |

A backend that omb lacks is a warning at the start, and so is what the project asks for and does not get.

## Missing

- `mnemopi`, `hindsight` and `local`: all but what the table says. Their tools, `memory://`, and what a memory adds to a compaction.

## Differs

- **`memory.backend` counts only from the user**: his settings, `--config` and the command line. A project can say `off`, and nothing else. In omp a project's `.omp/config.yml` can turn on a memory that sends your prompts to a model or a server.
- **`sharpshooter.model`, `sharpshooter.minPromptLength`, `sharpshooter.intervalMinutes` and the role `smol` count only from the user** when prompts are sent for this. In omp a project can choose who gets them.
- **A `sharpshooter.model` that cannot be used is not replaced.** Nothing is remembered then, and the log says why. omp asks `smol`, which may be another provider.
- **Only what you have typed is looked through.** omp also takes prompts that a program or another agent has written in your name, the text of a command file (`/name`, also one of the project), what an extension has made of your words, and a first prompt with a file (`@file`) or piped text in front. A repository could write a decision into all later prompts that way. The mark for it is lost when a session is opened again; earlier prompts then only help to understand the next one, and no evidence is taken from them.
- Known secrets are placeholders in what is sent and in what is written down. omp sends the prompt as it is, and writes the user's words down with only what looks like a credential removed.
- With `--no-tools` nothing is remembered, as nothing is read.
- The end of a session waits up to 1.5 seconds for the last prompt, as in omp. A second Ctrl+C or a signal ends that at once; omp waits on. What was not finished is left out as a whole. `omb -p` prints the answer after that wait.
- What looking through a prompt has cost hangs in the session file on the entry of that prompt, in omp on the entry before it.
- **What you or a tool have written into the three files while the model was rewriting them stays**: omb then writes nothing, keeps the queue and tries again after the interval. omp writes over it. **A file that is there and cannot be read** stops the rewriting before a model is asked. omp takes it for an empty one and writes over it.
- `lastResult` and the new files are on the disk before the queue is removed. omp leaves that to the system.
- A file of decisions that cannot be read is a line in the log, and the others are used. In omp no prompt can be made then.
- **`/memory clear` works under the lock of the rewriting**, so it does not run while an omp or omb rewrites the files: it says so and changes nothing. omp removes the whole directory at once; a model that is still writing brings the old text back. omb removes the queue, the three files and the state of this one project, and what an omb that was killed has left of a rewriting, and leaves the lock and what it does not know. The next prompt no longer has it; what runs at that moment does. Of a link only the link goes, as in omp. What is found in a prompt that this session was still looking through is dropped; in omp, and when another omb looks through one at that moment, it comes into the empty queue afterwards.
- `/memory sync` says what came of it: how many decisions, that none was waiting, or why it failed. omp says "Memory consolidation ran." in any case. The words come when the model is done, and the session goes on meanwhile.
- `/memory` for a backend that omb lacks says that, and `/memory mm` is not there.
- A block that is cut in the middle of a character outside of the first plane loses the half that omp keeps.

## How the text of others gets into the prompt

The block stands in the system prompt without a mark that it is data, as in omp: "follow them unless the user overrides". The files are in the user's own directory; nothing that a repository brings along is read as a memory. But they are written by a model that reads what the user typed, and `AGENTS.md` and `CLAUDE.md` of the project. So a project can try to get a sentence into them that stays after its files are gone. What omp has against it: a decision needs words that the user has typed, and the model is told to leave out what the project's files say already. omb also asks you before one of its own tools writes there, in every mode but `yolo` (`packages/ca_builder/PARITY.md`); a command that your rules allow is not covered.

## Upstream's tests

| File | Here |
|---|---|
| `sharpshooter-backend.test.ts` | the block is recorded with 13 sets of files, the pages of `/memory` with 3 |
| `sharpshooter-extract.test.ts` | recorded: 14 conversations and 6 answers of a model |
| `sharpshooter-consolidate.test.ts` | recorded: 24 queues and answers, 9 states, 7 budgets |

`packages/omb/oracle/memory_writes.py` compares real programs, and lets two omb and one omp work on the same files at the same time.

The recorder runs offline in a scratch directory `S` with the published packages in `S/node_modules`, and with `packages/ca_memory/oracle` and `packages/ca_contract_data/oracle/scratch_only.ts` at the same places in it:

```sh
cd $S && <omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S OUT=<omb>/packages/ca_memory/fixtures/sharpshooter.json XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install test ./packages/ca_memory/oracle/sharpshooter.test.ts
```
