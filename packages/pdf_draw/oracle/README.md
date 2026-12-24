# Oracle of omb_pdf_draw

`src/main.rs` draws PDFs with hayro 0.10 the way upstream's `crates/natives/src/pdf/render.rs` does. `OUT` is a scratch directory.

```sh
CARGO_TARGET_DIR=OUT/target cargo build --release --offline
python3 cases.py OUT ../../fonts/fixtures/faces/DejaVuSans.ttf BLOOD/pkg/image/fixtures/jpeg   # nine files
python3 jbig2_cases.py OUT/jbig2.pdf
python3 jpx_cases.py OUT/jpx.pdf           # needs OpenJPEG 2.5 as a shared library
PLAIN=1 OUT/target/release/pdf-oracle 400 OUT OUT/paths.pdf ..
python3 pictures.py ../fixtures OUT/paths.1.rgb ..
PLAIN=1 OUT/target/release/pdf-oracle 0 OUT OUT/jbig2.pdf OUT/jpx.pdf
python3 pictures.py --column ../fixtures/jpx.png OUT/jpx.1.rgb OUT/jpx.2.rgb ..
```

`PLAIN=1` leaves hinting out, which is how the fixtures are drawn but for `text.*h.png` and `fonts.1h.png`. 0 is the page's own size.

BLOOD is a checkout of the sources of Blood.

`tables.py`, `autohint_tables.py` and `jbig2_tables.py` write the tables in `page/` from the sources of the crates.
