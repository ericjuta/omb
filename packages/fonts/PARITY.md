# Parity of omb_fonts

Follows the crate `ttf-parser` 0.25 (`LICENSE-ttf-parser`, MIT or Apache-2.0) where pdf-inspector 1.27.1 uses it, and
pdf-inspector's own reader of Type 1 encodings (`LICENSE-pdf-inspector`, MIT).

| Part | State |
| --- | --- |
| Table directory, collections, `head`, `maxp`, `hhea`, `hmtx`, `post`, `OS/2` | Read as far as `Program` asks |
| `cmap` formats 0, 2, 4, 6, 8, 10, 12, 13 | Done; format 14 maps nothing, as in upstream's use |
| CFF: indexes, charsets, encodings, CIDs, outlines | Done |
| `glyf` | Only whether a glyph draws |
| Type 1 | The encoding in the clear text; the encrypted part is not read |
| CFF2, variations, kerning, `GSUB`, bitmaps, colour | Missing |
| `name` table | Missing: no caller yet |
| Outlines from `glyf`, metrics of the line, system fonts | Missing: for page drawing and SVG |

Bounds that upstream lacks: a composite glyph is followed for at most 256 parts.
