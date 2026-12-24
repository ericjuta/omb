# omb_pdf_draw parity

Follows omp 19.8.11 (6259f67): `crates/natives/src/pdf/render.rs`, which draws with hayro 0.10, and `packages/coding-agent/src/tools/read-pdf.ts`. The crates are ported, not wrapped. Nothing comes from Blood's `pkg/pdf`.

| Upstream | Here |
| --- | --- |
| `splitPdfImageReadPath` | `page_name.blood` |
| `renderPdfPageScreenshot` up to the browser | `shot.blood`, `rasterizer.blood` |
| `render.rs` | `renderer.blood`, `page/page.blood` |
| hayro | `page/drawer` |
| hayro-interpret | `page/interpret`, `state`, `color`, `function`, `shading`, `image` |
| hayro-syntax | `omb_pdf_media` for the file; `page/lexer`, `access` |
| hayro-font, hayro-cmap, hayro-postscript | `page/fonts`, `codes`, `type1`, `name_tables`, `foxit_fonts`, `function` |
| hayro-ccitt, hayro-jbig2, hayro-jpeg2000, zune-jpeg | `page/fax`, `jbig2`, `jpx`, `jpeg` |
| moxcms, pic-scale | `page/icc`, `image` |
| vello_common, vello_cpu, kurbo, ab_glyph_rasterizer | `canvas/` |
| skrifa's two hinters | `page/autohint`, `stemhint`; outlines are in `omb_fonts` |

## Differences

The file:

- It is opened by `omb_pdf_media`, with its repairs and not hayro's. What that drops as damaged is read again with less care (`page/mend`), but not in an encrypted file. A file without a readable page is `ERR_PDF_LOAD`.
- `missing` names damaged and huge images and content that cannot be read. Upstream leaves them out and says nothing.

Drawing:

- Outlines of glyphs are kept, not their pictures.
- Fonts that work only with their own instructions (`is_hint_reliant` of skrifa) are drawn without them. The choice of a script for hinting does not follow substitutions in `GSUB`.

Colours and images:

- A profile is read by its matrix, curves and tables. The `cicp` tag has no effect.
- JPEG samples of coarser channels are spread otherwise than in zune-jpeg.
- Of the colour space inside a JPEG 2000 file only the number of channels and the luminance forms count; its profile has no effect. A palette in the file is not applied; neither does upstream.

Text:

- In a small part of the hinted glyphs a stem has another shade; see the figures below.

Limits that upstream lacks. A page beyond the first one is `ERR_PDF_RENDER`; beyond the others the thing is left out:

| What | Limit |
| --- | --- |
| Steps of drawing a page | 2,000,000,000, about 3 to 10 s |
| File; one unpacked stream; the content of a page | 512 MB; 64 MB; 64 MB and one stream |
| Pixels that layers, clips and masks hold at one time | 400,000,000 |
| Forms, patterns, glyphs and masks in each other | 50 |
| Samples of a JPEG, JPEG 2000 or fax image; pixels of all regions of a JBIG2 image | 120,000,000; 1,500,000,000 |
| Dashes of one path | 100,000, then the line is whole |
| Fonts of a page | 4096 |
| Damaged objects read again | 100,000 |

## Tests

Ported:

- `render.rs`: all four.
- `read-pdf-rasterizer.test.ts`: both, as `PDF page rendering with the built-in rasterizer`.
- hayro-interpret 0.10: the tests of functions, nesting and lattices, in `page/function_tests.blood`.

Not ported: the unit tests of the other crates. Those of hayro-syntax are about parsing, which is `omb_pdf_media` here; those of hayro-postscript, hayro-cmap, hayro-font, hayro-jbig2 (memory accounts and segment headers) and hayro-jpeg2000 (one example of the standard) test parts that are built otherwise here. The pages below go through all of these parts instead.

Compared with what upstream makes of the same page, in values of 0 to 255:

| Pages | Largest difference |
| --- | --- |
| 18 of `oracle/cases.py`: lines, text, fonts, colours, shadings, patterns, transparency, images | 3 |
| 4 of these with hinted text | 3 |
| 43 JBIG2 images | 0 |
| 49 JPEG 2000 images | 2 |

The tests hold all of these. Measured once and not kept as a test: the 87 pages of the 49 files in `packages/pdf_media/fixtures`, at 874 pixels. Without hinting 84 differ by 3 at most, two by 12 in single pixels, and one page of a damaged file has the right font here and another one upstream. With hinting 27 differ by 3 at most and 59 by 4 to 200 in single pixels, at most 0.05 % of a page by more than 8.

27,800 damaged copies of the test files gave no crash and took 2 s at most. A page of the 87 takes 34 ms on average in an optimised build, with 20 MB of memory for all.

Not proven: scans in earnest, since no large JPEG 2000 or JBIG2 image was timed; fonts with their own hinting instructions; CMYK documents from print shops.

## Licences

All sources are permissive; the notices are in `LICENSE-*`.

| Source | Licence |
| --- | --- |
| hayro and its parts | MIT or Apache-2.0, `LICENSE-hayro` |
| vello, kurbo | MIT or Apache-2.0, `LICENSE-vello`, `LICENSE-kurbo` |
| skrifa | MIT or Apache-2.0, `LICENSE-skrifa` |
| moxcms, pic-scale | BSD-3-Clause or Apache-2.0, the same text by the same author, `LICENSE-moxcms` |
| zune-jpeg | MIT, Apache-2.0 or Zlib, `LICENSE-zune-jpeg` |
| Adobe's CMaps and font metrics | BSD-3-Clause, `packages/pdf_media/LICENSE-adobe` |
| ab_glyph_rasterizer; the encodings of PDFBox; the reading of packed CMaps after pdf.js | Apache-2.0, `LICENSE-apache` |
| The stand-in fonts of PDFium | BSD-3-Clause, `LICENSE-foxit` |
| `CGATS001Compat-v2-micro.icc` of saucecontrol's Compact ICC Profiles | CC0 1.0 |
| DejaVu Sans in `fixtures/fonts.pdf`, from `omb_fonts` | Its own free licence, `packages/fonts/fixtures/faces/LICENSE-dejavu` |
| The JPEG pictures in `fixtures/images.pdf`, from the tests of Blood's `image` | MIT |

OpenJPEG only wrote the images of `fixtures/jpx.pdf`; no code of it is here.
