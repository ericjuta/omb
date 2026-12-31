# Parity of omb_builtins_pack

omp has none of these utilities; its shell runs the programs on `PATH`. The reference is what `/usr/bin/gzip` 1.12 and `/usr/bin/zstd` 1.5.5 did on the same files on 2026-12-31. Their source was not read.

## Left to the programs on `PATH`

- `gzip`: every option that is not in its help here (`--rsyncable`, `--synchronous`, `-b`, `-Z`), and unpacking files named `.Z`, `.zip` or `.lzh`.
- `zstd`: levels above 3, `--fast`, `--ultra`, `--long`, `--adapt`, `-D` and the training of dictionaries, `-l`, `-b`, `--format`, `--exclude-compressed`, `-M` and the like, and files named `.xz`, `.txz`, `.lzma`, `.lz4` or `.tlz4`.

## Differences of gzip

- **The compressed bytes differ**, not what they unpack to. On a 60 MB program and 20 MB of source text the sizes were between 4.5 % smaller and 1.2 % larger than GNU's at the same level.
- **A damaged file does not cost the old one.** `gunzip -f` keeps an existing file when the new one fails; GNU has removed it by then.
- **`-l` gives the whole size** of a file with several members, or above 4 GiB. GNU shows the length of the last member.
- `-l`, like GNU 1.12, unpacks the file to know this.
- **A directory is walked in the order of the names**, not of the file system.
- A suffix with a slash is refused.
- Zeros behind the last member are passed over in silence. With `-v` GNU says so and answers 2.
- `-tv` does not begin the line of a damaged file with its name.
- The variable `GZIP` is not read.

## Differences of zstd

- **There is one way to compress**, for `-1`, `-2` and `-3` alike. Against `zstd -3`, a 60 MB program came out 1 % smaller and 20 MB of source text 11 % larger.
- **One thread compresses**, whatever `-T` says.
- **Only a terminal answers a question.** Whether to overwrite, and whether to join several inputs with `-o`, is asked as the program asks. From a pipe or a file the answer is no, as with gzip, so an open pipe cannot hold the command; the program reads `y` there too (`yes | zstd a`). `-f` overwrites.
- **An existing file is kept until the new one is complete**, also with `-f`.
- A write error has status 1. The program sometimes has 70.
- `-o -` writes to standard output. The program refuses it.
- Messages about damaged `.gz` files are those for `.zst` files.
- A directory is walked in the order of the names.
- `-v` only takes back a `-q`, and there is no progress display.

## Tests

`gzip_tests.blood` and `zstd_tests.blood` hold the round trips at several sizes and levels, what is kept and what is removed, damaged and endless input, names, listings, and what is left to `PATH`. `terminal_tests.blood` has the terminal cases on a pseudo-terminal: what is refused, both questions with yes, no and an end of input, and a cancel while the question waits. By hand, 87 command lines were run through a dispatcher of these utilities and through the installed programs. They were compared by status, both outputs, and the names, modes, times and unpacked bytes of the files left behind. The differences found are the ones above.
