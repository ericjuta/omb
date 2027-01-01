# Parity with omp

Upstream: `packages/snapcompact` at 6259f67 (MIT, see the repository's `LICENSE`). `prompts/` and the numbers and names in `shapes.blood`, `chars.blood` and `layout.blood` are taken from it.

All of its functions are here.

## Another shape

| Upstream | Here |
| --- | --- |
| `SHAPES.anthropic` and so on, computed when the module loads | `resolve_shape(ShapeTarget { api: .. })`, which sees the rules of the moment |
| `idealShapeVariant` gives a name and an edge | `ideal_shape` gives the shape |
| `isShape` | `Shape.read`, which also makes the shape |
| `frameBillingKey` | `FrameBilling` can be compared |
| `setFallbackProviderImageBudget` | a parameter, `FallbackImageBudget` |
| the provider's hooks are looked up | a parameter, `has_custom_stream` |
| `convertToLlm`, and two lists of messages | the caller converts and joins |
| `resolveFrameData` | the trait `FrameStore` |
| `render` and `frames` | `render_frame` and `count_frames` |

## Differences

- Results find their calls in the order of the conversation, not by the id alone. This is a deliberate pick from omp 19.9.x (`fc0296d02`, #23520), because saved Ollama sessions repeat their ids. A result that comes after a later reply still goes under its call when no later reply has an open call of that id; omp prints it alone.
- Half a character: where omp cuts between the two units of one character, it keeps the half. Text in Blood has none, so the character goes. The number in the note is the same.
- Frames are drawn one after another. omp draws them side by side, but takes three times as long for each.
- `Shape.read` takes whole numbers up to 65536 only. omp takes any number above 0.
- Members of a stored frame or archive that omp does not know are dropped when it is stored again.
- A word longer than a line is wrapped in one pass; omp counts the rest of it for each line. Data URLs are found by hand-written code, without a pattern that can go back. The answers are the same.
- An archive whose text is all reasoning: for a reader that must not see it, omp keeps an empty `text` and `textHead`, and here both are missing. No reader tells the two apart.
- omp tells its loop monitor what it does. There is none here.
- The branch of `planArchive` for less than one frame is left out: `compact` never asks for less.

## Tests

All 82 tests of `test/snapcompact.test.ts` are ported, none is dropped. Several of upstream's are one here. Three are different:

- "counts wide CJK as two cells" is skipped upstream on a machine without a CJK font. Here made-up faces stand in, so it always runs.
- "draws Gemini 4 …" also asks for `~google/gemini-hydrogen-latest`, which upstream's catalogue does not have. Its test passes there because a missing model gets the same shape. That row is left out.
- "packs antialiased black ink at two bits" is about the renderer, and `omb_natives_media` compares the depth of each of its 440 frames.

`oracle/record.ts` records upstream's answers, with a renderer that hashes what it is asked to draw. `fixtures/recorded.jsonl.gz` (seed 7, 8 rounds, with the change of `fc0296d02` in upstream's `snapcompact.ts`) has 491 lines, those of the models from 19.9.1, among them shapes, prices and budgets of every bundled model, and chains of three compactions with every view of the result. `oracle_tests.blood` compares each byte. Of the models it takes every 16th, because all of them take more than a minute; one run with all of them had no difference.

A larger recording of 1580 lines (seed 1, 60 rounds) is not kept. Two of its lines differed, both by the empty texts described above.

## Not proven

- How well a model reads the frames. The shapes are upstream's; the faces and the pixels are compared in `omb_natives_media`.
- What a real model reads from an archive that omb has drawn in a session. That sessions make them, and that the next request has the pictures, is tested in `omb_ca_session` with a model of the test.
