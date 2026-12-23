# Parity of omb_documents

Upstream: oh-my-pi at `6259f67` (19.8.11). Fixtures: Bun 1.5.0.

| Upstream | Here |
|---|---|
| `coding-agent/src/markit/registry.ts`, `types.ts` | `registry.blood`, `types.blood` |
| `markit/converters/docx.ts` | `docx.blood`, `images.blood`; the HTML comes from `omb_utils.docx` |
| `markit/converters/pptx.ts`, `xlsx.ts`, `epub.ts` | the files of the same names |
| `markit/converters/xml.ts` | `xml.blood`; its `canonicalizeNames` is part of the parser |
| `Bun.XML.parse` for bytes, tree shape | `bun_xml.blood`, ported from Bun's `src/parsers/xml.rs` |
| `crates/natives/src/line_match.rs` | `line_match.blood` |
| `crates/natives/src/hpatch` | `hpatch.blood` |

Missing: `markit/converters/pdf`. Another package provides it as the service `PdfConverter`.

`MarkitOptions` (`describe`, `transcribe`, `prompt`) is left out: no converter reads it. The class `Markit` is two functions.

## Differences

Documents:

- Upstream has no limit on what a document becomes, and runs out of memory or time. Here these end in an error: more than 256 MB of Markdown, or of pictures written; more than 512 MB unpacked when parts are read again and again; more than 16.7 million elements, texts and attributes in a part.
- A DOCX is refused when it has more than 6 million tags, 50,000 footnote references, 2,000 continued cells in a table row, 100 levels in a numbering, 500 attributes on an element or 100 styles based on each other, or when its links and styles would be copied to more than 1 GB. Their conversion takes quadratic time or space.
- `convert_file` reads at most 256 MB, also for a PDF.
- Text that entities add to an XML part is limited to 64 MB, besides Bun's own limits.
- XML nested deeper than 100,000 elements fails with the message of a `RangeError`. Bun's parser has the same limit, but Bun fails with that message already between 5,000 and 50,000, when it makes objects of the result. Content models in a DTD have the same limit; in Bun it depends on the stack.
- Some damaged ZIP files are refused with another message, as `packages/utils/PARITY.md` says.

Lines: none known.

Patches: upstream leaves a partial result after a failure, and its caller removes it. Here it is removed at once. As upstream, the result is written directly, not renamed into place.

## Tests

Ported: `xlsx-converter.test.ts` (3), `pptx-converter.test.ts` (1), `epub-converter.test.ts` (3), the tests of `line_match.rs` (8) and `hpatch/mod.rs` (5, two of them in one). Nothing was dropped from those files. `pdf-converter.test.ts` belongs to the PDF package.

Compared with upstream's own code, beside the fixtures, without a difference: 60,000 XML documents, 6,000 office documents and books, 30,000 sets of patterns, 2,000 patches; about a third to two thirds of each were damaged. The largest XML part takes about 2.5 s and 620 MB.

Not proven: files that Word, PowerPoint, Excel or an e-book program wrote, since all documents were generated; and patches made by `hdiffz` itself beyond upstream's two fixtures, since the program was missing. The oracle has an encoder of its own.
