//! Generates random edits, runs them through upstream's `omp-edit` and prints one JSON case per line,
//! for `oracle_tests.blood`. Usage: `edit-oracle <seed> <cases per mode> [mode]`.
//!
//! It needs a crate with path dependencies on `crates/edit` and `crates/ast` of oh-my-pi, `async-trait`,
//! `serde_json` with `float_roundtrip`, and `tokio` with `rt` and `macros`. The crate `stencil-diff` that 19.9.1
//! depends on can be a few lines that give the functions of `crates/diff` of 19.8.11 their new names.
//! Start it with `scripts/offline`, and with HOME and the XDG directories in a scratch directory.
use async_trait::async_trait;
use omp_edit::{ApplyRequest, EditError, EditMode, EditResult, EditStore, EditWriter, FileOp, PathPolicy, Session, WriteRequest, WriteResponse, session::SessionConfig};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

struct Disk;
#[async_trait]
impl EditWriter for Disk {
	async fn write(&self, r: WriteRequest) -> EditResult<WriteResponse> {
		let e = |e: std::io::Error| EditError::Writer(e.to_string());
		let written = match r.op {
			FileOp::Delete => { std::fs::remove_file(&r.absolute).map_err(e)?; String::new() },
			FileOp::Noop => String::new(),
			_ => {
				let text = r.content.clone().unwrap_or_default();
				let target = r.move_to.clone().unwrap_or_else(|| r.absolute.clone());
				if let Some(p) = target.parent() { std::fs::create_dir_all(p).map_err(e)?; }
				std::fs::write(&target, &text).map_err(e)?;
				if r.move_to.is_some() { let _ = std::fs::remove_file(&r.absolute); }
				text
			},
		};
		Ok(WriteResponse { written, diagnostics_json: None })
	}
}

struct Rng(u64);
impl Rng {
	fn next(&mut self) -> u64 { self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15); let mut z = self.0; z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9); z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB); z ^ (z >> 31) }
	fn below(&mut self, n: usize) -> usize { if n == 0 { 0 } else { (self.next() % n as u64) as usize } }
	fn odds(&mut self, one_in: usize) -> bool { self.below(one_in) == 0 }
	fn pick<'a>(&mut self, xs: &[&'a str]) -> &'a str { xs[self.below(xs.len())] }
}

const TS: &str = "import { a } from \"./a\";\n\nexport function first(x: number) {\n\tif (x > 1) {\n\t\treturn a(x);\n\t}\n\n\treturn 0;\n}\n\nclass Box {\n\tvalue = 1;\n\n\tget() {\n\t\treturn this.value;\n\t}\n\n\tset(v: number) {\n\t\tthis.value = v;\n\t}\n}\n\nconst list = [\n\t\"one\",\n\t\"two\",\n\t\"three\",\n];\n";
const RS: &str = "use std::fmt;\n\n/// Docs.\n#[derive(Debug)]\npub struct Point {\n    x: i32,\n    y: i32,\n}\n\nimpl Point {\n    pub fn new(x: i32, y: i32) -> Self {\n        Self { x, y }\n    }\n\n    #[inline]\n    pub fn sum(&self) -> i32 {\n        self.x + self.y\n    }\n}\n\nfn main() {\n    let p = Point::new(1, 2);\n    match p.sum() {\n        3 => println!(\"three\"),\n        _ => {},\n    }\n}\n";
const PY: &str = "import os\n\n\ndef load(path):\n    with open(path) as f:\n        data = f.read()\n    return data\n\n\nclass Job:\n    def __init__(self, name):\n        self.name = name\n\n    @property\n    def title(self):\n        return self.name.title()\n\n\nif __name__ == \"__main__\":\n    print(load(\"x\"))\n";
const JS: &str = "{\n  \"name\": \"demo\",\n  \"list\": [\n    \"a\",\n    \"b\"\n  ],\n  \"nested\": {\n    \"x\": 1,\n    \"y\": 2\n  }\n}\n";
const TXT: &str = "alpha\nbeta\ngamma\n\ndelta\nbeta\ngamma\nepsilon – “quoted”\nzeta\u{a0}eta\n  indented once\n    indented twice\n\ttabbed\nfoo foo foo\nthe last line\n";
const MD: &str = "# Title\n\nSome text here.\n\n- item one\n- item two\n  - nested\n\n```js\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
const GO: &str = "package p\n\nfunc f() error {\n\tif err := step(); err != nil {\n\t\treturn err\n\t}\n\tother()\n\treturn nil\n}\n";

fn lines(t: &str) -> Vec<String> { let mut v: Vec<String> = t.split('\n').map(|l| l.trim_end_matches('\r').to_owned()).collect(); if v.last().is_some_and(String::is_empty) { v.pop(); } v }

fn source(r: &mut Rng) -> (String, String) {
	let (name, base) = [("a.ts", TS), ("b.rs", RS), ("c.py", PY), ("d.json", JS), ("e.txt", TXT), ("f.md", MD), ("g.go", GO), ("src/h.ts", TS), ("e.txt", TXT)][r.below(9)];
	let mut v = lines(base);
	for _ in 0..r.below(4) {
		let i = r.below(v.len());
		match r.below(5) {
			0 => { v.remove(i); if v.is_empty() { v.push("x".into()); } },
			1 => { let l = v[i].clone(); v.insert(r.below(v.len()), l); },
			2 => v.insert(i, String::new()),
			3 => { v[i].push_str(r.pick(&[" ", "  // note", "é", "\t", " 日本"])); },
			_ => { let j = r.below(v.len()); v.swap(i, j); },
		}
	}
	if r.odds(5) { let k = 1 + r.below(v.len()); v.truncate(k); }
	let end = if r.odds(6) { "\r\n" } else { "\n" };
	let mut t = v.join(end);
	if !r.odds(6) { t.push_str(end); }
	if r.odds(25) { t = t.replacen("\r\n", "\n", 1); }
	if r.odds(12) { t.insert(0, '\u{feff}'); }
	if r.odds(60) { t.clear(); }
	(name.to_owned(), t)
}

/// A changed copy of a line.
fn tweak(r: &mut Rng, l: &str) -> String {
	let mut s = l.to_owned();
	match r.below(12) {
		0 => s = s.trim_start().to_owned(),
		1 => s = format!("  {s}"),
		2 => s = format!("\t{s}"),
		3 => s.push(' '),
		4 => s = s.replace('"', "\u{201c}"),
		5 => s = s.replace("  ", " "),
		6 => { let n = s.chars().count(); if n > 0 { let k = r.below(n); s = s.chars().enumerate().filter(|(i, _)| *i != k).map(|(_, c)| c).collect(); } },
		7 => s = s.replace('\t', "    "),
		8 => s = s.replace(" - ", " – "),
		_ => {},
	}
	s
}
fn fresh(r: &mut Rng) -> String { r.pick(&["\tnewLine();", "    new_line();", "new line", "", "}", "{", "  \"z\": 9,", "return 1;", "    }", "\t\tdeep();", "+plus", "-minus", "alpha", "@@x", "*** star", "# %% x", "beta", "]", "const q = 1;"]).to_owned() }

/// New rows for a slice.
fn body(r: &mut Rng, all: &[String], from: usize, to: usize) -> Vec<String> {
	let mut b: Vec<String> = all[from..to].to_vec();
	if r.odds(3) && from > 0 { b.insert(0, all[from - 1].clone()); }
	if r.odds(3) && to < all.len() { b.push(all[to].clone()); }
	for _ in 0..1 + r.below(3) {
		if b.is_empty() || r.odds(2) { let x = fresh(r); let at = r.below(b.len() + 1); b.insert(at, x); }
		else { let i = r.below(b.len()); if r.odds(3) { b.remove(i); } else { b[i] = if r.odds(2) { format!("{} /*e*/", b[i]) } else { tweak(r, &b[i].clone()) }; } }
	}
	b
}
fn slice(r: &mut Rng, n: usize) -> (usize, usize) { if n == 0 { return (0, 0); } let a = r.below(n); (a, (a + 1 + r.below(4)).min(n)) }

fn hashline_ops(r: &mut Rng, all: &[String], other: &str) -> String {
	let n = all.len();
	let mut o = String::new();
	for _ in 0..1 + r.below(3) {
		let (a, b) = slice(r, n); let (l, h) = (a + 1 + if r.odds(20) { 3 } else { 0 }, b.max(a + 1));
		let sep = r.pick(&[".=", ".=", ".=", "-", ".."]);
		let reg = r.pick(&["", "", " @x"]);
		let span = if l == h && r.odds(2) { format!("{l}") } else { format!("{l}{sep}{h}") };
		let rows = body(r, all, a, b.max(a).min(n));
		let pre = if r.odds(12) { "" } else { "+" };
		let text: String = rows.iter().map(|x| format!("{pre}{x}\n")).collect();
		match r.below(14) {
			0..=4 => o.push_str(&format!("PUT {span}:\n{text}")),
			5 => o.push_str(&format!("CUT {span}{reg}\n")),
			6 => o.push_str(&format!("PUT >{l}:\n{text}")),
			7 => o.push_str(&format!("PUT <{l}:\n{text}")),
			8 => o.push_str(&format!("PUT {l}*:\n{text}")),
			9 => o.push_str(&format!("CUT {l}*{reg}\n")),
			10 => o.push_str(&format!("PUT >{l}*:\n{text}")),
			11 => o.push_str(&format!("PUT {}{reg}\n", r.pick(&[">$", "<1", ">2", "<3"]))),
			12 => o.push_str(&format!("PUT {}:\n{text}", r.pick(&[">$", "<1"]))),
			_ => o.push_str(&if r.odds(3) { "REM\n".to_owned() } else if r.odds(2) { format!("MV {other}\n") } else { format!("{l}:{}\n", rows.first().cloned().unwrap_or_default()) }),
		}
	}
	o
}

fn hunk(r: &mut Rng, all: &[String]) -> String {
	let n = all.len(); let (a, b) = slice(r, n);
	let mut o = String::new();
	match r.below(6) { 0 => o.push_str(&format!("@@ -{},{} +{},{} @@\n", a + 1, b - a, a + 1, b - a)), 1 if a > 0 => o.push_str(&format!("@@ {}\n", all[r.below(a)])), 2 => o.push_str(&format!("@@ line {}\n", a + 1)), _ => o.push_str("@@\n") }
	let drift = r.odds(3);
	let mut show = |r: &mut Rng, s: &str| if drift && r.odds(2) { tweak(r, s) } else { s.to_owned() };
	for i in a.saturating_sub(r.below(3))..a { let l = show(r, &all[i]); o.push_str(&format!(" {l}\n")); }
	for i in a..b {
		let l = show(r, &all[i]);
		match r.below(4) { 0 => o.push_str(&format!(" {l}\n")), 1 => o.push_str(&format!("-{l}\n")), _ => { o.push_str(&format!("-{l}\n+{l}X\n")); } }
	}
	if r.odds(2) { let f = fresh(r); o.push_str(&format!("+{f}\n")); }
	for i in b..(b + r.below(3)).min(n) { let l = show(r, &all[i]); o.push_str(&format!(" {l}\n")); }
	if r.odds(12) { o.push_str("*** End of File\n"); }
	o
}

fn sloppy_op(r: &mut Rng, all: &[String]) -> String {
	let n = all.len(); let (a, b) = slice(r, n);
	let mut f: Vec<String> = all[a..b].to_vec();
	if r.odds(3) && !f.is_empty() { let i = r.below(f.len()); f[i] = tweak(r, &f[i].clone()); }
	if r.odds(5) && f.len() > 2 { f[1] = "…".into(); }
	if r.odds(4) && !f.is_empty() { let w: Vec<&str> = f[0].split_whitespace().collect(); if !w.is_empty() { let k = r.below(w.len()); f = vec![w[k].to_owned()]; } }
	let mut rows = body(r, all, a, b); if r.odds(6) { rows.clear(); } if r.odds(6) { rows = vec!["…".into(), "tail".into()]; }
	let act = r.pick(&["rep", "rep", "rep", "repn", "after", "before"]);
	format!("@@:find\n{}\n@@:{act}\n{}", f.join("\n"), rows.iter().map(|x| format!("{x}\n")).collect::<String>())
}

fn damage(r: &mut Rng, s: &str) -> String {
	let mut v: Vec<String> = s.split('\n').map(str::to_owned).collect();
	if v.is_empty() { return s.to_owned(); }
	let i = r.below(v.len());
	match r.below(5) { 0 => { v.remove(i); }, 1 => { let x = v[i].clone(); v.insert(i, x); }, 2 => v[i] = tweak(r, &v[i].clone()), 3 => { let x = fresh(r); v.insert(i, x); }, _ => { let t = v.join("\n"); let mut k = r.below(t.len() + 1); while !t.is_char_boundary(k) { k -= 1; } return t[..k].to_owned(); } }
	v.join("\n")
}

fn generate(r: &mut Rng, mode: &str) -> Value {
	let (name, text) = source(r);
	let mut files = vec![(name.clone(), text.clone())];
	let two = r.odds(4);
	if two { let (n, t) = source(r); if n != name { files.push((n, t)); } }
	let other = r.pick(&["moved.txt", "new/dir/m.ts", "a.ts", "e.txt"]);
	let other = if mode == "hashline" && files.iter().any(|(n, _)| n == other) { "moved.txt" } else { other };
	let mut snaps = Vec::new();
	let (mut raw, mut input) = (true, String::new());
	let mut args = Value::Null;
	match mode {
		"hashline" => {
			for (n, t) in &mut files {
				let plain = t.trim_start_matches('\u{feff}').to_owned();
				let all = lines(&plain);
				let seen: Value = if r.odds(3) { let (a, b) = slice(r, all.len()); json!((a as u32 + 1..=b as u32 + 5).collect::<Vec<_>>()) } else { Value::Null };
				snaps.push(json!({"path": n, "text": plain, "seenLines": seen}));
				if r.odds(4) { let mut v = lines(&plain); for _ in 0..1 + r.below(3) { let i = r.below(v.len() + 1); if r.odds(2) || v.is_empty() { let f = fresh(r); v.insert(i.min(v.len()), f); } else { let i = i.min(v.len() - 1); if r.odds(2) { v.remove(i); } else { v[i].push('!'); } } } *t = v.join("\n") + "\n"; }
				let ops = hashline_ops(r, &all, other);
				let tag = if r.odds(20) { "0000".to_owned() } else if r.odds(25) { "AUTO".to_owned() } else { format!("{{{{tag:{n}}}}}") };
				input.push_str(&format!("[{n}#{tag}]\n{ops}"));
			}
		},
		"sloppy" => for (n, t) in &files { let all = lines(t.trim_start_matches('\u{feff}')); input.push_str(&format!("@@:open {n}\n")); for _ in 0..1 + r.below(3) { input.push_str(&sloppy_op(r, &all)); } if r.odds(15) { input.push_str("*** End Patch\n"); } },
		"apply_patch" => {
			input.push_str("*** Begin Patch\n");
			for (n, t) in &files { let all = lines(t.trim_start_matches('\u{feff}')); match r.below(10) { 0 => input.push_str(&format!("*** Delete File: {n}\n")), 1 => input.push_str(&format!("*** Add File: {other}\n+one\n+two\n")), _ => { input.push_str(&format!("*** Update File: {n}\n")); if r.odds(8) { input.push_str(&format!("*** Move to: {other}\n")); } for _ in 0..1 + r.below(2) { input.push_str(&hunk(r, &all)); } } } }
			input.push_str("*** End Patch\n");
		},
		"patch" => {
			raw = false; let all = lines(text.trim_start_matches('\u{feff}')); let mut edits = Vec::new();
			for _ in 0..1 + usize::from(r.odds(4)) { let mut d = String::new(); for _ in 0..1 + r.below(2) { d.push_str(&hunk(r, &all)); } if r.odds(10) { d = damage(r, &d); }
				edits.push(match r.below(12) { 0 => json!({"op": "delete"}), 1 => json!({"op": "create", "diff": "+one\n+two\n"}), 2 => json!({"op": "update", "rename": other, "diff": d}), 3 => json!({"diff": d}), _ => json!({"op": "update", "diff": d}) }); }
			args = json!({"path": name, "edits": edits});
		},
		_ => {
			raw = false; let t = text.trim_start_matches('\u{feff}').replace("\r\n", "\n"); let all = lines(&t); let (a, b) = slice(r, all.len());
			let mut o: Vec<String> = all[a..b].to_vec(); if r.odds(3) && !o.is_empty() { let i = r.below(o.len()); o[i] = tweak(r, &o[i].clone()); }
			let mut old = o.join("\n"); if r.odds(3) { let c: Vec<char> = old.chars().collect(); if c.len() > 4 { let s = r.below(c.len() - 3); old = c[s..(s + 3 + r.below(12)).min(c.len())].iter().collect(); } } if r.odds(4) { old.push('\n'); }
			let new = body(r, &all, a, b).join("\n");
			args = json!({"path": name, "old_string": old, "new_string": new}); if r.odds(4) { args["replace_all"] = json!(true); }
		},
	}
	if raw && r.odds(8) { input = damage(r, &input); }
	let mut c = json!({"mode": mode, "raw": raw, "files": files.iter().map(|(n, t)| (n.clone(), json!(t))).collect::<serde_json::Map<_, _>>()});
	if raw { c["input"] = json!(input); c["cut"] = json!(r.below(input.chars().count() + 1)); } else { let s = args.to_string(); c["cut"] = json!(r.below(s.chars().count() + 1)); c["input"] = json!(s); }
	if !snaps.is_empty() { c["snapshots"] = json!(snaps); c["guard"] = json!(r.odds(2)); }
	c
}

fn walk(root: &Path, dir: &Path, out: &mut serde_json::Map<String, Value>) { for e in std::fs::read_dir(dir).unwrap() { let p = e.unwrap().path(); if p.is_dir() { walk(root, &p, out); } else { out.insert(p.strip_prefix(root).unwrap().to_string_lossy().into_owned(), json!(String::from_utf8_lossy(&std::fs::read(&p).unwrap()))); } } }

async fn run(case: &mut Value, dir: &PathBuf) {
	let _ = std::fs::remove_dir_all(dir); std::fs::create_dir_all(dir).unwrap();
	for (n, t) in case["files"].as_object().unwrap() { let p = dir.join(n); std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, t.as_str().unwrap()).unwrap(); }
	let store = EditStore::new();
	let mut input = case["input"].as_str().unwrap().to_owned();
	for s in case["snapshots"].as_array().into_iter().flatten() {
		let n = s["path"].as_str().unwrap(); let seen: Option<Vec<u32>> = s["seenLines"].as_array().map(|a| a.iter().map(|v| v.as_u64().unwrap() as u32).collect());
		let tag = store.record(&omp_edit::path_policy::canonical_key(&dir.join(n)).into(), &omp_edit::text::normalize_to_lf(s["text"].as_str().unwrap()), seen.as_deref());
		input = input.replace(&format!("{{{{tag:{n}}}}}"), &tag);
	}
	let raw = case["raw"].as_bool().unwrap();
	let config = SessionConfig { mode: EditMode::parse(case["mode"].as_str().unwrap()).unwrap(), policy: PathPolicy { cwd: dir.clone(), home_dir: dir.clone(), url_schemes: vec![], url_alias_schemes: vec![], plan_writable_roots: vec![], plan_active: false, block_auto_generated: true }, allow_fuzzy: true, fuzzy_threshold: 0.95, enforce_seen_lines: case["guard"].as_bool().unwrap_or(false), max_columns: 512, raw_input: raw };
	let mut s = Session::new(config, store);
	let cut: String = input.chars().take(case["cut"].as_u64().unwrap() as usize).collect(); let rest = input[cut.len()..].to_owned();
	let root = dir.to_string_lossy().into_owned();
	let show = |b: omp_edit::PreviewBatch| -> Value { b.files.iter().map(|f| json!([f.display, f.diff, f.error.as_ref().map(|e| e.replace(&root, "<dir>")), f.first_changed_line, f.rename])).collect() };
	s.push(&cut); let early = show(s.preview()); s.push(&rest); s.finish(); let late = show(s.preview());
	let result = match s.apply(ApplyRequest::default(), &Disk).await { Ok(o) => json!({"text": o.text.replace(&root, "<dir>")}), Err(e) => json!({"error": e.to_string().replace(&root, "<dir>"), "kind": e.kind()}) };
	let mut after = serde_json::Map::new(); walk(dir, dir, &mut after);
	let changed: serde_json::Map<String, Value> = after.iter().filter(|(k, v)| case["files"].get(*k) != Some(v)).map(|(k, v)| (k.clone(), v.clone())).collect();
	let gone: Vec<String> = case["files"].as_object().unwrap().keys().filter(|k| !after.contains_key(*k)).cloned().collect();
	case["early"] = early; case["late"] = late; case["result"] = result; case["changed"] = json!(changed); case["gone"] = json!(gone);
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let a: Vec<String> = std::env::args().collect();
	let (seed, count): (u64, usize) = (a[1].parse().unwrap(), a[2].parse().unwrap());
	let dir = std::env::temp_dir().join(format!("edit-oracle-{}", std::process::id())); std::fs::create_dir_all(&dir).unwrap(); let dir = dir.canonicalize().unwrap();
	let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
	for (k, mode) in ["hashline", "sloppy", "replace", "patch", "apply_patch"].into_iter().enumerate() {
		if a.len() > 3 && a[3] != mode { continue; }
		for i in 0..count {
			let mut r = Rng(seed.wrapping_mul(1_000_003).wrapping_add((k * 100_000_000 + i) as u64)); let mut c = generate(&mut r, mode);
			// Upstream panics on some hunks. Such a case has no record, so it goes to standard error.
			let ran = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| rt.block_on(run(&mut c, &dir))));
			if ran.is_err() { eprintln!("{c}"); continue; }
			println!("{c}");
		}
	}
	let _ = std::fs::remove_dir_all(dir);
}
