# omb_fonts

What a font program says about its glyphs. Pure Blood; no system font is looked up and no outline is drawn on a page yet.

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

## For the next user: outlines, metrics, system fonts

- `Cff.outline(data, gid)` returns the segments of a glyph. `glyf` outlines are only looked at for being empty (`Sfnt.draws`); a
  function that returns the same `Outline` belongs beside it in `sfnt.blood`, with the component transforms of composite glyphs.
- Ascent, descent and units per em are not read yet: `Sfnt.table(data, "hhea")` and `be16` are what it takes.
- The search for a font on the system belongs in a file of its own that needs `std.sys.Fs`; everything here takes bytes only.

`oracle/make_fonts.py` makes the fonts in `fixtures/` with fontTools and records what fontTools reads from them.
