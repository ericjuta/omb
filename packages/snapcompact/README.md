# omb_snapcompact

Old history as pictures of dense text, for models that read images. A port of omp's `packages/snapcompact`. No model is asked: the history is written as text, one frame's worth stays as text at each end, and the rest is drawn.

## Compacting

```blood
let r = omb_snapcompact.compact(
    omb_snapcompact.CompactionPreparation { first_kept_entry_id: id, messages, tokens_before, previous_preserve_data: before },
    omb_snapcompact.CompactOptions {
        model: omb_snapcompact.ShapeTarget.of(model),
        max_frames: omb_snapcompact.provider_frame_budget(.Some(model.clone()))?,
        serialize: omb_snapcompact.SerializeOptions { include_thinking: omb_snapcompact.reader_includes_thinking(model)? },
    },
)?
```

`r.preserve_data` goes into the session entry and into the next compaction, which draws all frames anew from the text in it. On each request `get_preserved_archive` and `history_blocks` give the blocks for the model.

The messages are those a model gets: convert the agent's own messages first, and put those of a turn that is cut after those of whole turns.

## Services

- `omb_natives_media.SnapcompactPainter` draws. `SnapcompactPainter.Live()` needs `omb_fonts.SystemFonts`; provide it once for the program, because the first look for a face reads many files.
- `omb_catalog.RuntimeRules`: the rules that name each model's shape, price and limits.
- `omb_utils.Env` for the budgets, since a variable can send requests to another host.

A frame takes 30 to 150 ms, and an archive has up to 80. Run `compact` and `render_many` off the main loop.

## Parts

| File | What |
| --- | --- |
| `shapes.blood` | grids, prices, and which model gets which |
| `chars.blood`, `data_urls.blood` | what becomes of each character, and of inline images |
| `layout.blood` | pages, lines, gray stopwords |
| `serialize.blood`, `files.blood` | messages and file lists as text |
| `fit.blood`, `render.blood` | one face for a text; text as pictures |
| `archive.blood`, `views.blood` | what is stored, and what a reader gets of it |
| `budgets.blood` | how much a request may carry |
| `compact.blood` | all of it together |

## To know

- A frame may name a picture that is stored elsewhere. Give `history_blocks` a `FrameStore` that finds it. `InlineFrames` counts such a frame as lost and leaves a note.
- For a model that refuses quoted reasoning use `view_without_thinking`; for one without images `view_without_frames`.
- Lengths are in UTF-16 units, as in omp, because they are stored and shown.
