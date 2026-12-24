"""Writes page/autohint_tables.blood from the scripts of skrifa's auto-hinter.

usage: python3 autohint_tables.py SKRIFA_DIR PACKAGE_DIR
"""
import re
import sys

SKRIFA, PACKAGE = sys.argv[1:3]
text = open(f"{SKRIFA}/generated/generated_autohint_styles.rs").read()
ZONES = {"NONE": 0, "TOP": 2, "SUB_TOP": 4, "NEUTRAL": 8, "ADJUSTMENT": 16, "X_HEIGHT": 32, "LONG": 64, "HORIZONTAL": 4, "RIGHT": 2}
GROUPS = {"Default": "Default", "Cjk": "Cjk", "Indic": "Other"}

scripts = []
classes = text[text.index("SCRIPT_CLASSES"):text.index("impl ScriptClass") if "impl ScriptClass" in text else text.index("STYLE_CLASSES")]
for body in re.split(r"\n    ScriptClass \{", classes)[1:]:
    name = re.search(r'name: "(.*?)"', body)[1]
    group = re.search(r"ScriptGroup::(\w+)", body)[1]
    down = re.search(r"hint_top_to_bottom: (\w+)", body)[1]
    chars = re.search(r'std_chars: "(.*?)"', body)[1]
    blues = []
    for s, z in re.findall(r'\("(.*?)", (BlueZones::.*?)\),?\n', body):
        bits = 0
        for n in re.findall(r"BlueZones::([A-Z_]+)", z):
            bits |= ZONES[n]
        blues.append((bits, s))
    scripts.append((name, group, down, chars, blues))
styles = [int(m) for m in re.findall(r"StyleClass \{ name: .*?script: &SCRIPT_CLASSES\[(\d+)\]", text)]
ranges = [(int(a), int(b), int(c) + (256 if k == "non_base" else 0)) for k, a, b, c in re.findall(r"\n    (base|non_base)_range\((\d+), (\d+), (\d+)\)", text)]
names = {n: int(v) for n, v in re.findall(r"pub const (\w+): usize = (\d+);", text[text.index("impl StyleClass"):])}

out = ["/// The scripts of the auto-hinter, their sample characters and their ranges, by `oracle/autohint_tables.py` from skrifa 0.50.0.",
       "/// Copyright 2023 Google LLC, MIT or Apache-2.0; see `LICENSE-skrifa`.", "namespace omb_pdf_draw", "",
       "/// The style of a glyph that no character leads to.", f"const HANI_STYLE: u64 = {names['HANI']}", "",
       "/// For each style its script.", f"const STYLE_SCRIPTS: [u8; {len(styles)}] = ["]
for i in range(0, len(styles), 30):
    out.append("    " + ", ".join(map(str, styles[i:i + 30])) + ",")
out += ["]", "", "/// First and last character and the style, with 256 for marks that no blue zone holds.", f"const STYLE_RANGES: [u32; {3 * len(ranges)}] = ["]
flat = [str(v) for r in ranges for v in r]
for i in range(0, len(flat), 18):
    out.append("    " + ", ".join(flat[i:i + 18]) + ",")
out += ["]", "", "/// A row for each script: its group with `-` when stems are placed from the top, its sample characters, then its zones: flags and",
        "/// characters. Tabs part them.", f"const SCRIPT_ROWS: [str; {len(scripts)}] = ["]
for name, group, down, chars, blues in scripts:
    row = [GROUPS[group] + ("-" if down == "true" else ""), chars] + [f"{b}\\t{s}" for b, s in blues]
    out.append(f'    "' + "\\t".join(row) + f'", // {name}')
out += ["]", ""]
open(f"{PACKAGE}/page/autohint_tables.blood", "w").write("\n".join(out))
print(len(scripts), len(styles), len(ranges), names)
