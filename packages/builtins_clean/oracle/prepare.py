#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM OUT [MORE UTILITIES]`.

UPSTREAM is the oh-my-pi checkout, OUT a scratch directory outside the repository. Upstream's crate
is built as it is, with the utilities of this package and those named. Then, in OUT/omp:

    CARGO_PROFILE_DEV_DEBUG=0 cargo build -j2 -p clean-oracle
    scripts/offline HOME=OUT/home OUT/omp/target/debug/clean-oracle OUT/work < in.jsonl > out.jsonl

`cases.py` writes in.jsonl, and `record.py in.jsonl out.jsonl FIXTURES` the fixtures.
"""

import pathlib
import shutil
import sys

UTILITIES = ["strings", "column", "env"] + sys.argv[3:]

here = pathlib.Path(__file__).resolve().parent
upstream, out = map(pathlib.Path, sys.argv[1:3])
omp = out / "omp"
omp.mkdir(parents=True)
shutil.copytree(upstream / "crates", omp / "crates", ignore=shutil.ignore_patterns("target", "node_modules"))
shutil.copytree(upstream / ".cargo", omp / ".cargo")
for name in ("Cargo.toml", "Cargo.lock", "rust-toolchain.toml"):
    shutil.copy(upstream / name, omp / name)
crate = omp / "crates/clean-oracle"
(crate / "src").mkdir(parents=True)
shutil.copy(here / "main.rs", crate / "src/main.rs")
features = ", ".join(f'"util.{u}"' for u in UTILITIES)
(crate / "Cargo.toml").write_text(f"""[package]
name = "clean-oracle"
version = "0.0.0"
edition = "2024"
[dependencies]
libc = "0.2"
serde_json = "1"
tokio = {{ version = "1", features = ["rt-multi-thread"] }}
omp-vfs = {{ path = "../vfs" }}
omp-builtins = {{ path = "../builtins", default-features = false, features = [{features}] }}
""")
manifest = omp / "Cargo.toml"
manifest.write_text(manifest.read_text().replace("members = [", 'members = [\n   "crates/clean-oracle",', 1))
