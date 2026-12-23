# omb_natives_media parity

Follows `crates/natives/src/svg.rs` of omp 19.8.11 (6259f67), which draws with resvg and usvg 0.50 (features `svgz`, `text`, `system-fonts`, `raster-images`), tiny-skia 0.12, roxmltree 0.21, simplecss 0.2, svgtypes 0.16 and kurbo 0.13. Those crates are ported, not wrapped. Nothing comes from Blood's `pkg/svg`.

| Upstream | Here |
| --- | --- |
| `svg.rs` | `rasterize.blood` |
| tiny-skia | `raster/`: paths, strokes, dashes, the two scan converters, hairlines, both pipelines, gradients, patterns, all blend modes, masks |
| roxmltree, simplecss, svgtypes | `svg/xml`, `svg/css`, `svg/values` |
| usvg | `svg/tree`, `svg/convert`, `svg/paint`, `svg/use`, `svg/image`, `svg/filter`, `text/` |
| kurbo (lengths along paths) | `text/path_measure` |
| resvg | `render/` |
| fontdb, skrifa, harfrust | `omb_fonts`: `system`, `glyph_path`, `bitmaps`, `shape` |

## Differences

Fonts and text:

- Scripts that need more than their OpenType features in order get the bare glyphs of their letters: Arabic, Syriac, N'Ko and Mongolian do not join; Indic scripts, Khmer, Myanmar, Tibetan, Thai with Sara Am, and Hangul from single jamo are not rearranged. Right-to-left runs are ordered by a short form of the bidirectional algorithm without embeddings and isolates.
- A variable font is drawn with its default instance.
- A run of more than 1024 characters is shaped in pieces, cut after a space.
- Coloured glyphs are drawn from PNG pictures in `CBDT` alone, as Noto Color Emoji has them. The tables `COLR`, `SVG ` and `sbix` are not read; such a glyph shows its plain outline, if it has one.
- `FONTCONFIG_FILE` and the files and elements that fontconfig-parser knows are read. A directory is listed in the order of its names, where fontdb takes the order of the file system; it decides only between two files with the same face, and which font serves a missing character.

Pictures:

- A GIF inside an SVG shows its first frame on the canvas of the GIF; resvg places a smaller first frame in the corner.
- PNG, JPEG and WebP go through Blood's `image`, whose JPEG pixels differ by up to 5 of 255 from zune-jpeg's. What it refuses is left out.
- The PNG that comes out has other bytes for the same pixels.

Limits that upstream lacks. Beyond them the file is refused with an error, unless another effect is named:

| What | Limit |
| --- | --- |
| SVGZ, unpacked | 256 MiB |
| Text that entities make | 32 MiB |
| Elements; of these repeated by `use` | 1,000,000; 100,000 |
| Namespace bindings at one place | 1000 |
| Links from `href` to `href` | 256, the rest is not looked at |
| Selector tests; parts of a selector | 10,000,000; 256, the rule is dropped |
| Things drawn; points of all paths | 1,000,000; 40,000,000 |
| Points of a path that is filled; stroked | 4,000,000; 1,000,000 |
| Characters shaped, each font anew | 20,000,000 |
| Fonts asked for missing characters | 40,000 times for each `Fonts`, 32 for each piece of text; then the box for missing glyphs |
| SVG files in each other | 6, the inner one is left out |
| Pixels of a picture inside | 32,000,000, it is left out |
| Pixels of layers, masks and pictures at one time | 100,000,000 |
| Steps of drawing | 1,000,000,000 (a pixel is one, or an eighth in a plain colour; a path at least 500, a layer 1000) |
| Octaves of `feTurbulence` | 24; more add less than one step of a colour |

## Tests

Of `svg.rs` all six are ported: `text_survives_a_generic_family_naming_a_missing_font` (with the fonts of the fixtures in place of those of the machine), `repoints_only_dangling_generics_to_the_closest_installed_family`, `rasterizes_svg_at_intrinsic_size`, `scales_past_intrinsic_size_within_limits`, `pads_canvas_to_whole_cells`, `rejects_unbounded_render_surface`. None is dropped. resvg's own test files are not in the crate.

`draws every case as resvg does` compares the premultiplied pixels of `fixtures/cases.txt` with what resvg made of them (`oracle/README.md`).

476 pictures (450 small ones for single features and mixtures of them, and 26 charts, one of each kind that `auto-graph` draws):

| | Measured | The test allows for each picture |
| --- | --- | --- |
| Mean difference of a channel | 0.0006 of 255, all but 0.00004 of it from four JPEG files | 0.25 |
| Pixels that differ by more than 8 | 9 of 4,604,473 | 1 in 1000 |
| Greatest difference | 69 | none |

All but a handful are the same byte for byte, those with text among them. The rest are curves that cross the edge of the canvas: tiny-skia cuts them there with roots from `acos` and `cos`, and the last bit of those decides which of its two methods it takes.

Measured once and not recorded: 1500 random shapes and strokes, 645 more charts and the cases above, 2614 pictures in all, of which 2602 were the same and 46 of 67,928,079 pixels differed by more than 8. With the fonts of one machine (61 faces) `SystemFonts.Host` found the same faces and generic families as fontdb, and a line of text that needs other fonts came out the same.

`fixtures/errors.txt` holds usvg's answers to 61 broken files. `damaged_tests` draws 5712 damaged cases, 998 runs of random bytes, and 24 files made to take without end; for the latter the steps of drawing are cut to a tenth, because the test build is slow. With all steps, in a release build on a machine with six times more work than cores, the slowest took 12 seconds.

A chart of `ca_charts` at 960 x 720 pixels, the least of 100 runs on the same busy machine in a release build: bars 6.5 ms to draw and 16.6 ms with the PNG, against 6.1 and 24.3 ms upstream; a treemap 11.1 and 18.8 against 9.9 and 24.1; a scorecard 6.6 and 17.3 against 4.3 and 22.7.

## Licences

`LICENSE-usvg`, `LICENSE-resvg`, `LICENSE-roxmltree`, `LICENSE-simplecss`, `LICENSE-svgtypes` and `LICENSE-kurbo` (all MIT or Apache-2.0) and `LICENSE-tiny-skia` (BSD) cover the ported files; each names its source in its first lines. The charts in `fixtures/cases.txt` were drawn by upstream's own code from made-up tables. The fonts of the tests are in `packages/fonts/fixtures/faces` with their licences.
