"""Writes ../sources.blood: `python3 embed.py <omp 19.9.1>/packages/coding-agent/src/eval/py`, ahead of the pin."""

import hashlib
import pathlib
import re
import sys

here = pathlib.Path(__file__).parent
upstream = pathlib.Path(sys.argv[1])
ESCAPES = {"\\": "\\\\", '"': '\\"', "$": "$$", "\n": "\\n", "\t": "\\t", "\r": "\\r"}


def literal(text):
    return '"' + "".join(ESCAPES.get(c, c if c.isprintable() else "\\u{%x}" % ord(c)) for c in text) + '"'




def arguments():
    """`withPreludeArguments` of `src/tools/prelude-arguments.ts`: its two functions, without their types."""
    text = (upstream / "../../tools/prelude-arguments.ts").read_text(encoding="utf-8")
    out = []
    for name in ("validateOptions", "serializeFunction"):
        body = text[text.index("function " + name) :]
        body = body[: body.index("\n}\n") + 2]
        head, rest = body.split("\n", 1)
        out.append("const %s = %s\n%s;" % (name, re.sub(r": (?:string|unknown|object)\b", "", head), rest))
    return "\n\t".join(out)


out = [
    "/// The Python code of the kernel, written by `kernel/embed.py`. `RUNNER_PY` and `PRELUDE_PY` are upstream's `runner.py` and",
    "/// `prelude.py`, `COMMIT_PY`, `COMMIT_JS`, `BROWSER_PY` and `BROWSER_JS` the preludes of the namespaces `commit` and `browser`, `SERVER_PY` and",
    "/// `SERVER_JS` the function that makes one for an MCP server, all of them unchanged from omp 19.9.1.",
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
    ("BROWSER_PY", upstream / "../../tools/browser/prelude.py", "`src/tools/browser/prelude.py`"),
    ("BROWSER_JS", upstream / "../../tools/browser/prelude.js", "`src/tools/browser/prelude.js` with `src/tools/prelude-arguments.ts` in it"),
    ("SERVER_PY", upstream / "../../mcp/eval-namespace.py", "`src/mcp/eval-namespace.py`"),
    ("SERVER_JS", upstream / "../../mcp/eval-namespace.js", "`src/mcp/eval-namespace.js`"),
]:
    text = file.read_text(encoding="utf-8").replace("/* PRELUDE_ARGUMENTS */", arguments() if name == "BROWSER_JS" else "")
    about += f", SHA-256 {hashlib.sha256(text.encode()).hexdigest()}"
    out += ["", f"/// {about}.", f"const {name}: str = {literal(text)}"]
(here.parent / "sources.blood").write_text("\n".join(out) + "\n", encoding="utf-8")
