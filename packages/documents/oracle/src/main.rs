//! Answers one JSON line for each on standard input, with upstream's Rust code.
use std::io::{self, BufRead, Cursor, Write};

use base64::{Engine, engine::general_purpose::STANDARD};
use omp_web::render::{self, Mode, Options};
use serde_json::{Value, json};

#[allow(dead_code)]
mod hpatch {
	include!(concat!(env!("OUT_DIR"), "/hpatch.rs"));
}
#[allow(dead_code)]
mod line_match {
	use crate::xutf;
	include!(concat!(env!("OUT_DIR"), "/line_match.rs"));
}
mod xutf {
	//! Stands in for the crate of omp: `line_match` counts UTF-16 units with it.
	pub struct Utf8;
	pub struct Utf16;
	pub fn transcoded_len<A, B>(bytes: &[u8]) -> usize {
		std::str::from_utf8(bytes).unwrap().encode_utf16().count()
	}
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
	v[key].as_str().unwrap()
}

fn main() {
	let mut out = io::stdout().lock();
	for line in io::stdin().lock().lines() {
		let v: Value = serde_json::from_str(&line.unwrap()).unwrap();
		let answer = match text(&v, "op") {
			"render" => {
				let options = Options { mode: Mode::Full, ..Options::default() };
				json!(render::render(text(&v, "html"), None, &options).content)
			},
			"lines" => {
				let patterns: Vec<String> = v["patterns"].as_array().unwrap().iter().map(|p| p.as_str().unwrap().to_owned()).collect();
				match line_match::LineMatcherCore::new(&patterns) {
					Ok(matcher) => {
						let found = matcher.match_lines(text(&v, "text"));
						json!({ "names": matcher.group_names(), "lines": found.lines, "rules": found.rules, "spans": found.spans })
					},
					Err(error) => json!({ "error": error }),
				}
			},
			"hpatch" => {
				let old = STANDARD.decode(text(&v, "old")).unwrap();
				let patch = STANDARD.decode(text(&v, "patch")).unwrap();
				let mut new = Vec::new();
				match hpatch::apply(&mut Cursor::new(old), &mut Cursor::new(patch), &mut new, v["size"].as_u64().unwrap()) {
					Ok(_) => json!({ "new": STANDARD.encode(new) }),
					Err(error) => json!({ "error": error.to_string() }),
				}
			},
			op => panic!("unknown op {op}"),
		};
		writeln!(out, "{answer}").unwrap();
		out.flush().unwrap();
	}
}
