# Parity of omb

See `PARITY.md` of `ca_cli` for the command line, `ca_print` for the output, `ca_session` for the course of a session and `ca_builder` for the prompt and the tools.

// hint: Structural change (rename/retype). Check callers of this entity.
Missing as a whole: most of the terminal interface (`packages/ca_tui/PARITY.md`), all subcommands but `login` and `ps` (`omp models`, `omp stats`, ..), RPC, ACP and extensions. What a command leaves running with `&` goes on after omb, as in omp; but omp tells the model of it.
## Agents and jobs, compared with omp

13 scenarios of `oracle/replay.py` (`jobs_*`, `agents_*`) run both programs against the same script. What the model and the user see differs in this:

| Where | omp | omb |
|---|---|---|
| All | asks a model how hard an agent with the level `auto` thinks, and shows the level in the result (`model=".. :low"`) | does not ask, so there is one request less for each agent |
| All | leaves its worker daemon running | starts a daemon only for a service, and it ends 3 seconds after the last one |
| System prompt, `wait`, `proc://` | name other omp processes and changing an agent's model | leave them out |
| `agents_ask` | the agent of a session that asks runs `bash` without a question | the call is refused |
| `agents_cap`, `agents_cap_both` | neither stops the question how hard an agent thinks at the limit, nor counts what it costs: `classifyDifficulty` gets no cost gate. So omp spends more than its message says | does not ask. The other requests are the same ones: each goes out while less than the limit has been paid. Agents that ask at the same time may pass it together, in both programs |
| `agents_talk` | when the next `wait` comes at once, it can miss that the agent has begun its turn: it says that the agent gave no answer, and the answer follows as a message | the turn is a job as soon as the message is delivered, so `wait` returns the answer |
| `jobs_wakes`, `jobs_wait` | the output of a command that ran out of time ends where it was | the host's bash adds a line such as `Terminated  sleep 30` |
| `jobs_wakes`, `jobs_wait` | keeps the last result of the call in the entry `job_result`, and shows it on the card of the call | does not |
| `jobs_end` | tells the model which programs a command has left running with `&`, as jobs | does not. Both leave them running |
| On the terminal | a card for `task`, with the state and cost of each agent; `✘ Background job failed [bash] ..` | one line with the arguments; `Background job .. failed in ..` |
| JSON output | more updates of a running command, `trace`, and job widgets | fewer updates |

`agents_end`, `agents_late`, `agents_nowait`, `agents_read`, `agents_schema`, `agents_two` and `jobs_kill` have no other differences.
