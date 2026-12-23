# omb_bun_image

What omp does with `Bun.Image`: read a picture's size, decode it, turn it upright, scale it, write it as PNG, JPEG or lossy WebP.

```blood
fn thumbnail(bytes: [u8]) -> Vec<u8> needs { omb_bun_image.Libwebp } fails { omb_bun_image.Error } {
    let small = omb_bun_image.Picture.open(bytes, .Some(omb_bun_image.Resize { width: 320, height: 320, inside: true }))?
    small.webp(80)?
}
```

- `metadata(bytes)` reads the header alone. Its size is that of the upright picture.
- `Picture.open(bytes, resize)` decodes JPEG, PNG, WebP, GIF and BMP. Of an animation it takes the first picture.
- `picture.rgba` is 8-bit RGBA with straight alpha. `Picture.new` makes a picture from such pixels.
- `scaled`, `png`, `jpeg` and `webp` leave the picture as it is, so one decoded picture serves several attempts to get below a size.
- Only `webp` needs the service `Libwebp`. A program lists it in its `provide`. The dependency needs `allow_ffi: true`.
- A color profile goes along into every format.
- `Error.message()` is Bun's text.
