#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM OUT`.

UPSTREAM is the oh-my-pi checkout, OUT a new scratch directory outside the repository. Then, in
OUT/omp:

    cargo build -j2 -p search-oracle

`main.rs` says what the program reads. Start it with an empty environment, `ORACLE_SCRATCH` a scratch
directory and `HOME` inside that.
"""

import pathlib
import shutil
import sys

here = pathlib.Path(__file__).parent
upstream, out = map(pathlib.Path, sys.argv[1:3])
omp = out / "omp"
omp.mkdir(parents=True)
shutil.copytree(upstream / "crates", omp / "crates", ignore=shutil.ignore_patterns("target", "node_modules"))
shutil.copytree(upstream / ".cargo", omp / ".cargo")
for name in ("Cargo.toml", "Cargo.lock", "rust-toolchain.toml"):
    shutil.copy(upstream / name, omp / name)

crate = omp / "crates/oracle"
(crate / "src").mkdir(parents=True)
shutil.copy(here / "main.rs", crate / "src/main.rs")
tools = ["env", "fd", "find", "flock", "grep", "rg", "xargs"]
# `find` needs a module that only features like this one switch on.
tools.append("uptime")
features = ", ".join(f'"util.{t}"' for t in tools)
(crate / "Cargo.toml").write_text(f"""[package]
name = "search-oracle"
version = "0.0.0"
edition = "2024"
[dependencies]
futures = "0.3"
omp-builtins = {{ path = "../builtins", default-features = false, features = [{features}] }}
omp-vfs = {{ path = "../vfs" }}
serde_json = {{ version = "1", features = ["preserve_order"] }}
tempfile = "3"
tokio = {{ version = "1", features = ["rt-multi-thread", "process"] }}
""")
root = omp / "Cargo.toml"
text = root.read_text()
if "members = [" not in text:
    sys.exit("Cargo.toml has no member list")
root.write_text(text.replace("members = [", 'members = [\n   "crates/oracle",', 1))
