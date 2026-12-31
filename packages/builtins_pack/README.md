# omb_builtins_pack

`gzip`, `gunzip`, `zcat`, `zstd`, `unzstd` and `zstdcat` as utilities that run inside the shell. They follow GNU gzip 1.12 and the command of Zstandard 1.5.5: options, names, messages and statuses. What differs, and what is left to the programs on `PATH`, is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) explains how a utility runs. The rows in `omb_builtins` are in `../builtins/extras_pack.blood`.

| File | What is in it |
|---|---|
| `gzip.blood` | the command line of `gzip`, the walk over its operands, listings, messages |
| `zstd.blood` | the same for `zstd`, and `rewrite_zstd` for `-19` |
| `streams.blood` | the streams: reading, unpacking and packing between a `Source` and a `Sink` |
| `output.blood` | a file under construction, and how it takes its place |
| `text.blood` | numbers as the listings show them |

## Rules

- An input is removed only after the new file has its bytes, mode, times and name, and was closed without an error.
- Every output is written under a name of its own beside the one it gets, and is given that name when it is complete. An error or a cancel leaves the old file. Until it is complete only its owner can read it.
- Memory does not grow with the input. `gzip` holds up to 4 parts of 1 MiB, unpacking gives out at most 256 KiB at a time, and a zstd frame may use a window of up to 128 MiB.
- Between two steps the work looks whether it was cancelled.

`gzip` packs with up to 4 threads, 1 MiB each, into a single member ([omb_deflate](../deflate/README.md)). The other three streams are those of Blood's `std.compress`.
