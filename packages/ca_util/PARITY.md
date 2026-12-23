# omb_ca_util parity

Slice A3 of upstream `packages/coding-agent` at 19.8.11: helpers that many of its parts use.

## What is here

| Upstream | Here |
|---|---|
| `utils/edit-mode.ts`, `utils/file-display-mode.ts` | `edit_mode` |
| `utils/tool-wire-name.ts` | `tool_wire_name`; it takes the names of the tools and answers with an index |
| `utils/image-format.ts` | `image_format` |
| `utils/image-input.ts` | `image_input`: the limits, the errors, WebP support, the end of a JPEG, the reason why a decode failed |
| `utils/image-resize.ts` | `image_resize` |
| `utils/image-loading.ts` | `image_loading`, `ico`, `image_source` |
| `utils/video.ts`, `utils/video-read.ts`, `utils/audio.ts`, `utils/media-file.ts` | `video`, `video_read`, `audio`, `media_file` |
| `utils/png-encode.ts` | `omb_bun_image` |
| `utils/command-args.ts` | `omb_ca_settings.parse_command_args`, `substitute_args` |

## Differences

- There is no SVG renderer: `load_svg_image_input` refuses, and an SVG gets no contact sheet of its changed frames.
- Images saved to temporary files have other names: a hash of the base64 text.
- `LoadedImageInput.is_unchanged_file` takes the place of `noteBlobSourceFile`. Callers pass absolute paths.
- The thumbnails of a video are made one after another. The version of ffmpeg is asked each time.
- `media_file` gets a closure that finds a file for a URL, not the router of internal URLs.
- `BoxEdges` is defined here; upstream has it in `ai/judgment`.
- Shrinking a picture to fit its byte limit does not try the full size a second time.

## Missing

- `tool-schema.ts` waits for the schema validator of `omb_ai`.
- All other files of the slice.

## Upstream's tests

| File | Tests | Ported | Left out |
|---|---|---|---|
| `edit-mode` | 5 | 5 | |
| `image-webp-exclusion` | 11 | 2 | the others go through the tools and the session |
