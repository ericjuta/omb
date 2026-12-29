#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM OUT`.

UPSTREAM is the oh-my-pi checkout, OUT a scratch directory outside the repository. Upstream's crate
is built as it is, with the utilities of this package only. Then, in OUT/omp:

    CARGO_PROFILE_DEV_DEBUG=0 cargo build -j2 -p text-oracle
    scripts/offline HOME=OUT/home OUT/omp/target/debug/text-oracle OUT/work < in.jsonl > out.jsonl

`cases.py` writes in.jsonl, and `record.py in.jsonl out.jsonl OUT/work FIXTURES` the fixtures.
Run the oracle on Linux, where scripts/offline provides its isolation.
"""

import pathlib
import shutil
import sys

UTILITIES = (
    "b2sum base32 base64 cksum cmp comm cut diff fold head md5 md5sum nl od paste seq sha1sum sha224sum sha256sum "
    "sha384sum sha512sum shasum tac tail tr uniq wc"
).split()

here = pathlib.Path(__file__).parent
upstream, out = map(pathlib.Path, sys.argv[1:3])
omp = out / "omp"
omp.mkdir(parents=True)
shutil.copytree(upstream / "crates", omp / "crates", ignore=shutil.ignore_patterns("target", "node_modules"))
shutil.copytree(upstream / ".cargo", omp / ".cargo")
for name in ("Cargo.toml", "Cargo.lock", "rust-toolchain.toml"):
    shutil.copy(upstream / name, omp / name)
crate = omp / "crates/text-oracle"
(crate / "src").mkdir(parents=True)
shutil.copy(here / "main.rs", crate / "src/main.rs")
# `diff` does not build without one of the utilities that show dates.
features = ", ".join(f'"util.{u}"' for u in [*UTILITIES, "date"])
(crate / "Cargo.toml").write_text(f"""[package]
name = "text-oracle"
version = "0.0.0"
edition = "2024"
[dependencies]
serde_json = "1"
tokio = {{ version = "1", features = ["rt-multi-thread"] }}
tokio-util = "0.7"
omp-vfs = {{ path = "../vfs" }}
omp-builtins = {{ path = "../builtins", default-features = false, features = [{features}] }}
""")
manifest = omp / "Cargo.toml"
manifest.write_text(manifest.read_text().replace("members = [", 'members = [\n   "crates/text-oracle",', 1))
