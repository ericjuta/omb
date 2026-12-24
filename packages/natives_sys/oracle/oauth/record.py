"""Records what upstream leaves on a desktop: scripts/offline python3 record.py ORACLE SCRATCH FIXTURES. SCRATCH must not exist yet."""
import gzip, json, os, pathlib, subprocess, sys

subprocess.run([os.environ.get("OMB_OFFLINE", "scripts/offline"), "--check"], check=True)
oracle, scratch, fixtures = sys.argv[1], pathlib.Path(sys.argv[2]).resolve(), pathlib.Path(sys.argv[3])
run = pathlib.Path(__file__).with_name("run.sh")
before = "[Default Applications]\ntext/html=browser.desktop;\n\n[Added Associations]\nimage/png=viewer.desktop;\n"


def call(*arguments):
    return subprocess.run([run, oracle, scratch, *arguments], check=True, capture_output=True, text=True).stdout


scratch.mkdir(parents=True)
(scratch / "c").mkdir()
listed = scratch / "c/kde-mimeapps.list"
listed.write_text(before)
assert call("leave", "omp-test") == "Ok(true)\n"
root = scratch / ".omp/oauth/native/linux/omp-test"
journal = (root / "registration.json").read_text()
id = json.loads(journal)["id"]
entry = scratch / f"d/applications/dev.omp.oauth-callback.{id}.desktop"
left = {
    "id": id,
    "journal": journal,
    "entry": entry.read_text(),
    "before": before,
    "active": listed.read_text(),
    "files": sorted(str(path.relative_to(root)) for path in root.rglob("*")),
}
assert call("recover", "omp-test") == "Ok(true)\nOk(())\n"
left["after"] = listed.read_text()
assert not entry.exists()
text = json.dumps(left, ensure_ascii=False, indent=1).replace(str(scratch), "@")
(fixtures / "oauth_left.json").write_text(text + "\n")
edits = call("edits", "5", "3000").encode()
(fixtures / "mimeapps.jsonl.gz").write_bytes(gzip.compress(edits, 9, mtime=0))
