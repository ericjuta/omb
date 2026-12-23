# Parity of omb_pdf_media

Upstream is `crates/natives/src/pdf.rs` of oh-my-pi 19.8.11 (`6259f67`) with the crates pdf-inspector 1.27.1 (`LICENSE-pdf-inspector`,
MIT) and lopdf 0.45.0 (`LICENSE-lopdf`, MIT). The code here is written after them. The CMaps and collections in `cmap_tables.blood`
are Adobe's (`LICENSE-adobe`, BSD), as pdf-inspector carries them. Nothing of Blood's own `pkg/pdf` is used: it has no repair of
broken files, no encryption and none of the maps.

## What is the same

The order of upstream's `process_document`: open or repair the file, decrypt, decide which pages are scans, read the runs of text with
their widths and gaps, page numbers, columns, lines, headers and footers that repeat, headings by size, weight and number,
lists, code, joined hyphens, links, form fields, title, `pages_needing_ocr`, `has_encoding_issues`, and errors.

Measured with upstream's real code (`oracle/`):

| Set | Result |
| --- | --- |
| 357 whole files, 722 pages | 616 pages (85 %) with exactly the same text, 684 (95 %) but for `<u>`, 691 (96 %) with the same words in the same order; title, page count, `pages_needing_ocr`, `has_encoding_issues` and errors the same in all |
| 6,000 damaged files | none traps; each takes less than a second; the same ones open and the same ones are refused. Of 3,232 that open, 2,999 (93 %) have the same text but for `<u>`, 3,227 the same facts; of the 233 others all but 9 have a note |
| 330 pages in two files (one of reportlab, one of typst) | text is the same to the byte |

Of the 31 whole pages whose words or order differ, 30 have tables in upstream and one runs from right to left; all but one (`typst_math22`) have a note.

The set is made by reportlab, fpdf2, matplotlib, cairo, typst and by hand: one and two columns, tables, formulas, Type 1, Type 3,
TrueType and CFF fonts, fonts without `/ToUnicode`, Chinese, Japanese and Korean without fonts in the file, encrypted, linearized and broken
files. It has no output of Word, LaTeX, Acrobat or a browser, and no scan of paper: how near the text is there is not known.

38 of these files are in `fixtures/`; `oracle_tests.blood` compares facts and text, and names the seven whose text differs.

## Missing, with a note in the text

- Tables. Upstream finds them by lines, rectangles, tags and alignment and writes Markdown tables; here the cells come line by line. A page
  that seems to have a table has the doubt `Table`. The search is a rule of this package (cells below each other in three rows, or
  text in a grid) and errs to both sides: a table of two rows without lines gets no note, short lines in two columns may get one.
  A table also shifts the usual distance of lines, so that paragraphs of such a document may run together.
- The bidirectional algorithm (Hebrew, Arabic): doubt `RightToLeft`. Upstream itself writes the words of the test file backwards.
- `Encoding`, `Damaged`, `TooLarge` are told by this package only; upstream gives such text without a word, or with
  `has_encoding_issues` for the whole document.

## Missing, without a note, because no text is lost or moved

- Headings, lists and other roles from the tags of a tagged PDF: here size and weight decide, so the level may differ or a heading may be a
  paragraph.
- `<u>` and `<s>` for text that is underlined or struck.
- Regions of charts, side by side bands, and text around images as limits for lines.
- The words of formulas are in upstream's order in most cases, not in all.

## Differences

- Bounds on objects, forms, runs and total work (see `README.md`); upstream may take hours for a hostile page.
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

## Upstream's tests

The three tests of `pdf.rs` are in `convert_tests.blood`. The tests inside of pdf-inspector and lopdf are not ported one by one;
they test functions that differ here, and their work is done by the comparison above.

## Making the comparison again

    cargo build --release --offline --manifest-path oracle/Cargo.toml --target-dir SCRATCH/target
    python oracle/make_pdfs.py SCRATCH/pdf 25
    python oracle/damage.py SCRATCH/damaged 4000 SCRATCH/pdf/hand_*.pdf ..
    python oracle/record.py SCRATCH/target/release/pdf-media-oracle fixtures FILE..
