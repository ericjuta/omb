# omb_idna parity

Host names and canonical normalization for every package that ports `new URL(..)`, Rust's `url` crate or `String.prototype.normalize`. Blood's `std.url` accepts ASCII hosts only; call `ascii_host` before it.

| Function | Same as |
|---|---|
| `to_ascii` | Rust `idna` 1.1.0, `domain_to_ascii_cow(.., AsciiDenyList::URL)`; the host of `new URL(..)` before IPv4 parsing |
| `ascii_host` | the host step of `new URL(url, base)`; it takes the scheme of the base, which decides where a host can stand |
| `nfc`, `nfd` | `text.normalize("NFC")`, `text.normalize("NFD")` |

Rust and Bun agree with each other and with this package on every input compared, so callers have nothing to choose.

## Checks

Rust side: `idna` 1.1.0, `idna_adapter` 1.2.2, `icu_normalizer` and `icu_properties` 2.4.0, the versions upstream's `Cargo.lock` pins. Bun: 1.5.0.

- Every scalar alone, after `a`, after `א`, and between them: 4,448,257 cases, plus 60,000 random ones, against both.
- 2,100,000 random domains (Punycode, joiners, marks, right-to-left text, mapped dots) against Rust, 700,000 of them against Bun.
- 61,860 URLs, each parsed by Bun alone and against an `https` and a `file` base, before and after `ascii_host`: 185,577 equal results, and no host left for the parser to map.
- `fixtures/idna_test_v2.tsv`: the 6,386 distinct inputs of Unicode's `IdnaTestV2.txt`, as shipped with the crate, with the crate's answers under the URL options.

## Tests

From the crate's `tests/`: `unit.rs` is ported (`test_punycode_prefix_*`, `test_punycode_invalid_encoding`, `test_examples`, `test_v5`, `test_v8_bidi_rules`, `emoji_domains`, `unicode_before_delimiter`), with `to_unicode` examples checked through their ASCII form. The conformance file replaces `uts46.rs`, `punycode.rs` and `unitbis.rs`.

## Not included

- The crate's other options: strict DNS length, STD3 rules, hyphen checks, transitional processing. No omp code uses them.
- `domain_to_unicode`: no omp code uses it.
- The compatibility forms NFKC and NFKD, which domain names do not need. The TypeScript in `coding-agent` uses them; `omb_omptype` has a `normalize`.

## Data

`tables.blood` is generated from those crates' data, under the Unicode License v3 (`LICENSE-UNICODE`).
