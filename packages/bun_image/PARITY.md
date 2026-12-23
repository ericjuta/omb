# omb_bun_image parity

Follows `Bun.Image` of Bun 1.5.0, as far as omp 19.8.11 calls it. Not a port of Bun's source: decoding, scaling, PNG and JPEG are Blood's `image`, lossy WebP is libwebp.

## Left out, because omp does not use it

`rotate`, `flip`, `flop`, `modulate`, `placeholder`, `write`, the clipboard, lossless WebP, indexed PNG, progressive JPEG, `compressionLevel`, and all filters but `lanczos3` and `nearest`.

HEIC, AVIF and TIFF are refused, as Bun refuses them on Linux.

## Differences

- A picture may have 67,108,864 pixels, which is the most Blood's `image` holds. Bun allows 268 million. The limit is checked before anything is allocated.
- Encoded bytes differ. On the four test pictures JPEG and WebP files are within 2% of Bun's size and PNG files at most 30% larger, and the same format comes out smallest.
- JPEG pixels differ from Bun's by up to 4 of 255, those of other formats not at all.
- Scaling rounds once at the end. Bun rounds between its passes too, so at hard edges a byte can differ by up to 24; the mean difference is below 0.75, and below 0.3 for all but a 12-pixel GIF. Bun also scales a JPEG while decoding it, by any number of eighths. Blood has 1, 2, 4 and 8, so scaled JPEGs differ more: the mean is below 2.5. With `nearest`, which omp uses only in tests, a scaled JPEG takes other pixels.
- BMP files that Bun refuses, with palettes or run lengths, decode.
- A PNG with a wrong checksum is refused.
- What follows the end of a PNG is not looked at, as in Bun.

## Checks

`oracle/pictures.ts` records what Bun makes of 27 pictures: all formats, the 8 orientations of a camera, profiles, damaged files. `picture_tests` compares sizes, errors and pixels, and file sizes for four drawn pictures.

```sh
bun packages/bun_image/oracle/pictures.ts packages/bun_image/fixtures/pictures.jsonl
```

## Vendored

`libwebp-1.6.0` holds the files of libwebp's release 1.6.0 that `WebPEncodeRGBA` needs, unchanged, under its BSD licence (`COPYING`) and patent grant (`PATENTS`).
