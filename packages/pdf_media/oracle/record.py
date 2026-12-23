"""Copy PDFs into the fixtures and record what upstream makes of them.

    python record.py ORACLE_PROGRAM FIXTURES FILE..
"""
import json, os, shutil, subprocess, sys

program, out, files = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(out, exist_ok=True)
rows = []
for f in files:
    shutil.copyfile(f, os.path.join(out, os.path.basename(f)))
    d = json.loads(subprocess.run([program, "convert", f], capture_output=True, text=True, check=True).stdout)
    if d.get("error"):
        facts, text = d["error"] + "||0||false", ""
    else:
        ocr = "".join("%d," % p for p in d["pages_needing_ocr"])
        facts, text = f"ok|{d['title'] or ''}|{d['page_count']}|{ocr}|{str(d['has_encoding_issues']).lower()}", d["markdown"] or ""
    rows.append({"file": os.path.basename(f), "facts": facts, "markdown": text})
with open(os.path.join(out, "upstream.jsonl"), "w") as o:
    for r in sorted(rows, key=lambda r: r["file"]):
        o.write(json.dumps(r, ensure_ascii=False) + "\n")
