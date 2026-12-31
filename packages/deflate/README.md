# omb_deflate

Raw DEFLATE (RFC 1951) in parts: `append_part(input, level, ends, scratch, out)` packs one part of a stream, and `ends` closes the stream. The parts of one stream can be made at the same time, each with a `Scratch` of its own, and a stream can be longer than what is in memory. `GzipWriter` makes one gzip member of a text of any length with it, on several threads. `gzip` (`omb_builtins_pack`) and `tar` (`omb_builtins_tar`) use that.

The encoder is that of Blood's standard library, `std/compress/deflate/encode` at 0.0.28 (`c3b7430d145e`), under its licence (`LICENSE-blood`; Blood's `THIRD-PARTY-NOTICES.md` names what it was made from). It is copied because the library packs a whole input in one call and always closes the stream. gzip needs a single member of any length: browsers' `DecompressionStream` and other readers stop after the first one.

| File | From | Changes |
|---|---|---|
| `fast.blood`, `mid.blood` | the same names | the namespace |
| `dispatch.blood`, `dp.blood`, `tokens.blood` | the same names | `ends`: the last block is marked as the last of the stream only with it |
| `huff.blood` | the same name | the tables of lengths and distances are taken from `std.compress.deflate` |
| `scratch.blood` | the same name | without the types of the library's public interface; the output grows through `Vec` |
| `gzip.blood` | written for omb | |
| `lib.blood` | written for omb | an empty stored block ends a part that does not end the stream, so the next starts on a byte |

A part finds no matches in the part before it, so very small parts cost size.

With a new Blood, compare the copied files with its `std/compress/deflate/encode` and take over what was mended there. `lib_tests.blood` checks that a whole input comes out byte for byte as from the library.
