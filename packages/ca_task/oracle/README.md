# Oracles

| Script | Writes | Used by |
|---|---|---|
| `task.ts <out> [rounds] [seed]` | `../fixtures/task.jsonl` | `upstream_tests.blood`; another file with `OMB_TASK_CASES` |
| `pools.test.ts`, a test of Bun, writes to `POOLS_OUT` | `../fixtures/pools.jsonl` | `pool_tests.blood` |
| `addresses.ts <out> [rounds] [seed]` | `../fixtures/addresses.jsonl` | `addresses_tests.blood`; another file with `OMB_ADDRESS_CASES` |
| `prompts.py`, from the root of the repository, reads the checkout in `~/.cache/omb/oh-my-pi` | `../prompts.blood`, `../name_words.blood` | the package |

`task.ts` and `addresses.ts` run upstream's own code from its published package. They run only inside of `scripts/offline`: an agent that starts by mistake would send requests with whatever login upstream finds, such as the role of a machine at AWS. Its sessions may start no agents either.

`addresses.jsonl` was recorded from 19.8.11 with the `session/transcript-view.ts` of 19.9.1 in place of its own, the only part of these answers that changed. `views.ts` of `ca_sessions` was run in the same way.

`S` is a new directory outside the repository:

```sh
mkdir -p $S/home && cp packages/ca_task/oracle/task.ts $S && cd $S
echo '{"private":true,"dependencies":{"@oh-my-pi/pi-coding-agent":"19.8.11"}}' > package.json && bun install
<omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install task.ts task.jsonl
```
