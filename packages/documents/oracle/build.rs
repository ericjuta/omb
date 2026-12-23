//! Takes the pure parts of two upstream modules out of their bindings to JavaScript.
use std::{env, fs, path::Path};

/// `text` without the part from `from` up to `to`, or to the end for an empty `to`.
fn without(text: &str, from: &str, to: &str) -> String {
	let start = text.find(from).unwrap_or_else(|| panic!("no {from}"));
	let end = if to.is_empty() { text.len() } else { start + text[start..].find(to).unwrap_or_else(|| panic!("no {to}")) };
	format!("{}{}", &text[..start], &text[end..])
}

fn main() {
	let source = Path::new("upstream/crates/natives/src");
	let out = env::var("OUT_DIR").unwrap();
	let plain = |name: &str| -> String {
		let text = fs::read_to_string(source.join(name)).unwrap();
		text.lines().filter(|l| !l.starts_with("//!") && !l.starts_with("#![")).map(|l| format!("{l}\n")).collect()
	};
	let hpatch = plain("hpatch/mod.rs").replace("use napi_derive::napi;\n", "").replace("use crate::task;\n", "");
	let hpatch = without(&hpatch, "/// Applies an `HDiffPatch` single-stream patch to `oldPath`", "fn apply_files(");
	fs::write(Path::new(&out).join("hpatch.rs"), without(&hpatch, "#[cfg(test)]\n", "")).unwrap();
	let lines = plain("line_match.rs").replace("use napi_derive::napi;\n", "");
	let lines = without(&lines, "use napi::{", "use regex::");
	fs::write(Path::new(&out).join("line_match.rs"), without(&lines, "/// Matches of one [`LineMatcher::match_lines`] call", "")).unwrap();
	println!("cargo:rerun-if-changed=build.rs");
}
