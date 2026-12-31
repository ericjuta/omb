# omb_natives_media

Draws SVG files as PNG, as upstream's `rasterizeSvg` does, and paths into pixels for whoever needs them.

## SVG

```blood
fn preview(svg: [u8]) -> Vec<u8> needs { omb_fonts.SystemFonts } fails { omb_natives_media.SvgError } {
    let fonts = omb_natives_media.system_fonts()
    omb_natives_media.rasterize_svg(svg, omb_natives_media.SvgOptions { max_width: 800, max_height: 600, scale: 2.0 }, mut fonts)?
}
```

- `system_fonts()` looks through the font directories, which takes much longer than drawing. A program that draws more than once uses the service `SvgPainter` with its layer `Live()`: it looks once, and gives each picture its own `Fonts`.
- SVG and SVGZ are told apart by their first bytes.
- The picture is drawn at `scale` times its own size and shrunk to fit the limits. The limits together may not exceed 16,777,216 pixels.
- All SVG files of a picture, those in `data:` links included, share one `SvgBudget`. `rasterize_svg_within` takes one from you: call its `stop()` from another task when the time is up or nobody waits any more, and the drawing fails at its next step. `SvgOptions.work` limits the steps of drawing; with fewer, no single step lasts long.
- Whoever changes the reader or the drawing: charge before the work, by the bytes that are read or kept (`svg/budget.blood`). Read attributes through `Doc.own` and `Doc.attr_span`, go through siblings with `Doc.next`; these pay by themselves, and find nothing any more once the budget is over.
- With `cell` the limits round down to whole cells, and the canvas has transparent pixels to the right and below up to whole cells.
- No file is read but fonts. Pictures inside count only as `data:` links.
- `draw_svg` gives the same picture as a `Surface` in place of a PNG.
- The work takes from under a millisecond to some seconds for a hostile file, so run it off the main loop.
- `SvgError.message` is upstream's text.

A program provides `omb_fonts.SystemFonts.Host(omb_fonts.FontVars.read())`. `SystemFonts.None` has no fonts; add your own with `Fonts.new(db)`, where `db.add_data(bytes)` took a font file.

## Paths

`raster/` knows nothing of SVG or fonts.

```blood
let surface = Surface.new(200, 100) ?? return
let b = PathBuilder.new()
b.move_to(10.0, 10.0)
b.cubic_to(60.0, 0.0, 90.0, 80.0, 150.0, 90.0)
if (move b).finish() is .Some(path) {
    let paint = Paint { shader: .Solid(Color.from_rgba8(200, 30, 30, 255)), blend: .Multiply }
    surface.fill_path(path, mut paint, .Winding, Transform.from_rotate(10.0), [])
    surface.stroke_path(path, mut paint, Stroke { width: 2.0 }, Transform {}, clip.data)
}
```

- A `Surface` holds premultiplied RGBA, 8 bits each. `into_straight` and `from_straight` change to and from straight alpha.
- A `Shader` is a colour, a gradient (`Shader.linear`, `Shader.radial`) or a picture (`Pattern`). A paint comes back from each call as it was; it is `mut` because its picture is lent to the drawing.
- The last argument is a clip: empty, or one byte of coverage for each pixel. `Mask.fill_path` and `Mask.intersect_path` make one from paths.
- `BlendMode` has the Porter-Duff operators and the blend modes of PDF and CSS.
- `Path.stroke`, `Path.dashed` and `Path.transform` give new paths. `Path.tight_bounds` is the box of the curve, `path.bounds` that of its points.
- Outlines of glyphs come from `omb_fonts`: `Program.path(gid)` in font units with y upward.

## Frames

`frames*.blood` draw a transcript as a picture for a model, as upstream's `resolveSnapcompactFont` and `renderSnapcompactPng` do.

```blood
fn frame(mut fonts: omb_natives_media.SnapcompactFonts, chars: str, page: str) -> str needs { omb_fonts.SystemFonts } fails { omb_natives_media.SnapcompactError } {
    let .Some(font_id) = fonts.resolve(chars) else { return "" }
    omb_natives_media.render_snapcompact_png(fonts, page, omb_natives_media.SnapcompactOptions { size: 1568, font_id, cell_width: 8, cell_height: 13 })?
}
```

- `system_snapcompact_fonts()` finds the fonts of the machine. Call it once and keep the `SnapcompactFonts`: it holds the faces that were read, and the numbers from `resolve` count only in it.
- A program that draws more than one page uses the service `SnapcompactPainter` with its layer `Live()`: it keeps the faces, for all tasks.
- `resolve` gives the one face that has all characters, an installed one if there is any, else the bundled subset of DejaVu Sans Mono. It takes each character once; a face without them is turned down by its table of characters alone. The first call may take some tenths of a second.
- `render_snapcompact_png` only reads `fonts`, so pages can be drawn side by side. The PNG comes in Base64. A character without a glyph is an error, also one beyond the last cell.
- `U+000E` and `U+000F` switch gray ink on and off, `█` fills its cell. The caller has made all other line breaks and counts cells with the same ranges of wide characters.
