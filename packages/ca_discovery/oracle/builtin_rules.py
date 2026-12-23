"""Copies upstream's built-in rules to builtin-rules/ and writes builtin_rules.blood.

python3 builtin_rules.py <upstream>/packages/coding-agent/src/discovery/builtin-rules
"""
import pathlib
import re
import sys

source = pathlib.Path(sys.argv[1])
package = pathlib.Path(__file__).resolve().parent.parent
names = re.findall(r'\{ name: "([a-z0-9-]+)", content', (source / "index.ts").read_text())
lines = [
    "/// The rules that come with omp, `builtin-rules/*.md` byte for byte. Written by `oracle/builtin_rules.py`.",
    "namespace omb_ca_discovery",
    "",
    f"priv const BUILTIN_RULE_NAMES: [str; {len(names)}] = [",
    *[f'    "{name}",' for name in names],
    "]",
    "",
    f"priv const BUILTIN_RULE_TEXTS: [str; {len(names)}] = [",
]
for name in names:
    text = (source / f"{name}.md").read_text()
    assert '"##' not in text and "\r" not in text
    (package / "builtin-rules" / f"{name}.md").write_text(text)
    lines.append(f'    r##"{text}"##,')
(package / "builtin_rules.blood").write_text("\n".join([*lines, "]"]) + "\n")
