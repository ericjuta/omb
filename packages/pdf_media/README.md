# omb_pdf_media

The text of a PDF as Markdown: omp's native `pdfToMarkdown`, which wraps the crate pdf-inspector 1.27.1. Pure Blood; `convert`
reads bytes and needs no file, process or network.

```blood
let out = omb_pdf_media.convert(bytes)?      // fails with ConvertError { message: "PDF conversion failed: .." }
out.markdown             // each page starts with `<!-- Page N -->`
out.title                // Option<str>, from the document information
out.page_count
out.pages_needing_ocr    // from 1: scans, and pages whose fonts do not tell their characters
out.has_encoding_issues
out.doubts               // Vec<PageDoubt { page, doubt }>: pages whose text is there but may be wrong or out of order
```

`markdown` is upstream's text: headings, lists, code, tables, `<u>`, `<s>`, `<sup>`, `<sub>`, Hebrew and Arabic in the order of reading. A
page that is nothing but a table has no `<!-- Page N -->` line, and a table that goes on over such pages is written once; upstream does the
same, so do not count pages by the markers.

`doubts` is not in upstream. A page whose text may be wrong has a line `[Note: ..]` below its marker, in the text that a model reads, or at
the top when the page has no marker. `Doubt.message()` is that sentence:

| Doubt | When |
| --- | --- |
| `Encoding` | A font does not tell all of its characters |
| `Damaged` | The content breaks off or is damaged in the file |
| `TooLarge` | The page is beyond a bound below; its text is missing |
| `Table` | So many lines are drawn that some ways to find a table are left out |
| `RightToLeft` | Marks that embed, override or isolate a direction, or a line from right to left of more than 4,000 characters |

`pages_needing_ocr` is meant for upstream's own notice (`prompts/tools/pdf-text-incomplete.md`), which a
caller of `convert` writes itself. `markdown` is empty when all pages are scans.

The layer `NativePdf` is this package as `omb_documents.PdfConverter`: `provide { omb_pdf_media.NativePdf }` makes
`omb_documents.convert` read PDFs. Its Markdown has the notes, and at the end the first sentence of upstream's notice with the pages
that need OCR; upstream's hint to read `doc.pdf:page<N>.png` is left out until omb can draw a page.

A damaged file is repaired as upstream does it (missing `%%EOF`, wrong `startxref`, lost cross-reference table, wrong lengths)
or gives the error. A file with an empty user password opens; one that needs a password gives `PDF is encrypted`.

## Bounds

File 512 MiB; 8 MiB for one unpacked stream, 64 MiB for the content of a page; 1,000,000 operations and 200,000 runs of text on a
page; 12,000,000 objects; nesting 100. A page beyond them has the doubt `TooLarge` and is listed in `pages_needing_ocr`.

## Files

| File | What it does |
| --- | --- |
| `object`, `parser`, `filters`, `document`, `encryption`, `reader` | The file: objects, streams, repair, decryption |
| `names`, `cmap`, `cmap_tables`, `fontmaps`, `font`, `decode` | From codes to characters and widths |
| `geometry`, `operators`, `paint`, `gaps`, `content`, `runs` | A page: runs of text with places, rectangles and lines |
| `folios`, `layout`, `text`, `items` | Page numbers, columns, lines |
| `headings`, `markdown`, `furniture` | Markdown |
| `table`, `table_rects`, `table_lines`, `table_struct`, `table_text`, `page_tables` | Tables by rectangles, lines, tags and alignment; charts, bands, pictures that part a page |
| `tags` | The structure tree of a tagged PDF |
| `underline` | Lines that underline or strike out |
| `bidi`, `bidi_tables` | Text from right to left |
| `scan`, `detector`, `quality` | Which pages have no readable text |
| `forms`, `doubts`, `convert`, `converter` | Form fields, notes, the whole, the layer for `omb_documents` |

A renderer of pages can start from `load`, `Doc`, `read_page` and `geometry`.
