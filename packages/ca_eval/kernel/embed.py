"""Writes ../sources.blood: `python3 embed.py <upstream>/packages/coding-agent/src/eval/py`."""

import hashlib
import pathlib
import sys

here = pathlib.Path(__file__).parent
upstream = pathlib.Path(sys.argv[1])
ESCAPES = {"\\": "\\\\", '"': '\\"', "$": "$$", "\n": "\\n", "\t": "\\t", "\r": "\\r"}


# Fixes that upstream made after the pinned version: its commit, and each text of the pinned file with what takes its place.
LATER = {
    "COMMIT_PY": ("2db98d39", [
        ("def _make_commit():\n", "def _make_commit():\n    import os\n"),
        (
            '            text, details = await _call("draft", {"agents": agents, "repo": repo})\n',
            "            try:\n"
            "                process_cwd = os.getcwd()\n"
            "            except OSError:\n"
            "                process_cwd = None  # Deleted: no repository there.\n"
            '            text, details = await _call("draft", {"agents": agents, "repo": repo, "processCwd": process_cwd})\n',
        ),
    ]),
    "COMMIT_JS": ("2db98d39", [
        (
            '\t\t\tconst { text, details } = await call("draft", { agents, repo });\n',
            "\t\t\tconst processCwd = globalThis.__omp_process_cwd__?.();\n"
            '\t\t\tconst { text, details } = await call("draft", { agents, repo, processCwd });\n',
        ),
    ]),
}


def literal(text):
    return '"' + "".join(ESCAPES.get(c, c if c.isprintable() else "\\u{%x}" % ord(c)) for c in text) + '"'


out = [
    "/// The Python code of the kernel, written by `kernel/embed.py`. `RUNNER_PY` and `PRELUDE_PY` are upstream's `runner.py` and",
    "/// `prelude.py`, unchanged. `COMMIT_PY` and `COMMIT_JS`, the preludes of the namespace `commit`, have later fixes of upstream.",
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
    if name in LATER:
        fix, changes = LATER[name]
        for old, new in changes:
            assert text.count(old) == 1, f"{file} has changed: is {fix} in it?"
            text = text.replace(old, new)
        about += f", with upstream's {fix}"
    out += ["", f"/// {about}.", f"const {name}: str = {literal(text)}"]
(here.parent / "sources.blood").write_text("\n".join(out) + "\n", encoding="utf-8")
