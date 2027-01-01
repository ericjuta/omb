# Parity of omb_ca_memory

Upstream is omp 19.9.1, `packages/coding-agent/src/{memory-backend,sharpshooter,mnemopi,hindsight,memories}`. The fixtures were recorded with 19.8.11 and Bun 1.5.0; what has changed since, `hindsight/operations.ts` and the warnings about mental models, has tests of its own.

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
| Asks a model | `sharpshooter.model`, else `smol` | the role `memory` (`smol`), or `mnemopi.llmBaseUrl`; embeddings on the machine, at `mnemopi.embeddingApiUrl` or at OpenRouter | `default` for each session, `smol` (else `default`) for the whole | the server's own |
| Costs | one short request for each prompt of 16 characters or more, up to 2,048 tokens of answer; one with all files, `AGENTS.md`, `CLAUDE.md` and the queue when it is not empty, up to 32,768 | one for each stored text, and embeddings | at a start up to 8 requests (`memories.stage1Concurrency`) with up to 4,000 tokens of an old session each, then one with up to about 32,000 | outside of the session |
| Tools | none | `recall`, `retain`, `reflect`, `memory_edit`, `learn` | `learn` | `recall`, `retain`, `reflect`, `learn` |
| Here | all of it | all but what stands below | all of it | all but what stands below |

What the project asks for and does not get is a warning at the start.

## Missing

- `mnemopi`: embedding models on the machine, so with omp's defaults memories are found by their words only (a warning at the start says so); the notice when an address for embeddings does not answer, which is a line in the log.
- `hindsight`: an agent that `task` starts does not get the mental models and what was found for the session, only how to use the tools; settings that are changed while a session runs count from the next session on; the notice in a conversation when something fails in an agent.

## Differs

With `OMP_UNTRUSTED_PROJECT=1` the model that works decisions into the files does not get the project's `AGENTS.md` and `CLAUDE.md`. In omp it does.

**Known secrets** are below those that omb hides from models too, and `secrets.enabled` says which. With `auto`, the default, these are only the ones with a name, once the session uses them. The value of a variable such as `MY_API_TOKEN`, or one of `secrets.yml`, is then not known: when you type it, or the agent repeats it, it goes to the model, and also to the model or the server of the memory, and is stored there in clear. With `on` these are placeholders too. What has the shape of a known key, such as `ghp_...`, is taken out of all that is stored and of all that a Hindsight server gets, in both modes. **With `auto` a key that you type can still go out in clear**: to the model of the conversation, to that of `sharpshooter`, and to the server for embeddings when `mnemopi` searches with your prompt. That server is `mnemopi.embeddingApiUrl` (or `MNEMOPI_EMBEDDING_API_URL`, `OPENROUTER_BASE_URL`). Without an address it is OpenRouter when `mnemopi.embeddingModel` begins with `openai/` or has `text-embedding` in it, or when `MNEMOPI_EMBEDDINGS_VIA_API` is set. Otherwise there is none, and nothing goes out for embeddings.

- **`memory.backend` counts only from the user**: his settings, `--config` and the command line. A project can say `off`, and nothing else. In omp a project's `.omp/config.yml` can turn on a memory that sends your prompts to a model or a server.
- **A call that the model writes as text** records decisions, whatever `tools.textToolCalls` says, because nothing runs and each needs words of the prompt to prove it. It replaces files only when that setting is on; without it the queue waits and the log says why. omp at 19.9.0 refuses both, and drops the decisions without a word.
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
- A block that is cut in the middle of a character outside of the first plane loses the half that omp keeps.


## Differs: `mnemopi`

- **Which bank, which file and who is asked counts only from the user**: `mnemopi.dbPath`, `bank`, `scoping`, addresses, keys and models. In omp a project's settings can send every text that is stored, and every query, to an address of its choice, or read the bank of another project. A project can only turn `autoRecall` and `autoRetain` off.
- **`mnemopi.recallRelevance` and the role `judge` for it count only from the user.** In omp a project can have your memories sent to a model of its choice. With `models.offline` or `models.noJudge` a project can only forbid other providers than that of the conversation. When the judge fails, the notice stands in the conversation as information, in omp as a warning. Judges that run on the machine do not exist in omb.
- What is recalled for the summary of a compaction goes to whoever writes it, also to a `compaction.remoteEndpoint` that you have set, as in omp. Known secrets in it are placeholders.
- **`mnemopi` keeps to the cost limit too** (`session.maxCost`, `--max-cost`). At the limit omb asks neither the address for vectors nor the memory's own model (`mnemopi.llmBaseUrl`), and says so once. An address to which no key goes, such as your own Ollama, costs nothing and is asked all the same, unless an answer has named a cost. Memories are kept and found by their words; one that was kept without a vector gets it from the next session that is below its limit, which pays for it. Below the limit an answer counts when it names its cost, or when the catalog has the model's price. omp neither counts nor limits these requests.
- **A key goes to its own provider.** Without `mnemopi.embeddingApiKey`, omp sends `OPENROUTER_API_KEY`, else `OPENAI_API_KEY`, to whatever address `mnemopi.embeddingApiUrl` has. omb sends the first one only to OpenRouter and the second one only to OpenAI.
- **Only what you have typed is kept as your words**, as with `sharpshooter`: no command files, no words of extensions, no text that was piped in. A prompt with a file (`@file`) or piped text in front is not stored, with your own words in it. It is searched with when it is the first one of a session or the last one before a summary. The beginning of its text then goes to the server for embeddings, if there is one (see above), and to the judge when `mnemopi.recallRelevance` asks one. omb counts from when the session was opened. What a session that crashed had not stored is not stored later, because its file does not say who wrote what.
- Known secrets are placeholders in what is stored, searched with and asked. omp only removes what looks like a credential. A memory that omp has stored with a secret in it, or omb before you named the secret, keeps it in the bank. The engine makes facts and gists of such a text by patterns, and shortens old summaries, by itself: a piece of the secret can be left in them, and omb does not recognize that any more.
- **`retain`, `learn` and `memory_edit` ask like a write**, since what they store comes back in later prompts. **`forget`, and `update` with another text, ask each time**, in every mode but `yolo`, and say that there is no copy. An `update` of only the importance is a plain write. The question for `memory_edit` has the text of the memory, not only its id. In omp they count as reading, but for `scope: global`.
- A memory cannot end the block that it stands in: `</memories` in its text is `&lt;/memories`. In omp what follows it stands in the system prompt like omp's own words.
- When the model of the role `memory` fails, or there is none, those are asked that you have named for it in `retry.fallbackChains`. Without such a list omp goes through its own one, which can hold models of other providers; omb leaves the memory without facts then, and says why in the log.
- **`/memory clear` leaves the bank that all projects share**, unless `mnemopi.scoping` is `global`, and says so. omp deletes it too, also with `per-project`, where it belongs to other sessions altogether. **A bank that another omp or omb has open is not deleted**: omb says so and changes nothing, also in the other banks of the project. omp deletes the file under it, and that process stores into nothing from then on.
- What was said before `/memory clear` is not stored afterwards, but for a prompt that the agent is working on at that moment. omp starts over with it. A session that is opened again does not get back what was recalled before; in omp the old text stands in its prompt again, with a note that it is gone.
- An agent has the banks of the user's session, and connections of its own. What it stores is looked through by a model before its tool answers.
- With `offline` nothing is sent for vectors. omp still sends to the address of the session's own model.
- `/memory sync` says "Memory consolidation ran." when it is done, or why it failed. `/memory diagnose` looks only into banks that the project uses; omp also finds eighteen things missing in the shared one with `per-project`.

What the settings mean is as in omp, and so are the files: both programs can use the same banks at the same time (`packages/mnemopi/PARITY.md`).


## Differs: `local`

- **How much is sent, and to whom, counts only from the user**: all settings `memories.*` and the roles `default` and `smol`. In omp a project's settings can choose the model that reads earlier sessions, and these are those of all projects.
- **Without a role `default` in the user's settings no earlier session is looked through.** omp takes the model of the conversation then, or the first one that it knows.
- **What looks like a credential is taken out before a model reads an earlier session**, and known secrets are placeholders, also in what the file of a session notes of the memory. omp only cleans the answer.
- **A run without a screen (`-p`) looks through nothing.** It is over before the models have answered, and in omp each such run pays for the same sessions again. It has the memory in its prompt, and `learn`.
- The files are read at the first prompt, not at the start. So a memory that was written meanwhile is in the prompt at once. Afterwards the session keeps what it has, also when it is opened again, as in omp.
- **A link in the place of `skills/` or `rollout_summaries/` is replaced, and what it leads to stays as it is.** omp writes and deletes in the directory that it leads to. Both directories are written whole before the old ones go. Files that neither program puts there stay, as in omp.
- **`/memory clear` lasts**: the earlier sessions of the project count as looked through until they go on, and the answer says so. In omp the next start looks through all of them again and writes, and is paid for, the same memory.
- An answer that comes when the memory has been cleared, or when another program has taken over the work, is thrown away. omp writes the files first and looks afterwards.
- A session whose id could lead out of the directory is left out.
- `/memory enqueue` and `/memory sync` say that the next session does it. omp says "enqueued" to the first one and "ran" to the second one, and does the same.
- **One of omb's own tools asks before it writes into the directory `memories`**, since that text comes back in later prompts. omp does not ask.
- omb never runs a file of `skills/*/scripts`, and none is made executable.

The jobs are in omp's own tables of `agent.db`, so an omp and an omb share them and none is done twice.

`hindsight`:

- **Which server, which bank and with which token counts only from the user**: all settings `hindsight.*`. In omp a project's settings can send all that is said to an address of its choice, or write into the bank of another project. A project can only turn `autoRecall` and `autoRetain` off.
- **What is sent is without known secrets and without what looks like a credential**, also the conversation and what is searched with. The token of the server is taken out in every mode. **With `secrets.enabled: auto` the values of your variables are not known secrets** (see above), and a server keeps what it gets. omp cleans what the agent stores and the last words of a session, but sends the rest of the conversation as it is.
- A name and a password in `hindsight.apiUrl` do not get into the session file, which says for which server something was recalled; omp writes the address there as it is.
- **Only what you have typed is sent as your words**, as with `mnemopi`: a prompt with a file or piped text in front is not stored, and your own words in it are not either. The answer to it is, together with another prompt that you have typed. **But omb searches with such a prompt** when it is the first one of a session or the last one before a summary: up to `hindsight.recallMaxQueryChars` characters of it (800), beginning with the text of the file, go to the server. So they do in omp. omp also sends what commands, extensions and other agents have said in your name.
- **All that is stored goes through the outbox** (`<agent dir>/hindsight-outbox/`, in omp's format), and one task sends it. omp sends the conversation beside it, and what fails then is lost until the next stretch, or for good at the end of a session. So with a server that is away nothing is lost, and both programs send what the other one has left. The outbox is sent at once and looked at every 30 seconds for what agents have put there; omp waits 5 seconds for more first.
- **A session that is opened again has a document of its own on the server** (`<session>-from-<number of the first new prompt>`), because omb does not know which of the older messages you have typed. omp replaces the document of the whole session. With `hindsight.retainMode: last-turn` a document is named by the turns in it, in omp by the time.
- The same words of the agent in the same session are one memory, also when it stores them twice.
- The mental models are read first, and then the bank is made and gets the models that it lacks. omp makes them first; new ones are empty at that moment anyway. A text of the server cannot end the block that it stands in.
- **`/memory clear` ends the memory of the session** and says that everything stays on the server. In omp it does that too, but only the log says so.
- `/memory sync` sends what waits, and the conversation after the next answer.
- With `models.offline`, or when `hindsight.apiUrl` is no address, nothing is remembered, and a warning at the start says so.
- **When the server could not work on what it had taken, omb names only the id of that work.** The server's own words can quote the conversation; omp shows them. The notice names the first id, and the log all of them. A mental model that is refreshed no more is named by its id alone, as in omp, without known secrets.
- What has failed is told when omb learns of it, and once in each session for a mental model. omp waits with a mental model until the next prompt.
- omb asks about such work one by one, for up to ten seconds, and stops after eight questions in a row without an answer; omp asks eight at a time. A session that begins to end breaks such a question off and leaves the ids for the next one. After `/memory clear` nothing is asked. When the ids could not be written down, only the log says so.
- When the list of mental models was too slow for the prompt, omb asks once more for it without their texts, also with `hindsight.mentalModelAutoSeed: false`. omp waits on for the first answer.
- A file in the outbox may be lost with the power; omp waits for the disk each time.
- Of what is put aside only the files of memories go after 30 days. omp removes everything in that directory.
- `retain` and `learn` ask like a write, in omp only for `scope: global`. **One of omb's own tools asks before it writes into the outbox**: what is there is sent as a memory.

## How the text of others gets into the prompt

The block of `sharpshooter` stands in the system prompt without a mark that it is data, as in omp: "follow them unless the user overrides". The files are in the user's own directory; nothing that a repository brings along is read as a memory. But they are written by a model that reads what the user typed, and `AGENTS.md` and `CLAUDE.md` of the project. So a project can try to get a sentence into them that stays after its files are gone. What omp has against it: a decision needs words that the user has typed, and the model is told to leave out what the project's files say already. omb also asks you before one of its own tools writes there, in every mode but `yolo` (`packages/ca_builder/PARITY.md`); a command that your rules allow is not covered.

What `local` keeps was written by models that have read earlier sessions, also what tools have returned in them: files, pages, output of programs. So a sentence that somebody has put into a repository or a page can get into the summary, and stands in the system prompt of later sessions of the same project. That is so in omp too. The prompt calls it advice that is never enough as proof, and it is kept for each project alone. Read it with `/memory view`.

What `mnemopi` recalls is called background knowledge and not instructions, in the block and in the prompt. The answers of the agent are kept with your words, and they can quote a file or a page of a project. Facts are taken from your words alone.

What a Hindsight server says stands in the system prompt too: its mental models, which it writes by itself out of all that it was given, and what it finds for the first prompt. The prompt calls both background knowledge that may be wrong. Whoever can write into the bank can write there: with the default `per-project-tagged` that is every program that uses the same bank, and memories without a tag reach all projects.

## Upstream's tests

| File | Here |
|---|---|
| `sharpshooter-backend.test.ts` | the block is recorded with 13 sets of files, the pages of `/memory` with 3 |
| `sharpshooter-extract.test.ts` | recorded: 14 conversations and 6 answers of a model |
| `sharpshooter-consolidate.test.ts` | recorded: 24 queues and answers, 9 states, 7 budgets |
| `mnemopi-*.test.ts`, `memory-tools.test.ts` | recorded: 120 names of banks, 200 queries, 10 conversations as they are stored, the tools with 16 calls in each of the three scopings, the first prompt, and the same session opened again |
| `hindsight-*.test.ts` | recorded against a server on loopback: 48 names of banks, 5 of outboxes, all requests with their texts, the files that wait, 9 failures, 60 blocks of mental models, the seeds, 6 comparisons, queries of up to 500 tokens, the first prompt |
| `hindsight-operations.test.ts`, `hindsight-paused-mental-models.test.ts` (19.9.1), and what `hindsight-auto-retain.test.ts`, `hindsight-outbox.test.ts` and `hindsight/client.test.ts` have of it | `operations_tests.blood`, against a made-up server. Not ported: two lists that overtake each other, and one that comes after a newer request began ("does not let an older load ...", "drops an older list ..."), because one task asks for them, one after another; the waits of 1 second up to 30 minutes between two questions; "records a subagent retain for the parent to monitor", because only the session sends; "does not reject when polling cannot resolve an invalid Hindsight URL", because such an address turns the memory off; "records accepted operation ids before deleting the outbox event", which replaces a method |
| `memories-*.test.ts`, `memory-storage.test.ts` | recorded: 6 session files with 18 limits, 8 blocks, 20 stories of sessions, answers, files and tables |

`packages/omb/oracle/memory_writes.py` compares real programs, and lets two omb and one omp work on the same files at the same time. `memory_banks.py`, `memory_files.py` and `memory_server.py` beside it do that for `mnemopi`, `local` and `hindsight`.

The recorders run offline in a scratch directory `S` with the published packages in `S/node_modules`, and with `packages/ca_memory/oracle` and `packages/ca_contract_data/oracle/scratch_only.ts` at the same places in it:

```sh
cd $S && <omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S OUT=<omb>/packages/ca_memory/fixtures/sharpshooter.json XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install test ./packages/ca_memory/oracle/sharpshooter.test.ts
```

`mnemopi.test.ts` makes `mnemopi.json`, `local.test.ts` makes `local.json` and `hindsight.test.ts` makes `hindsight.json` in the same way.
