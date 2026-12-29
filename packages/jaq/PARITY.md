# Parity with upstream

| | |
|---|---|
| Port of | `crates/vendor/jaq-core` 3.1.2, `jaq-std` 3.0.4 and `jaq-json` 2.0.3 with upstream's changes, and `tonumber`, `@csv`, `@tsv`, `builtins` and the texts of compile errors from `crates/builtins/src/jq.rs` |
| Same as upstream | results, their order and error texts for 19,036 programs, 88 dates in New York's time zone and jq's suite (879 tests) |

## Tests

| Crate | Upstream | Here |
|---|---|---|
| `jaq-core` | 6 | 6 |
| `jaq-json` | 18 | 17 in 12 tests, 1 dropped |
| `jaq-std` | 0 | |

Dropped: `val_send_sync`, as a `Val` is a plain copy. `hash_nums` compares numbers instead of their hashes, which do not exist here. The three tests of `ValueUpdate`, an interface that has no counterpart, are written as programs. `tco` compares how many calls of each kind a program has instead of their order in upstream's table. `deep_drop_shared` became a test of the collector.

The tests of the `jq` builtin that are about the language are here as well. Those about options, files and output belong to the command.

## Differences

- Values are collected instead of counted. Changing a value still takes one step, whoever else holds the old one: see `heap.blood`.
- Memory has a limit, by default 4 GiB for values, for the text that a filter such as `tojson` makes of one, and for input whose end is not read yet. Upstream has none. Sizes are estimates.
- `filter recursion too deep` comes at the same number of frames, 524,288, but a call takes fewer of them than upstream, which also spends some on `|`, `if` and `as`. Recursion that ends there may go deeper here before it is an error.
- Cancellation is an outcome of its own, `Exn.Stopped`. Upstream ends the results as if there were no more. It is noticed within long filters too, such as `sort`, `contains` or `tojson`; a regular expression and a filter that reads one string, such as `fromjson` or `split`, run to their end.
- A number in a program whose exponent is out of jq's range is the one that jq 1.8.2 makes of it, as in JSON and for `tonumber`: `0e99999999999999999999` is `0E+999999999` and `1e-99999999999999999999` is `0E-1147483646`. Upstream prints `0E+9223372036854775807` and `1E-9223372036854775807` for these two in a program.
- `now`, the time zone and the next input come from `Host`; upstream's crates ask the system.
- A program is compiled together with all built-in definitions each time, as upstream does. That takes about 1 ms.

## Missing

- The search for modules and data files in directories (`-L`, `~/.jq`, `$ORIGIN`) and the filters that `jq_filters` lists, except `tonumber`. They are part of the `jq` command. Its layer for `Modules` can follow the one in `jq_suite_tests.blood`.
- A `Host.local_offset` for the system's time zone.

## Speed

A JSON file of 32 MB with 150,000 records, release builds, best of five runs on a busy 8-core machine, in milliseconds. The columns are for evaluating the program on the parsed file.

| Program | upstream | here |
|---|---|---|
| `.[] \| .name` | 385 | 76 |
| `[.[] \| select(.active and .score > 500) \| {id, city: .address.city}]` | 1,139 | 212 |
| `group_by(.address.city) \| map({city: .[0].address.city, n: length})` | 2,312 | 1,226 |
| `[.[] \| .tags \| join(",")]` | 3,409 | 516 |
| `map(.score \|= . * 2)` | 756 | 211 |
| `[.. \| numbers] \| length` | 10,435 | 4,225 |
| `[paths(type == "string")] \| length` | 19,589 | 6,845 |
| `[.[] \| select(.name \| test("^alpha.*beta"))] \| length` | 1,888 | 668 |

Parsing the file takes 0.6 to 1.1 s here and 0.7 to 1.7 s upstream; printing 29 MB takes 148 ms and 635 ms.
