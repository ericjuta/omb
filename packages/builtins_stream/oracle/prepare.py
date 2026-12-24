#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM OUT`.

UPSTREAM is the oh-my-pi checkout, OUT a scratch directory outside the repository. Upstream's crate
is built as it is, with the utilities of this package only, and `main.rs` of `builtins_text`. Then:

    cd OUT/omp && CARGO_PROFILE_DEV_DEBUG=0 cargo build -j2 -p stream-oracle
    python3 cases.py COUNT [SEED] > in.jsonl
    scripts/offline PATH=/usr/bin:/bin HOME=OUT/home OUT/omp/target/debug/stream-oracle OUT/work < in.jsonl > out.jsonl
    python3 ../../builtins_text/oracle/record.py in.jsonl out.jsonl OUT/work ../fixtures
"""

import pathlib
import shutil
import sys

here = pathlib.Path(__file__).parent
upstream, out = map(pathlib.Path, sys.argv[1:3])
omp = out / "omp"
omp.mkdir(parents=True)
(out / "home").mkdir()
shutil.copytree(upstream / "crates", omp / "crates", ignore=shutil.ignore_patterns("target", "node_modules"))
shutil.copytree(upstream / ".cargo", omp / ".cargo")
for name in ("Cargo.toml", "Cargo.lock", "rust-toolchain.toml"):
    shutil.copy(upstream / name, omp / name)
crate = omp / "crates/stream-oracle"
(crate / "src").mkdir(parents=True)
shutil.copy(here / "../../builtins_text/oracle/main.rs", crate / "src/main.rs")
features = ", ".join(f'"util.{u}"' for u in ("sed", "sd", "awk"))
(crate / "Cargo.toml").write_text(f"""[package]
name = "stream-oracle"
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
manifest.write_text(manifest.read_text().replace("members = [", 'members = [\n   "crates/stream-oracle",', 1))
