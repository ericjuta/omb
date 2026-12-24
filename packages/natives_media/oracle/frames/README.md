# Oracle for the frames

`src/driver.rs` is a command line for upstream's own `crates/natives/src/snapcompact.rs`; the build puts it behind a copy
of that file, whose private items it needs. `napi/` and `napi-derive/` stand in for Node. Build in a scratch directory:

```sh
cp -r . "$SCRATCH"; cd "$SCRATCH"; mkdir data
cp <oh-my-pi>/Cargo.lock .; cp <oh-my-pi>/crates/natives/data/dejavu-sans-mono.ttf.zst data/
cat <oh-my-pi>/crates/natives/src/snapcompact.rs src/driver.rs > src/snapcompact.rs
RUSTFLAGS="-C target-cpu=x86-64-v2" cargo build --release --offline
```

Then, with `faces` for `packages/fonts/fixtures/faces` and `out` for `packages/natives_media/fixtures`, and an empty environment (`env -i PATH="$PATH" HOME="$SCRATCH"`):

```sh
python3 make_faces.py > out/frames_faces.ttc
frames-oracle cases faces out/frames_faces.ttc > out/frames_cases.txt
frames-oracle draw out/frames_cases.txt faces out/frames_faces.ttc | gzip -9n > out/frames_expected.bin.gz
python3 sets.py frames-oracle out/frames_faces.ttc > out/frames_sets.txt
```

- `frames_cases.txt`: face, size, cell width and height, wide cells, ink, copies of a line, columns, and the text as JSON.
- `frames_expected.bin.gz`: for each case a byte (0 for a PNG, 1 for an error), a length and the PNG or the text of the error.
- `frames_sets.txt`: the faces of a set, texts, and the face that upstream chooses for each.

`frames-oracle bench` measures the cases of a file. `frames-oracle host TEXT..` asks the fonts of the machine.

`frames_data.blood` holds `dejavu-sans-mono.ttf.zst` in Base64 (`base64 -w0`).
