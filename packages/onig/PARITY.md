# omb_onig parity

The library is the one omp 19.8.11 links: the crate `onig_sys` 69.9.3, which bundles Oniguruma 6.9.10. The API follows the crate `onig` 6.5.3 (MIT) as far as omp calls it.

| | |
|---|---|
| Origin | `oniguruma/` in `onig_sys` 69.9.3, crate SHA-256 `1e68317604e77e53b85896388e1a803c1d21b74c899ec9e5e1112db90735edd7` |
| Files here | `cd oniguruma-6.9.10 && find src -type f \| LC_ALL=C sort \| xargs sha256sum \| sha256sum` gives `d09959cb4ba6c88af7e979b44c40127d5784832d16a88ea01c046828b8123367` |
| Same as | the C files of the official release `onig-6.9.10.tar.gz`, SHA-256 `2a5cfc5ae259e4e97f86b68dfffc152cdaffe94e2060b770cb827238d769fc05` |

Left out of the copy: headers, scripts and data that this build does not read, and the POSIX API, which `onig_sys` leaves out too.

## Shape

| `onig` | Here |
|---|---|
| `Regex::with_options`, `with_options_and_encoding` | `Regex.compile`, `Regex.compile_bytes` |
| `EncodedBytes::ascii` | `Encoding.Ascii` |
| `search_with_param`, `match_with_options` with a `Region` | `search`, `search_bytes`, `match_at` |
| the same without a `Region` | `is_found_bytes`, `is_match` |
| `foreach_name` | `names` |
| `Region::pos`, `len`, `clone` | the same |
| `MatchParam::default()` | the limits every search has |
| `Drop` | `release` |
| `Display` for `Error` | `text()` and `std.Show` |
| a panic when `is_match` or `match_with_options` fails | an `Error` |
| a syntax's own `options()`, which `find` adds | not needed: the library adds them itself |

Not here, because omp never calls it: the other syntaxes and encodings, changing a syntax, options omp does not pass, capture trees, callouts from outside, `scan`, `replace`, `split`, iterators, setting limits, and user-defined properties.

The text of the error for the wrong encoding names the encodings instead of printing pointers.

## Security

Checked on 2026-12-23. No published advisory applies to 6.9.10: NVD's newest for Oniguruma itself are from 2019 and fixed in 6.9.4 or earlier, OSV has none for the crates `onig` and `onig_sys`, and CVE-2026-7259 is a fault in PHP.

6.9.10 is the last release. The project ended on 2025-04-24 and its repository is archived, so later faults will not be fixed there. Development after the release added these changes, which no release has:

| Commit | Change | Here |
|---|---|---|
| `6e84758` | A shift by more than 31 bits in the character type checks of several encodings (#318 to #327). Undefined in C, but it reads no memory. | Only by calling the encoding functions directly |
| `82cde9d`, `545ceed` | A pattern that ends in `\x` or `\u` (#343) | Other results |
| `ed49109`, `3f96682`, `4fb6e11` | Character classes with ranges past U+007F, and stricter UTF-8 checks | Other results |
| `ba9abef` | A time limit | New |

The library trusts UTF-8 text to be valid, as the crate does, and `str` guarantees that.

## Tests

- Of the crate's tests, those for what is here: ten in `regex_tests.blood`. The three that test panics became the errors the calls return.
- The retry and nesting limits, on the main thread and on pool threads; a pattern shared by tasks; that failed compiles and searches leave nothing allocated.
- `fixtures/matching.txt`: 3,404 patterns and searches by the `onig` crate in all seven syntaxes and both encodings, 2,600 of them random. Matches, groups, names, error codes and messages are the same. `oracle/src/main.rs` writes it.
- `oracle/sanitize.c` runs the same cases under AddressSanitizer with buffers cut to size. It reports nothing.
