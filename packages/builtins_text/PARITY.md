# Parity of omb_builtins_text

Port of the files named like the utilities in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64. Upstream is MIT. Most of these files are themselves ports of uutils coreutils 0.8.0, whose notice is in `LICENSE-uutils-MIT`; `cmp`, `diff`, `md5`, `nl` and `shasum` are omp's own.

## Written without upstream's source

Upstream's `od.rs`, `fold.rs` and the loop of `tail -f` (`tail.rs`, lines 1526 to 2080) follow functions of GNU coreutils, which is GPL. Nobody who wrote their counterparts here read that code:

- `od.blood` and `fold.blood` come from the MIT crates `uu_od` and `uu_fold` 0.8.0, the manual, upstream's test modules and what omp's utilities answered.
- `follow.blood` comes from the MIT crate `uu_tail` 0.8.0, the manual, upstream's test modules and 36 recorded calls of omp's `tail` with files that change meanwhile.

## Differences

- `tail -f` looks at each file again after every event and after every interval, where upstream works through the events. It also wakes ten times a second to see whether it was cancelled or lost its reader. Where files cannot be watched it says so and looks at intervals.
- `comm` orders by bytes in every locale. Upstream uses ICU's collation outside the C locale.
- `diff` looks for the shortest list of changes, as upstream does, only up to a number of changed lines: at least 1024, and for long files eight times the square root of their lines (`exact_edits`). Beyond it the list is correct but may be longer than upstream's, which can take minutes there. That way was written from E. W. Myers' paper (the search from both ends in linear space), without looking at GNU's `diff`. `omb_diff` and its other users are as before.
- A digest longer than 1 GiB (`cksum -a shake128 -l ...`) is refused with "out of memory". Upstream tries to make it.
- `seq` refuses numbers of more than 1,000,000 digits with "memory exhausted". Upstream works on until the memory is used up.
- A repeat in a set of `tr` counts for at most 1 MiB (`[x*99999999999]`). More bytes than the other set has never matter.
- Whether names are escaped, the hardware switches of `cksum --debug` and `wc --debug`, and `_POSIX2_VERSION` of `uniq` come from the variables of the shell. Upstream reads those of its own process.
- `head -n -z` and other negative counts near 2^64 leave everything out. Upstream panics and says "internal error".
- `wc -c` reads a pipe. Upstream moves it with `splice`.
- `od -S0 -N <n>` ends, and so does `od -w` with lines of hundreds of MiB. omp's `od` hangs on both. From 1 TiB on such a line is "too large"; where omp starts to say so is not known.
- `od -j9223372036854775807` of a directory reports the directory and prints the end address. Upstream panics and says "internal error".
- uucore's warning about a wrong length of BLAKE2b, which upstream prints for the process and not for the command, is not printed.

## Tests

On macOS, `tail -f` polls because file notifications are unavailable in the watch backend.

`fixtures/<utility>.txt` has the calls of upstream's own tests and random ones, answered by upstream's code; every one is answered here with the same status, output, messages and files. The files are made with `oracle/`, with omp's own code built with Rust. At the last port, three larger random sets (29,752 calls) were compared the same way; the only one that differed is the panic of `head` above. For `od` and `fold` these were 28,810 calls, random ones and probes, without any on which omp hangs or panics; none differed.

Of upstream's 305 tests, those that call a utility are among these calls. Tests of functions are in `text_tests.blood`, or their inputs are calls. The time zone of `diff` is asked with fixed file times. Dropped:

| Tests | Reason |
|---|---|
| `head`: 4 of `TakeAllBuffer` and `TakeAllLinesBuffer`; `tail`: 6 of `BytesChunk`; `wc`: 2 of `count_fast` | types that do not exist here; calls with the same input take their place |
| `head`: `test_parse_obsolete_overflow_x32` | 32-bit systems |
| `comm`: `merges_lines_in_the_shell_collation` | ICU's collation, see above |
| `cksum`: `test_write_file_report` | a function that is a part of `check_file` here; the calls test its lines |
