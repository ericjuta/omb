# Parity of omb_builtins_stream

Port of `sed.rs`, `sd.rs` and `awk/` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64. Upstream is MIT. `sed.rs` is itself a port of uutils sed 0.1.1 and `sd.rs` one of sd 1.0.0; `awk/` follows GoAWK 1.32. Their notices are in `LICENSE-uutils-sed-MIT`, `LICENSE-sd-MIT` and `LICENSE-goawk-MIT`.

## Differences

`sed`:

- An empty block (`2{};p`) does nothing. In omp the rest of the script is skipped for the lines it selects.
- `\uD800` and other escapes that are no character are "invalid character in escape". Upstream panics and says "internal error".
- When `sed` stops on an error, what the script wrote until then comes out. Upstream loses lines it had not written yet.
- A `-i` edit that is cancelled leaves the file as it was. Upstream puts the unfinished file in its place.
- When the new file of `-i.bak` can't get its name, the backup gets its old name back.
- omb looks up `sh` for `e` in the shell's `PATH`.

Copied, though GNU's sed does otherwise: once any range has ended, every `c` writes its text; `l` breaks lines at 60 columns unless it has a number of its own, whatever `-l` says.

`sd`: none known.

`awk`:

- `for (key in array)` goes through the keys in the order they were added. In omp the order is that of a hash table; neither is promised by `awk`.
- A program nested deeper than 400 is refused with "program is nested too deeply". omp overflows its stack and dies.
- The last digits of `sin`, `cos`, `atan2`, `exp`, `log` and `^` come from Blood's library and may differ from omp's with more than 12 digits.
- A `/` in a list such as `/[/]/` belongs to the regex, as in gawk and in omp since `353ea35a88` (19.8.13). 19.8.11 ends the regex there. The recorded answer to `/[/` has been changed by hand for it: the message of the later version.
- The command of `command | getline` gets its standard output directly. omp passes the pipe as standard input and puts a line in front of the command that moves it.

## Tests

`fixtures/<utility>.txt` has the calls of upstream's own tests and random ones, broken scripts among them, answered by upstream's code; every one is answered here with the same status, output, messages and files. At the port 11,603 more random calls of `sed`, 8,000 of `sd` and 16,000 of `awk` were compared the same way; one differed, in lines `sed` wrote before an error (see above). The files are made with `oracle/`, with omp's own code built with Rust.

Upstream has 380 tests of `sed`, 18 of `sd` and 42 of `awk`. Those that call the utility are among the recorded calls. The others test functions; their inputs are scripts in `oracle/cases.py`, by the group of the function:

| Group of `sed` | Tests | Here |
|---|---|---|
| `command`, `compiler` | 140 | whole scripts, read, refused or run |
| `delimited_parser` | 93 | the same regexes, sets, escapes and `y` lists in `s`, addresses and `y` |
| `fast_regex` | 25 | which engine a pattern gets is not asked, only what it finds |
| `fast_io`, `named_writer` | 32 | types that do not exist here; `w`, long lines, missing newlines and full disks are in `sed_tests.blood` and the recordings |
| `in_place` | 5 | calls with `-i` |
| `script_char_provider`, `script_line_provider` | 85 | scripts from `-e`, `-f` and both; 58 are calls |

Dropped: `test_current_panics_out_of_bounds` (a panic of an internal type) and `test_file_source_resolves_msys_drive_alias` (Windows).

The recordings know no commands. Upstream's tests of `system`, `print | command` and `command | getline` are in `awk_tests.blood` and run real programs. Of the 21 tests of awk's functions, `character_helpers_preserve_raw_byte_semantics` is there too; the others are programs in `oracle/cases.py`.
