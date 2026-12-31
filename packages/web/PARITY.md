# omb_web parity

Ports upstream `crates/web` (`omp-web`) at 19.9.1: HTML parsing, the reader selection, the Markdown, math and plain-text writers, text decoding, the web reader and its site handlers.

Nothing is missing. All 421 upstream tests are ported under their own names, with the same inputs and expectations (three e-mail addresses aside), plus 37 of ours.

## Differences

- **Closures.** A site handler's continuation is a `Next` enum with a `resume` function, because Blood cannot store closures. `sites/registry.blood` holds the match order and the dispatch.
- **Cache.** The handler cache is the service `omb_web.sites.Cache`. Provide one `Cache.Memory` for the whole process, so that every reader shares it as upstream's do.
- **HTML size.** `dom.parse` has no 4 GiB limit, so it returns no `Result`.
- **Overlapping `emu-clause`.** For an `emu-clause` inside emphasis after other text, upstream's Markdown writer panics (`markdown.rs:806`). This one writes the text.
- **URLs.** Two results differ from Rust's `url` crate, both from Blood's `std.url` and neither for a web page address: `file:////x` keeps its fourth slash, and a space before `?` or `#` in an opaque path (`mailto:a ?b`) is escaped.
- **gzip.** Zero padding after the last member is accepted; upstream refuses the body. No source serves it.

- **Malformed replies.** Where upstream recurses without end (a Lemmy comment that is its own ancestor), panics (a `readthedocs` page name cut inside a character) or wraps (an impossible MusicBrainz track total), the port stops, compares bytes, or wraps the same way.
- **Prompt file.** Blood 0.0.19 cannot embed a file, so the X prompt is a constant in `sites/twitter.blood`. A test compares it with upstream's `sites/x-read.md`.

## Checks against upstream

The Rust crate, built from the upstream sources of 19.8.11, answers the same inputs. What 19.9.1 changed since (a linked document, versions of preprints and of packages on PyPI) has upstream's tests only:

| Part | Compared | Differences |
|---|---|---|
| `dom` | 23,501 HTML snippets, all nodes and attributes | 0 |
| `select` | those, 50,000 generated or mutated pages and 21,000 targeted ones, three hidden policies | 0 |
| `write.markdown`, `write.math` | those, about 90,000 generated pages and 600 large ones | 0, besides 13 pages where upstream panics |
| `write.text` | those and 33,000 generated pages, three widths each | 0 |
| `encoding`, `decode` | every byte and byte pair of 40 encodings, all longer sequences, labels, 40,000 documents: 2,128,734 cases | 0 |
| `text` | uppercase, lowercase and character classes of every scalar | 0 |
| `render` | 47,002 renders over every format, mode and hidden policy | 0 |
| `url` | 60,000 parses and joins with international hosts | the two above |
| `reader` | 152 live pages read end to end from recorded responses, under seven sets of options, and 200,000 generated reads (walls, refreshes, probes, browser, remote readers) | 0 |
| `sites` | 731 live URLs over the 75 handlers, and 1,000 to 240,000 generated or mutated replies for each handler but `crates_io` and `tldr` | 0 |
| `xml`, `feed` | 180,000 mutated feeds | 0 |
| `json` | 120,000 numbers read and written | 0 |

Some sites refused this host (Reddit, X, Semantic Scholar, cheat.sh, searchcode.com, Discogs, RAWG, OpenCorporates), so their pages were compared on generated replies only.

Upstream's serde_json reads numbers exactly only when `crates/edit` is linked in, as it is in omp; the comparison used that setting.

## Data and licences

- `encoding/*.blood`: the tables of the WHATWG Encoding Standard, generated from `encoding_rs` 0.8.44 (`LICENSE-WHATWG`, `LICENSE-encoding_rs-MIT`).
- `entity_table.blood`: the character references of the HTML Standard, generated from the list `html5ever` 0.40.1 ships (`LICENSE-html5ever-MIT`).
- `case.blood` and the number table in `text.blood`: Unicode 18.0 data as Rust has it (`LICENSE-UNICODE`).
- `select/rules.blood` and the backup rule in `select.blood`: ported from upstream, which took them from Trafilatura 2.0.0 (`xpaths.py`, `htmlprocessing.py`), Copyright (c) 2024 Adrien Barbaresi, Apache-2.0 (`LICENSE-trafilatura-APACHE`). Changed: rewritten in Rust by upstream, then in Blood here. Upstream dropped its credit in f55be5f.
- Test pages and replies are upstream's own (MIT, the repository's `LICENSE`) or written for these tests. No recorded page or reply is in the repository. Three real addresses in upstream's fixtures (`packagist`, `pypi`, `fdroid`) are `example` addresses here.
