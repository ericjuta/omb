# Parity of omb_pdf_media

Upstream is `crates/natives/src/pdf.rs` of oh-my-pi 19.8.11 (`6259f67`) with the crates pdf-inspector 1.27.1 (`LICENSE-pdf-inspector`,
MIT) and lopdf 0.45.0 (`LICENSE-lopdf`, MIT). The code here is written after them. The CMaps and collections in `cmap_tables.blood`
are Adobe's (`LICENSE-adobe`, BSD; the same text stands at github.com/adobe-type-tools/cmap-resources), as pdf-inspector carries them.
`bidi.blood` follows unicode-bidi 0.3.18 (`LICENSE-unicode-bidi`, MIT); its tables are Unicode's (`LICENSE-unicode`). Nothing of Blood's own `pkg/pdf` is used: it has no repair of
broken files, no encryption and none of the maps.

## What is the same

The order of upstream's `process_document`: open or repair the file, decrypt, decide which pages are scans, read the runs of text with
their widths and gaps, page numbers, columns, lines, headers and footers that repeat, tables, charts, pictures that part a page, roles
from tags, headings by size, weight and number, lists, code, underlined and struck text, text from right to left, joined hyphens, links,
form fields, title, `pages_needing_ocr`, `has_encoding_issues`, and errors.

Measured with upstream's real code (`oracle/`). "The same" means equal to the byte, with title, page count, `pages_needing_ocr` and
`has_encoding_issues`:

| Set | Files | Pages with text | The same | Noted though the same |
| --- | --- | --- | --- | --- |
| First set (`make_pdfs.py`, by hand) | 357 | 722 | all | 6 |
| Tables, charts, tags, Hebrew and Arabic (`make_tables.py`) | 150 | 303 | all | 0 |
| Forms, instructions and reports of IRS, NIST, USGS and the Federal Reserve | 33 | 516 | all | 0 |
| PDF Association's examples of PDF 2.0, and the part of the veraPDF corpus that was at hand | 1,833 | 325 | all | 35 |
| Other seeds of the two makers | 1,052 | 2,135 | all | 5 |

No page differs, so no page differs without a note. All 46 notes on pages that are the same are `Encoding`: a font does not tell a
character, and upstream says nothing of it. On their first run the pages of the other seeds had one difference, in the joining of broken words;
it is repaired and `tab_typst_hyphen.pdf` keeps it so. Most files of the veraPDF corpus have no text and prove little.

6,000 damaged files: none traps or hangs. 2,768 are refused by both, 106 of them with another message; 3,232 open in both, 3,227 with the same
facts and 3,185 with the same text. Of the 47 others 37 have a note; in the 10 without one this package reads on in damaged content where
upstream stops, or takes the operands of a damaged operator otherwise.

The sets come from reportlab, fpdf2, matplotlib, cairo, typst (which writes tags), and from whatever the public offices use. No file is known to
come from LaTeX, LibreOffice or a browser, and none is a scan with a text layer.

49 files are in `fixtures/`; `oracle_tests.blood` compares facts and text of all.

## Differences

- Bounds (see `README.md`) that upstream does not have; it may take hours for a hostile page. A page with more than 3,000 horizontal lines, or
  50,000,000 pairs of lines and other things, is searched for tables only as one grid (doubt `Table`). A tagged table of more than 1,000 columns is
  left out of the search by tags. A line of more than 4,000 characters is not put in order from right to left (doubt `RightToLeft`).
- Marks that embed, override or isolate a direction (U+202A to U+202E, U+2066 to U+2069) are left out of the count (doubt `RightToLeft`).
- `Encoding`, `Damaged` and `TooLarge` are told by this package only; upstream gives such text without a word, or with `has_encoding_issues` for
  the whole document.
- The scan for hidden text does not look into patterns, and takes text that only clips (mode 7) as seen as soon as anything is painted.
- Upstream repairs two more kinds of damage: names in structure trees and cross-reference entries that are too short.
- Numbered glyph names of a font in a TrueType collection are read from its first font.
- The message for a damaged encrypted file may be `PDF is encrypted` where upstream says that there are no pages.
- Reading with an own password, page filters, positions of text and the other functions of pdf-inspector are not in omp's native module either.
- `NativePdf` leaves out the second sentence of `pdf-text-incomplete.md`, which tells how to read a page as a picture: omb cannot yet.

## Time

Two files, with the host at five times its load; three runs of upstream, one of this package with `--release`:

| File | Upstream | Here |
| --- | --- | --- |
| reportlab, 167 pages, 508 KB of text | 408 to 579 ms | 348 ms |
| typst, 163 pages, 528 KB of text | 712 to 1131 ms | 649 ms |

Form 1040 of the IRS took 110 ms there and 36 ms here. The first file of a run is slower.

## Upstream's tests

The three tests of `pdf.rs` are in `convert_tests.blood`. Of pdf-inspector's own tests:

- `recorded_tests.blood` replays what they give to the searches for tables by lines, rectangles, tags and alignment, for charts and for drawn
  marks, and to the writer of tables: 172 calls whose results are compared in full. 1,619 of the crate's 1,636 tests ran for the record; 17 need files
  that are not published with it.
- `bidi_tests.blood` has the tests of `bidi.rs`, but for the ones of brackets in runs of their own and of long lines of punctuation.
- Dropped: tests of helpers inside of these searches, of the budget of the structure tree, of reading order around pictures, and of
  the other modules. They call functions that have another shape here, or features that omp does not use (regions, OCR, Python); the files above
  go through the same code. No file is known to take the way around pictures.

## Making the comparison again

    cargo build --release --offline --manifest-path oracle/Cargo.toml --target-dir SCRATCH/target
    python oracle/make_pdfs.py SCRATCH/pdf 25
    python oracle/make_tables.py SCRATCH/tables 30
    python oracle/damage.py SCRATCH/damaged 4000 SCRATCH/pdf/hand_*.pdf ..
    python oracle/record.py SCRATCH/target/release/pdf-media-oracle fixtures FILE..
