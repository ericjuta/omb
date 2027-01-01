# Parity of omb_builtins_list

Port of `date.rs`, `ls.rs` and `sort.rs` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64. MIT, as upstream and as the uutils coreutils 0.8.0 the files come from.

Lines 955 to 1093 of `ls.rs` were not read, because they follow a function of GNU `ls`. `omb_builtins_clean.parse_ls_colors` reads `LS_COLORS` instead, written from the manuals and from what GNU `ls` prints.

## Descriptor directories

The built-in `ls` lists the open numbers of its invocation, not the descriptors of the host process. This includes aliases and directories reached by `-R`. The usual filters and sort apply. For a virtual file, `-l` shows a link to `omp-descriptor://N` with the length of that name. The link has no permission bits, owner, inode or timestamps from procfs. `-L` asks the mounted file for metadata instead. See `shell_host/PARITY.md` for differences from a separate bash process.

An explicit descriptor and its directory entry use the same virtual link metadata. `-F` marks the link `@`, `-d` lists the operand itself, and `-L` follows it. Recursive listings keep a display name and a lookup path for each directory. Two numbers for one directory each get a listing, as in GNU `ls` 9.4. A link back to an ancestor reports a cycle (status 2).

## Upstream's errors that omb does not repeat

In these omb does what GNU coreutils 9.4 do. The fixtures hold GNU's own answer for `sort`, `ls -Ra`, `-D --`, `-Ds` and `-go --time=atime`. For `fi`, U+FFFD and the loop of links they hold upstream's answer with that one thing put right. The rest have a test of omb's own or none: marks with `-D`, an empty `TIME_STYLE` (omb calls it invalid, status 2; GNU was not asked) and files with attributes.

`sort`: upstream and GNU agree on 3709 of 3766 recorded command lines, and 56 of the others come from these two:

- `sort -k1r` ignores the `r`: a key that is the whole line is compared by a fast path that forgets it.
- `sort -n` with keys (`sort -n -t. -k2`) compares whole lines by value when both are numbers, not their keys. The same shortcut takes `+7` for 7, where `-n` knows no plus sign.

`ls`:

- `ls -Ra` lists `..` and everything below it. The entries to skip are taken to be the first two, whatever the order.
- `ls -D -- FILE` looks for a file `--__dired-seen`.
- `ls -D` with `-i` or `-s` writes the numbers before the indent, and `//DIRED//` leaves them out of its places. With `-F` these take in the mark, which is no part of the name.
- `ls -go --time=atime`, and any other option that implies `-l` with a time, sorts by that time.
- With `fi` in `LS_COLORS`, no `*.suffix` counts.
- In columns, a byte that is not UTF-8 becomes U+FFFD.
- An empty `TIME_STYLE` ends the process.
- `ls -LZ` says twice that a link leads nowhere, and with `-l` each file with attributes makes the column of links wider.
- An error such as a loop of links is printed as Rust shows it for debugging. omb prints the text of the system.

## Different on purpose

- **Collation.** Upstream's `sort` orders text by ICU's rules for the shell's locale. omb compares bytes in every locale, as `omb_builtins_host` does everywhere.
- The names of months, the signs of numbers, `_POSIX2_VERSION`, and whether names print as UTF-8 come from the variables of the shell. Upstream reads some of them from its own process.
- `sort -R --random-source=FILE` gives another order than upstream, whose hash (`foldhash`) is not ported. The same file gives the same order each time.
- `sort` finds the order of a filled buffer with the engine of Blood's `bsort` (`omb_bsort`) for text and `-n` with their options, whole or with `-k`; 3,000 random orders were compared with the way below. The other modes, `--debug`, numbers with thousands separators, and text with a carriage return or form feed where blanks matter are sorted here as before. Reading, `-S`, temporary files, merging, `-c`, `-m` and `-o` are the same for both. A cancelled `sort` ends between two buffers; the engine is not interrupted in one, which took 0.2 seconds for a million lines.
- `sort` reads on the thread that sorts, and a chunk holds half of `-S`, the rest is for growing. Upstream reads the next chunk on another thread meanwhile.
- `sort -S` below 16 KB counts as 16 KB. Upstream keeps the number, but never reads less than 8 KB for a chunk.
- `sort --compress-program` with a temporary directory of a provider says that there is no descriptor and sorts without the program. Upstream copies the data.
- Temporary directories are named `omb-sort-*`.
- A width in a format of `date` above 268,435,456 is refused. Upstream goes on until memory runs out.
- `ls` resolves escapes in `LS_COLORS`, as GNU does. Upstream checks them and prints them as they stand.
- The numbers in `ls --dired` count what was written, so they also fit names with quotes or colours.

## Tests

On macOS, physical memory comes from `hw.memsize` and free plus inactive pages size the automatic sort buffer. The `ls` fixture omits the unrepresentable link and cases whose recorded output depends on it or on platform-specific modes and device numbers.

APFS refuses names that are not valid UTF-8 with `EILSEQ`.

| Upstream | Ported | Dropped |
|---|---|---|
| `date.rs` 40 | 40, joined | |
| `ls.rs` 25 | 13, joined | 12, see below |
| `sort.rs` 70 | 60, joined | 10, see below |

Dropped from `ls.rs`:

- Seven of the module `dired`, which test how upstream adds up the places. `the places of --dired are those of the names` compares the places with the output.
- macOS and Windows: `names_fflagstostr_bits_in_order`, `long_format_shows_the_flags_column`, `resolves_msys_drive_alias_operands`, `bsd_complete_timestamp_does_not_consume_its_operand_or_imply_long_format`.
- A constructor omb does not have: `has_indicator_style_detects_raw_codes`.

Dropped from `sort.rs`:

- ICU's collation: `collation_follows_the_shell_locale`, `locale_unique_preserves_punctuation_unless_the_key_ignores_it`, `a_chunk_after_collated_long_records_does_not_keep_their_keys`.
- Chunks that are used again, which omb does not do: `a_chunk_after_short_records_does_not_keep_their_vectors`, `a_chunk_after_long_records_stays_within_its_budget`, `a_recycled_chunk_reads_its_buffer_in_large_steps`.
- The size of Rust's types and what a buffer reserves: `test_line_size`, `a_growing_buffer_reserves_no_more_than_its_budget`.
- The thread that reads: `read_stops_gracefully_when_receiver_disconnected`.
- Fields that are not kept, which omb keeps: `a_key_selects_the_same_range_from_the_kept_fields`.

The tests `… does what upstream's does` compare status, both outputs and the files left behind with upstream's: 3664 command lines of `date`, 4450 of `sort` and 1426 of `ls`. For `ls` they leave out what depends on the machine: the name of the host, and in long listings the sizes of directories and the blocks.

Not proven:

- `date --set` with a date. Only wrong dates were tried, because a right one sets the clock of the machine.
- `sort -R` without a source: only that `--debug` and equal keys behave.
- `ls` on a terminal: no test has one. The width, the columns and the quotes that it then chooses are the code's word.
- `ls` in a file system of a provider, and names with the colour of capabilities (`ca`).

