# Parity of omb_fonts

Follows the crate `ttf-parser` 0.25 (`LICENSE-ttf-parser`, MIT or Apache-2.0) where pdf-inspector 1.27.1 uses it, and
pdf-inspector's own reader of Type 1 encodings (`LICENSE-pdf-inspector`, MIT).

| Part | State |
| --- | --- |
| Table directory, collections, `head`, `maxp`, `hhea`, `hmtx`, `post`, `OS/2` | Read as far as `Program` asks |
| `cmap` formats 0, 2, 4, 6, 8, 10, 12, 13 | Done; format 14 maps nothing, as in upstream's use |
| CFF: indexes, charsets, encodings, CIDs, outlines | Done |
| `glyf` | Outlines, without hinting |
| Type 1 | The encoding in the clear text; the encrypted part is not read |
| Metrics of the line | Done, as skrifa 0.49 reads them (`LICENSE-skrifa`) |
| Shaping: `GSUB`, `GPOS`, `kern`, marks | Done after harfrust 0.15 (`LICENSE-harfrust`), but for scripts that need more than their features in order, such as Arabic and the Indic ones; see `packages/natives_media/PARITY.md` |
| System fonts, names of faces | Done after fontdb 0.24 (`LICENSE-fontdb`) |
| Pictures of coloured glyphs | PNG in `CBDT` only; `COLR`, `SVG ` and `sbix` are not read |
| CFF2, variations | Missing: a variable font is its default instance |

Bounds that upstream lacks: a composite glyph is followed for at most 256 parts.
