# omb_natives_media parity

Follows `crates/natives/src/svg.rs` and `snapcompact.rs` of omp 19.8.11 (6259f67), which draws with resvg and usvg 0.50 (features `svgz`, `text`, `system-fonts`, `raster-images`), tiny-skia 0.12, roxmltree 0.21, simplecss 0.2, svgtypes 0.16 and kurbo 0.13. Those crates are ported, not wrapped. Nothing comes from Blood's `pkg/svg`.

| Upstream | Here |
| --- | --- |
| `svg.rs` | `rasterize.blood` |
| tiny-skia | `raster/`: paths, strokes, dashes, the two scan converters, hairlines, both pipelines, gradients, patterns, all blend modes, masks |
| roxmltree, simplecss, svgtypes | `svg/xml`, `svg/css`, `svg/values` |
| usvg | `svg/tree`, `svg/convert`, `svg/paint`, `svg/use`, `svg/image`, `svg/filter`, `text/` |
| kurbo (lengths along paths) | `text/path_measure` |
| resvg | `render/` |
| `snapcompact.rs` | `frames`, `frames_font`, `frames_data` |
| fontdue 0.9.5, without `simd` | `frames_raster` |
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
| SVG files of a picture together, unpacked | 64 MiB |
| Nodes of all these files: read, repeated and drawn | 3,000,000 |
| Steps of reading and converting all of them | 1,000,000,000 (a byte of a value each time it is read, an element on the way to one, a rule that is tested, a quarter of a point) |
| Bytes of the lists that are made for all of them | 1 GiB: texts, nodes, attributes, paths, letters, fonts that are read. What is freed again counts too |
| Names of namespaces and entities | 256 bytes |
| Attributes of one element | 65,536 |
| Text that entities make | 32 MiB |
| Elements; of these repeated by `use` | 1,000,000; 100,000 |
| Namespace bindings at one place | 1000 |
| Links from `href` to `href` | 256, the rest is not looked at |
| Selector tests; parts of a selector | 10,000,000; 256, the rule is dropped |
| Things drawn; points of all paths | 1,000,000; 40,000,000 |
| Points of a path that is filled; stroked | 4,000,000; 1,000,000 |
| Characters shaped, each font anew | 20,000,000 |
| Fonts asked for missing characters | 40,000 times for each `Fonts`, 32 for each piece of text; then the box for missing glyphs |
| SVG files in each other | 6, the inner one is left out. The other limits of this table count for each file, the first four for all of them together |
| Pixels of a picture inside | 32,000,000, it is left out |
| Pixels of layers, masks and pictures at one time | 100,000,000 |
| Steps of drawing | 1,000,000,000 (a pixel is one, or an eighth in a plain colour; one of a picture inside eight, by its header; a point sixteen, on a stroke eighty; a path at least 500, a layer 1000) |
| Dashes of a path and pieces of its curves | 4,000,000, then it has none |
| Octaves of `feTurbulence` | 24; more add less than one step of a colour |

What the worst file that is allowed costs, by reading the code and not measured: the two counts of steps, with 1 to 5 nanoseconds for most of them, so 2 to 10 seconds on one core; and 1 GiB of lists, up to twice that while they grow, with 400 MB of pixels beside them, 130 MB for the picture that is being unpacked, and up to eight times the length of the one value that is being read. An ordinary element costs a few hundred steps and less than 1500 bytes, so refusals begin near 750,000 elements.

Frames:

- The variant is an `enum`, so the error for an unknown one is gone.
- The PNG has the same header, colours and pixels, but other bytes.
- Where a font is damaged, ttf-parser keeps the part of an outline that it read before the damage and draws it; here the character counts as missing. The same goes for a component of a glyph that is damaged.
- Components of a glyph that are laid point on point, or whose offsets are scaled too, follow skrifa; ttf-parser puts the former at the origin and leaves the latter unscaled.
- Outlines of `CFF2` are not read, so such a font is passed over.
- Limits that upstream lacks, each with an error: 67,108,864 pixels in a frame (upstream's largest shape has 6,635,776), 64 MiB of text, 200,000 lines in a glyph and 8,000,000 in all glyphs of a page.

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

`fixtures/errors.txt` holds usvg's answers to 61 broken files. `damaged_tests` draws 5712 damaged cases, 998 runs of random bytes, and 26 files made to take without end; for the latter the steps of drawing are cut to a tenth, because the test build is slow. With all steps, in a release build on a machine with six times more work than cores, the slowest took 12 seconds.

A chart of `ca_charts` at 960 x 720 pixels, the least of 100 runs on the same busy machine in a release build: bars 6.5 ms to draw and 16.6 ms with the PNG, against 6.1 and 24.3 ms upstream; a treemap 11.1 and 18.8 against 9.9 and 24.1; a scorecard 6.6 and 17.3 against 4.3 and 22.7.

Of `snapcompact.rs` all ten are ported, in `frames_tests`. `file_cmap_read_matches_the_parsed_face_table` compares `omb_fonts.data_covers`, which stands for upstream's own reading of the table, with the parsed table for 27 faces of one collection in place of the machine's fonts. From `middle_dot_renders_unicode_outline_despite_mac_roman_collision` the line about fontdue's own search for characters is left out: there is none here.

`draws every case as upstream does` compares 440 texts with seven faces (the bundled one, four of DejaVu, and two made of random TrueType and CFF contours, components at odd scales included), cells from 1 to 60 pixels, one and two columns, both inks and up to three copies of a line: all pixels, sizes, depths and lists of colours are the same, and so are the errors. tiny-skia's coverage was not tried, since fontdue's own way gives upstream's pixels. `chooses the faces that upstream does` asks 200 sets of up to 25 faces for 12 texts each. `damaged fonts end in an answer` draws from 400 damaged copies of a font.

Measured once and not recorded: with the 61 faces of one machine, eight texts in Latin, Greek, Chinese, Korean, Hebrew and emoji got the same face, and the pictures of the six that have one, five of them from the CFF outlines of Noto Sans CJK, were the same.

A full page with the bundled face, the least of 100 runs in a release build on a busy machine, PNG and Base64 included:

| Page | Here | Upstream |
| --- | --- | --- |
| 1568 pixels, cells of 8 x 13, six inks | 49 ms (3 without the PNG), 226 KB | 156 ms, 249 KB |
| 1568 pixels, cells of 8 x 8, black, two copies | 28 ms, 94 KB | 113 ms, 101 KB |
| 2576 pixels, cells of 5 x 8, six inks | 147 ms, 625 KB | 539 ms, 683 KB |

The first choice of a face took 0.35 s to find the fonts and 0.08 s to choose, against 0.64 s for the choice alone upstream, which draws up every glyph of a font at once.

## Licences

`LICENSE-usvg`, `LICENSE-resvg`, `LICENSE-roxmltree`, `LICENSE-simplecss`, `LICENSE-svgtypes` and `LICENSE-kurbo` (all MIT or Apache-2.0) and `LICENSE-tiny-skia` (BSD) cover the ported files; each names its source in its first lines. `frames_raster` is a port of fontdue (`LICENSE-fontdue`, MIT), and `frames_data` holds a subset of DejaVu Sans Mono from upstream (`LICENSE-dejavu`). The faces in `fixtures/frames_faces.ttc` are made by `oracle/frames/make_faces.py`. The charts in `fixtures/cases.txt` were drawn by upstream's own code from made-up tables. The fonts of the tests are in `packages/fonts/fixtures/faces` with their licences.
