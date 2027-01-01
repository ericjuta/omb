# Parity of omb_builtins_jq

Port of `jq.rs` and `jq-help.txt` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11). The language is `omb_jaq`, whose own differences are in `../jaq/PARITY.md`.

## What the shell changes

- `env` and `$ENV` are the shell's exported environment, as upstream's.
- `~/.jq`, `~/` in the search list and `$ORIGIN/` take the shell's `HOME` and the directory of the omb program. Upstream takes the `HOME` of its process and the directory of its program.
- `now`, `localtime`, `mktime` and `strftime` take the zone of the shell's `TZ`, as `date` and `ps` do. Upstream takes the zone of its process.
- A cancelled `jq` ends with status 130, as every utility of the shell that does not report its own end. Upstream's returns jq's status for what it wrote before.
- Words of the command line that are not UTF-8 are read with replacements, operands included. Upstream keeps the bytes of file operands.

## Different from upstream

- A program has 1 GiB of memory for its values (`omb_jaq`'s heap), less than `omb_jaq`'s default of 4 GiB: jq runs inside the shell's worker, together with the other utilities of that worker, and the system ending the worker for its memory would end them all. What `-s` collects, a string, line or text whose end is not read yet, the contents of `--rawfile`, `--slurpfile`, `-f` and data files, and the text that a filter makes of a value count too. Sizes are estimates, and one step of a program can take a few times as much for a moment. Upstream's process would be ended by the system or keep going.
  - A value that a program makes and that does not fit ends the input it works on with the error `Out of memory`, status 5. The next input follows.
  - An input that does not fit ends the run with `jq: error: Out of memory`, status 2. For `input` and `inputs` it is the error of the program, status 5. What earlier inputs left behind is collected first and does not count.
- File operands are read in pieces as values are asked for, like standard input and as jq does. Upstream reads each whole. An operand that fails after a part of it was read is reported as jq does (`jq: error: Input/output error`), and that part counts; upstream reports `Could not open file` and uses none of it.
- `--run-tests` reads standard input to its end before the first test. Upstream reads it as the tests go.
- What a filter writes to standard error (`debug`, `stderr`, `halt_error`) is written at once, as upstream's. Standard output goes through the shell's writer, which may join several values in one write, and a value whose text is longer than 64 KiB is written in parts, so its text never has to fit in memory; upstream writes each value with one write.

## Tests

The tests of `jq.rs` are ported, but those that check Rust: deep recursion on a thread with a small stack (here the same programs run on the shell's stack), the mapping of a file truncated after it was read (omb reads files, never maps them), and that each value is one write. The test of a failed write writes to `/dev/full`. Tests of omb's own: memory and cancellation with small heaps (`jq_limits_tests.blood`), `--stream`, `--stream-errors`, `--seq` and lines longer than jq's chunks against jq 1.8.2's answers, modules, data files, `modulemeta`, `get_search_list` and `~/.jq`, and `tonumber`.

The test of a cancel waits for the first output of the filter.

Not proven:

- `--seq` and `--stream` beyond the recorded cases.
- `input_line_number` with values that span more than one chunk of 4,091 bytes.
- The time zone functions against jq in zones other than UTC.
