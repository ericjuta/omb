# omb_builtins_file

`file` as a utility that runs inside the shell. It tells what file 5.41 tells: its rules are the ones of that version, and the code that reads them follows libmagic step by step. Port of upstream's `crates/builtins/src/file.rs` and `file/`. What differs, and why the program on `PATH` comes first, is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) explains how a utility runs. The row in `omb_builtins` is in `../builtins/extras_tools.blood`.

| File | What is in it |
|---|---|
| `file.blood` | the options, the lists of names |
| `scan.blood` | one file: the file system, the order of the tests, texts, the line of output |
| `text_kind.blood` | character sets, line ends, tar, JSON, CSV |
| `elf.blood` | how a program is linked, its notes, whether it is stripped |
| `magic_rules.blood` | one line of rules |
| `magic_db.blood` | all rules, by their strength |
| `magic_match.blood` | the rules over the bytes of a file |
| `magic_print.blood`, `magic_regex.blood` | descriptions with their values, and the regexes of rules |
| `magic_data.blood` | the rules, packed; written by `magic/embed.py` |

## Bounds

A file may be made to keep `file` busy. So there is an end to everything:

- At most 1 MiB of a file's start, and as much of its end, is read for the rules. `-P bytes=` changes it, up to 256 MiB.
- The work of the rules on one file is counted, and ends after a few seconds even where rules start each other over and over. The limits of libmagic hold too: 50 levels of `indirect`, 50 of `use`, 8192 bytes for a regex, which takes a time that grows with the text only.
- Of an ELF file at most 2048 segments, 32768 sections and 256 notes are looked at, and 1 MiB of a section of notes.
- A pipe is never opened.

## The rules

`magic_data.blood` holds upstream's copy of the rules of file 5.41, `crates/builtins/src/file/magic.txt`, without comments. `python3 magic/embed.py MAGIC_TXT` writes it: what is alike, as offsets, types and descriptions, stands together in one column, which makes it a quarter smaller than the text as it is. [magic/LICENSE](magic/LICENSE) covers the rules and the code that was ported from file.
