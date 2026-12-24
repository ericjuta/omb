# omb_builtins_clean

`strings`, `column` and `env` as in-process utilities of the shell. Upstream's `strings.rs` and `column.rs` follow GPL sources, and the lane that wrote these files never read them or `env.rs`; [PARITY.md](PARITY.md) says what they were written from.

## The rows of the table

`omb_builtins` has these:

```blood
"strings" => .Some(omb_builtins_clean.strings_utility()),
"column" => .Some(omb_builtins_clean.column_utility()),
"env" => .Some(omb_builtins_clean.env_utility()),

"strings" => run_rewritten(u, move inv, { argv => .Ok(omb_builtins_clean.rewrite_strings(argv)) }) { move m, mut host => omb_builtins_clean.run_strings(m, mut host) },
"column" => run_utility(u, move inv) { move m, mut host => omb_builtins_clean.run_column(m, mut host) },
"env" => omb_builtins_clean.run_env(move inv),
```

`run_env` takes the whole invocation: `env -S` puts the shell's variables into its arguments before they are parsed.

## Tests

`fixtures/<utility>.txt` has calls that upstream's code answered. `oracle/prepare.py` says how to build the program that answers them, and `oracle/cases.py` writes more:

```sh
python3 oracle/cases.py 1000 7 > in.jsonl
scripts/offline HOME=OUT/home OUT/omp/target/debug/clean-oracle OUT/work < in.jsonl > out.jsonl
python3 oracle/record.py in.jsonl out.jsonl OUT/work FIXTURES
OMB_CLEAN_FIXTURES=FIXTURES scripts/pkg test builtins_clean -k recorded
```
