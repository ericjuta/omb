#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM OUT`.

UPSTREAM is the oh-my-pi checkout, OUT a new scratch directory outside the repository. Upstream's
crate is built as it is, with the utilities of this package, `ls`, `sort` and `date` only. Then, in OUT/omp:

    cargo build -j2 -p small-oracle

`main.rs` says how to start the program, and `cases.py` writes and records the cases.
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
tools = """basename cat combine dirname errno hostname ifne isutf8 nproc printenv sleep sponge tee ts uname which
whoami yes date ls sort""".split()
features = ", ".join(f'"util.{t}"' for t in tools)
(crate / "Cargo.toml").write_text(f"""[package]
name = "small-oracle"
version = "0.0.0"
edition = "2024"
[dependencies]
jiff = "0.2"
omp-builtins = {{ path = "../builtins", default-features = false, features = [{features}] }}
omp-vfs = {{ path = "../vfs" }}
parse_datetime = "0.17"
serde_json = "1"
tempfile = "3"
tokio = {{ version = "1", features = ["rt-multi-thread"] }}
""")
root = omp / "Cargo.toml"
text = root.read_text()
if "members = [" not in text:
    sys.exit("Cargo.toml has no member list")
root.write_text(text.replace("members = [", 'members = [\n   "crates/oracle",', 1))
