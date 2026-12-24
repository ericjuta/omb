# Recording upstream

`record.ts` copies upstream's packages from the checkout `OMP` into a scratch directory and runs them there with Bun 1.5.0. Its first comment has the command. It writes into `../fixtures`:

| File | Made by | Holds |
|---|---|---|
| `tools.json` | `tools.ts` | the tool definitions of the MCP server |
| `suite.jsonl.gz` | `suite.ts`, `trace.ts` | one line for each test of upstream |
| `random.jsonl.gz` | the same, from `random.test.ts` | random work; `RANDOM_SEED` changes the numbers |
| `suite_skipped.txt` | `suite.ts` | upstream's tests that are not recorded, with the reason |

`record.ts bench` records nothing. It prints how long upstream takes on a bank of `BENCH_ROWS` memories (50,000); `../bench_tests.blood` tells how to time this package.

`ONLY=<part of a file name>` records only those tests and leaves `suite.jsonl.gz` alone. Pass both variables to `scripts/offline`.

A line has the `steps` of a test (`f` the function, `self`, `a` its arguments, `r` its answer or `e` its error, `t` the clock, `env` what changed in the environment) and the calls it made to `models`. `db.dump` steps hold all rows of a store.

## What is not as in a real run

- The clock stands still and moves one second with every step (`home.ts`).
- Ids are made from a counter that starts at 1 in every test, not from random numbers.
- `pi-natives` is replaced: `mmrRerankIndices` and `vectorIndexTopK` are written in TypeScript in `upstream.ts`. `omb_natives_text` compares the real ones.
- Times that SQLite writes itself are not compared.

No request leaves the machine: the tests replace `fetch` or serve on 127.0.0.1. The home directory is a scratch one; `home.ts` ends the process otherwise.
