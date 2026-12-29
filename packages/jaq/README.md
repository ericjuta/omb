# omb_jaq

The jq language for omb: parser, compiler, evaluator, standard library and JSON values. It is a port of the crates `jaq-core`, `jaq-std` and `jaq-json` as omp vendors them, which follow jq 1.8.2 down to the texts of errors. The `jq` command is a package of its own, `omb_builtins_jq`, on top of this one; `Heap.dump` writes values as it does (`jv_dump_term`, its colors included). `PARITY.md` lists what differs from upstream.

```blood
fn first_name(json: str) -> Option<str> needs { omb_jaq.Host, omb_jaq.CMath, omb_onig.Onig } fails { omb_jaq.Rejected, omb_jaq.ReadError, omb_jaq.Exn } {
    let h = omb_jaq.Heap.new(omb_jaq.DEFAULT_MEMORY)
    let program = provide { omb_jaq.Modules.Nowhere } { omb_jaq.compile(mut h, "", ".[0].name", omb_jaq.Options { filters: omb_jaq.jq_filters() })? }
    let input = omb_jaq.parse_single(mut h, json)?
    let run = omb_jaq.Run.new(mut h, program, [], input)
    let .Some(name) = run.next(mut h, program)? else { return .None }
    .Some(std.text.from_utf8_lossy(h.text(name) ?? []))
}
```

- All values of an evaluation live on a `Heap`, and a `Val` is a plain name for one. Values that nothing names are collected between two steps of the evaluator, so pin what has to outlive the next call of `Run.next` or `Parser.next` (`Heap.pin`). A heap serves one evaluation at a time.
- `Run.next` gives one result and computes nothing in advance. Drop the `Run` to stop. An error does not end an evaluation, but `jq` stops at the first one.
- `Host` is what an evaluation asks of its program: whether to stop, the time, the time zone, further inputs, and the filters of the `jq` command (`jq_filters` lists them; `debug` and `halt_error` are needed by the definitions).
- `Modules` reads imported modules and data files. `Rejected.text` prints what is wrong with a program as jq does.
- `Parser` reads JSON piece by piece, with jq's options for streams and sequences. When it fails with `ReadError.Memory`, `Heap.reclaim` may make room for the next call to go on.
- `Heap.push_value` prints with indentation, sorted keys and colors, however long the text gets: a small value whose parts are shared can have a text of terabytes. `Heap.dump` and `Heap.dump_part` write a value in parts of 64 KiB and count its text as memory, and so does `Heap.json`, which also notices cancellation. Use these for values that a program made.

## Limits

Programs may come from a model, so none can take the process down:

| What | Limit | Ends in |
|---|---|---|
| calls within each other | 524,288 | an error, `filter recursion too deep`, that programs can catch |
| nesting of JSON text, comparison, printing | 10,000 | jq's errors |
| nesting of programs | jq's parser stack, 10,000 | `memory exhausted` |
| memory for values, texts and unfinished input | `Heap.new(limit)` | `Exn.Memory`, which programs cannot catch |
| time | none; `Host.is_cancelled` and the cancellation of the task | `Exn.Stopped`, checked every 1,024 steps and within long filters |

Nothing recurses on the thread's stack by the depth of values, programs or calls. A regular expression runs to its end; Oniguruma gives up after 10 million retries at one place.

## Numbers

A number keeps the form it was written in until something is computed with it, so big integers and trailing zeros survive. Arithmetic is on doubles. The functions jq takes from the C library come from there where upstream does so (`CMath`), and from a port of Rust's `libm` 0.2.16 otherwise (`libm.blood`).

## Files

`lex`, `tables`, `parse`, `konst`, `syntax`: the parser, with jq's Bison tables. `load`, `compile`, `term`: modules and compiled programs. `frame`, `step`, `update`: the evaluator, assignments last. `quick`: terms with at most one result, which run without frames. `heap`, `num`, `compare`, `ops`, `access`, `sort`: values. `read`, `write`, `msg`: JSON and messages. `native`, `natives`, `math`, `libm`, `regex`, `time`: the standard library.

## Tests

- `fixtures/jq-1.8.2` is jq's own test suite.
- `fixtures/programs.jsonl` holds 19,036 programs and inputs, mostly generated, with what upstream makes of them, errors included; `fixtures/new_york.jsonl` has dates in another time zone. To make them again, copy `crates/vendor/jaq-{core,std,json}` of upstream's checkout into a copy of `oracle/` as `vendor/`, build it with `cargo build --release`, and run `python3 generate.py target/release/jaq-oracle > programs.jsonl`. `jaq-oracle bench program file` times upstream.

## Licences

jaq is under the MIT licence (`LICENSE-jaq-MIT`), jq and its tests under the licences in `fixtures/jq-1.8.2/COPYING`, and `libm.blood` under those in `LICENSE-libm`.
