# Parity of omb_builtins_file

Port of upstream's `file` (`crates/builtins/src/file.rs`, `file/`), which is a port of file 5.41. Unlike upstream's it runs only where `PATH` has no `file`, as in small containers.

## Why the program on `PATH` comes first

The rules are those of file 5.41 of 2021. An installed `file` is often newer: 5.45 told 422 of 3000 files of the host in other words, among them compiled files of Python 3.12, which are only `data` to 5.41, and TypeScript, which 5.41 takes for Java. On macOS Apple's `file` has answers of its own; upstream has rules for them too, which are not here.

The rules cost the program 147 KB. They are packed by columns; the text has 750 KB.

## Differences

- There is no `-z`, `-Z`, `-m`, `-C`, `-c`, `-l` and `-d`: they are about compressed files and other files of rules. Upstream has `-z` and `-m`.
- `$MAGIC`, `~/.magic` and `/etc/magic` are not read, as in upstream.
- The parts of libmagic that upstream leaves out are left out: the summaries of old Office documents, the notes of core files, and rules of the kind `der`. The rules still name those files.
- The bounds in [README.md](README.md#bounds) that libmagic does not have: the work of the rules on one file, and the 1 MiB of a section of notes. Where the work ends, what was found so far is told.
- A program on standard input is read up to 256 MiB.
- `--help` has the form of the shell's other utilities. `--version` says that the rules are built in.

## Tests

The tests give the words and types of common files, run single features of the language of rules, and look for an end where a file or a rule tries to have none: rules that start each other, a megabyte of the worst bytes, and ELF files with endless notes. A hash holds the unpacked rules to upstream's.

By hand, on 2026-12-31, this `file` and upstream's told the same files: 3000 of the host, 2994 of them with changed bytes, and 14000 made from the rules themselves, with numbers from the borders of 8 to 64 bits in between, also with `-k`, `-i` and `--extension`. They differ in two things, where this one does what file does: a GUID is shown, and what is no number is `nan` or `-nan`, not `NaN`.
