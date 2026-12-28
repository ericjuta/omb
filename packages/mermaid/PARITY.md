# omb_mermaid parity

Upstream `crates/natives/src/mermaid` at 19.8.11: Mermaid flowcharts, state, sequence, class and entity diagrams and XY charts as ASCII or Unicode art, with ANSI or HTML colors. Also `packages/utils/src/mermaid-ascii.ts`.

| Upstream | Here |
|---|---|
| `mermaid::render`, `RenderOptions` | `render(text, options, mode)`, `RenderOptions`; the color mode is an argument of its own |
| `renderMermaidAscii`, `MermaidRenderOptions`, `MermaidTheme` | `render_mermaid_ascii`, `MermaidOptions`, `MermaidTheme` |
| `renderMermaidAsciiSafe` | `render_mermaid_ascii_safe` |
| `extractMermaidBlocks` | `mermaid_blocks`, without the hash, which is `omb_utils.bun_hash(source)` |
| `detect_diagram_kind`, `detect_color_mode` | the same names |
| `parse_flowchart`, `parse_sequence_diagram`, `parse_class_diagram`, `parse_er_diagram` | the same names |

Nothing is missing. `omb_utils` still has to export its `mermaid-ascii` module from here.

## Differences

- **Size.** A drawing of more than 67,108,864 cells is an error, "Mermaid diagram is too large to draw". Upstream has no limit: with a `paddingX` of a thousand million it asks for 11 GB and aborts when it does not get them.
- **Limits.** `RenderOptions.limits` bounds the source, its nodes, edges and subgraphs, the search for ways and the drawing, for whoever draws while somebody waits. Without them everything is drawn as upstream does. `A & B --> C & D` is counted before its edges are made: 30 nodes that are all joined to each other are 300 bytes and took 20 s.
- **Nesting.** Nested subgraphs are laid out without recursion.
- **Values far outside a chart's axis.** Only the cells on the canvas are visited. Upstream visits all of them: a bar of ten million on an axis to 1 takes it 6 s, and more than a minute in a horizontal chart. There its 32-bit columns also wrap around for a value such as 1e30, and the bar runs from the axis to the left edge instead of to the right.
- **Control characters.** A label with a raw U+0000 or U+0001 can stand a column off. Those two mark the second cell of a wide character and the spaces of a label.

Upstream's oddities are kept. Two that look like mistakes here: a message to the sender itself with a label of several lines breaks its row, and a class relationship's cardinalities are parsed but not drawn.

## Checks

`fixtures/mermaid.json` is upstream's own gallery of 408 cases, byte for byte. All of them match.

A small program built from the upstream sources drew the same random input: diagrams of every kind and dense flowcharts with random options, themes and color modes, and damaged copies of the gallery. The last run was 25,000 cases without a difference. What earlier runs found is in `fixtures/found.json`, with upstream's output.

## Tests

Of upstream's 110 Rust tests, 109 are here under their own names or, for the two on labels in shapes, as cases of `renders_every_shape_in_unicode_and_ascii`. Both TypeScript tests are here too.

- `rgb_mixing_matches_alpha_compositing` is left out: nothing calls the function it tests.
- The shape tests draw whole diagrams. Upstream tests a routine that the product does not use and that draws some shapes in another way.
- `javascript_number_formatting_matches_known_outputs` is `ticks_round_like_javascript`, since `omb_omptype.js_number` formats numbers.

## Speed

The gallery ten times over, about 4,000 drawings, takes 0.31 s here and 0.27 s upstream, on a busy host.
