# Oracle

`cases.py` writes `../fixtures/cases.txt`; `src/main.rs` draws those cases with resvg 0.50 itself and records the pixels.
Build in a scratch directory with the crates that upstream's `Cargo.lock` names:

```sh
cp -r Cargo.toml src "$SCRATCH"; cp <oh-my-pi>/Cargo.lock "$SCRATCH"; cd "$SCRATCH"; cargo build --release --offline
python3 cases.py charts/*.svg > ../fixtures/cases.txt
media-oracle draw ../fixtures/cases.txt ../../fonts/fixtures/faces ../fixtures/expected.bin.gz
media-oracle shape ../../fonts/fixtures/faces/DejaVuSans.ttf texts.txt > ../../fonts/fixtures/faces/shapes.txt
```

`charts/*.svg` are one chart of each kind that upstream's `auto-graph` draws: `packages/ca_charts/fixtures/record.ts` with
its second argument writes them all (`*.forced`), and `prepareSvg`'s colours take the place of the `var(--name)` tokens.
The last block of `cases.txt` for each kind is that file, so the charts need no new run.
