# omb_fonts

What a font program says about its glyphs. Pure Blood. It also gives outlines, places the glyphs of a text and finds the fonts of the system; `omb_natives_media` draws them.

```blood
let p = omb_fonts.Program.open(bytes)            // TrueType, OpenType, a collection's first font, or bare CFF
p.glyph_count()
p.glyph_name(gid)      p.glyph_by_name(name)     // `post` table, then CFF charset
p.glyph_cid(gid)       p.glyph_by_cid(cid)       // CFF fonts with CIDs; `has_cids` tells which
p.advance(gid)                                   // `hmtx`, in font units
p.draws(gid)           p.is_blank(gid)
p.style()                                        // italic, bold, fixed pitch, weight
let tables = p.subtables()                       // the `cmap`, formats 0, 2, 4, 6, 8, 10, 12 and 13
p.glyph_by_char(tables, char)
tables[0].each(p.data.view_of()) { code, gid => .. }

omb_fonts.builtin_encoding(bytes)                // the encoding in the clear text of a Type 1 program
omb_fonts.cff_font_name(bytes)
```

Below `Program` are `Sfnt` (tables by tag, `fonts_in_collection`) and `Cff` (`glyph_by_code` with the font's own encoding,
`outline`). They hold positions in the font and take its bytes with each call, so that one buffer serves all of them.

Every read is checked against the length of the data, subroutines and composite glyphs are bounded in depth and in number, and
a damaged table gives `None` or fewer glyphs.

`oracle/make_fonts.py` makes the fonts in `fixtures/` with fontTools and records what fontTools reads from them.

## Outlines, shaping and system fonts

For SVG text and for drawing pages.

```blood
fn letters(p: omb_fonts.Program, text: Vec<(u32, u64)>) {
    let shaper = p.shaper()
    for g in shaper.shape(p, text, omb_fonts.ShapeOptions {}) {
        // g.gid stands g.dx, g.dy from the pen, which then moves by g.advance.
        let outline = p.path(g.gid)
    }
}
```

- `Program.path(gid)` gives the outline of a TrueType or CFF glyph as `PathPart`s, in font units with y upward. A blank glyph has an empty one, a missing glyph none.
- For hinting, `Program.points(gid)` gives the bare points of a `glyf` outline, and `Cff.noted_outline` a CFF outline with its stems, masks and alignment zones.
- `Program.measures()` gives ascent, descent, x-height and the places of lines, as skrifa reads them.
- `Program.shaper()` reads what shaping needs; keep it with the program. `shape` takes characters with their byte offsets and gives glyphs from left to right. It applies `GSUB`, `GPOS`, the old `kern` table, marks and spaces that the font lacks. Letters with marks are not composed first, and complex scripts get the glyphs of their single letters.
- `Program.bitmap(gid)` tells where the PNG picture of a coloured glyph lies.
- `FontDb` holds faces and finds one by family, weight, stretch and style with the rules of CSS. `add_data` takes a font file.
- The service `SystemFonts` finds the fonts of the machine: `find()` reads fontconfig's files and the names in every font file of their directories; `read` and `covers` open one file. Its layer is `SystemFonts.Host(FontVars.read())`; `SystemFonts.None` has no fonts, for tests.

These parts follow skrifa 0.49, harfrust 0.15 and fontdb 0.24 (`LICENSE-skrifa`, `LICENSE-harfrust`, `LICENSE-fontdb`) and are written from the OpenType specification but for the search. `fixtures/faces/shapes.txt` holds what harfrust makes of 21 texts; `packages/natives_media/oracle` records it.
