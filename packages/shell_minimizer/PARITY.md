# Parity with upstream

Upstream: `crates/shell/src/minimizer.rs` and `crates/shell/src/minimizer/`. All filters, all 67 files of `defs`, the pipelines, the settings and the plan of a chain are here.

## How it is checked

- `fixtures/upstream.jsonl.gz` has every call that upstream's own tests make, 1,852 from 791 tests, with what upstream's code returned (`oracle/record.py`). `upstream_tests.blood` makes the same calls and compares the whole result, not only what the test asserts.
- `fixtures/fuzz.jsonl.gz` has 2,949 more calls: inputs of the same tests with lines dropped, repeated, moved, cut or mixed, the inputs of the tests in `defs` changed in the same way and put through `apply`, and commands with changed words (`oracle/fuzz.py`). Once, outside of the tests, 20,000 calls of the filters and the plan and 22,118 with `apply` as well gave the same results.
- Upstream's `tests/minimizer_fixtures.rs` with its 20 cases, and its tests that make no such call, are in `minimizer_tests.blood`.

## Tests not ported

- `normalizes_windows_executable_path`: Windows only.
- `with_ascii_lowercase_matches_to_ascii_lowercase_across_stack_limit`: a buffer that does not exist here.
- `long_line_collection_matches_std_lines` compares with Rust; its calls are in the fixture.
- Calls of 11 small predicates that are part of a larger function here (`NO_TWIN` in `upstream_tests.blood`). The calls of the filters go through them.

## Differences

- `HOME` and `OMP_MINIMIZER_LEGACY_FILTERS` come from the caller. Upstream reads the environment itself.
- `unknown_command_count` is not here. The caller sees `filter == "unknown"` and can count.
- `aws`: a time before 1970 in a log event is written as a date; upstream's arithmetic wraps and gives none. Numbers in tables are written as AWS wrote them; upstream prints `1e3` as `1000.0`.
- JSON with the same key twice in one object: the first counts here, the last upstream.
- The words of a TOML error in the settings file, which goes to standard error, differ.
