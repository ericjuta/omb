"""Writes ../sources.blood: `python3 embed.py <omp 19.9.1>/packages/coding-agent/src/eval/py`, ahead of the pin."""

import hashlib
import pathlib
import sys

here = pathlib.Path(__file__).parent
upstream = pathlib.Path(sys.argv[1])
ESCAPES = {"\\": "\\\\", '"': '\\"', "$": "$$", "\n": "\\n", "\t": "\\t", "\r": "\\r"}


def literal(text):
    return '"' + "".join(ESCAPES.get(c, c if c.isprintable() else "\\u{%x}" % ord(c)) for c in text) + '"'


out = [
    "/// The Python code of the kernel, written by `kernel/embed.py`. `RUNNER_PY` and `PRELUDE_PY` are upstream's `runner.py` and",
    "/// `prelude.py`, `COMMIT_PY` and `COMMIT_JS` the preludes of the namespace `commit`, all of them unchanged from omp 19.9.1.",
    "namespace omb_ca_eval",
]
for name, file, about in [
    ("BOOT_PY", here / "boot.py", "`kernel/boot.py`"),
    ("BRIDGE_PY", here / "bridge.py", "`kernel/bridge.py`"),
    ("CHANGES_PY", here / "changes.py", "`kernel/changes.py`"),
    ("RUNNER_PY", upstream / "runner.py", "`src/eval/py/runner.py`"),
    ("PRELUDE_PY", upstream / "prelude.py", "`src/eval/py/prelude.py`"),
    ("COMMIT_PY", upstream / "../../commit/selective/prelude.py", "`src/commit/selective/prelude.py`"),
    ("COMMIT_JS", upstream / "../../commit/selective/prelude.js", "`src/commit/selective/prelude.js`"),
]:
    text = file.read_text(encoding="utf-8")
    about += f", SHA-256 {hashlib.sha256(text.encode()).hexdigest()}"
    out += ["", f"/// {about}.", f"const {name}: str = {literal(text)}"]
(here.parent / "sources.blood").write_text("\n".join(out) + "\n", encoding="utf-8")
