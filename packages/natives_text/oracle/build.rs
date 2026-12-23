//! Copies upstream's sources with the N-API attributes removed and their private items made
//! visible, and builds the syntax set as `crates/natives/build.rs` does.
use std::{env, fs, path::PathBuf};

mod syntaxes {
	#![allow(dead_code)]
	include!(concat!("upstream/crates/natives/src/syntaxes/", "builder.rs"));
}

fn main() {
	let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
	let src = PathBuf::from("upstream/crates/natives/src");
	let attribute = regex::Regex::new(r"#\[napi(\([^\]]*\))?\]").unwrap();
	let private = regex::Regex::new(r"(?m)^(\t?)((?:const |unsafe )?(?:fn|struct|enum|const|static|type) )").unwrap();
	let fields = regex::Regex::new(r"(?m)^\t((?:shifted_key|base_layout_key|text_codepoint): +Option<i32>,)$").unwrap();
	for name in ["text", "keys", "altgr", "line_match", "diff", "highlight", "vectors", "sixel", "sixel_codec"] {
		let text = fs::read_to_string(src.join(format!("{name}.rs"))).unwrap();
		println!("cargo:rerun-if-changed={}", src.join(format!("{name}.rs")).display());
		let text = text.split("#[cfg(test)]\nmod tests").next().unwrap();
		let text = text.split("#[cfg(test)]\n#[path").next().unwrap();
		let mut text = text.lines().filter(|line| !line.starts_with("//!") && *line != "use napi_derive::napi;").collect::<Vec<_>>().join("\n");
		text = attribute.replace_all(&text, "").into_owned();
		text = private.replace_all(&text, "${1}pub $2").into_owned();
		text = fields.replace_all(&text, "\tpub $1").into_owned();
		text = text.replace("pub(super)", "pub").replace("#[cfg(any(windows, test))]", "");
		text = text.replace("#[path = \"sixel_codec.rs\"]\nmod codec;", "pub mod codec { include!(concat!(env!(\"OUT_DIR\"), \"/sixel_codec.rs\")); }");
		text = text.replace("pub type Item", "type Item").replace("pub fn next(&mut self) -> Option<Self::Item>", "fn next(&mut self) -> Option<Self::Item>");
		fs::write(out.join(format!("{name}.rs")), text).unwrap();
	}
	// Rust's unstable sorts promise no order for equal keys; the port keeps theirs.
	let codec = fs::read_to_string(out.join("sixel_codec.rs")).unwrap();
	let stable = codec.replace(".sort_unstable_by_key(", ".sort_by_key(").replace(".select_nth_unstable_by_key(middle, ", ".sort_by_key(");
	assert_eq!(stable.matches(".sort_by_key(").count(), 2);
	fs::write(out.join("sixel_codec_stable.rs"), stable).unwrap();
	let sixel = fs::read_to_string(out.join("sixel.rs")).unwrap();
	fs::write(out.join("sixel_stable.rs"), sixel.replace("/sixel_codec.rs", "/sixel_codec_stable.rs")).unwrap();
	let diff = fs::read_to_string("upstream/crates/diff/src/lib.rs").unwrap();
	let diff = diff.split("#[cfg(test)]\nmod tests").next().unwrap();
	let diff = diff.lines().filter(|line| !line.starts_with("//!")).collect::<Vec<_>>().join("\n");
	fs::write(out.join("omp_diff.rs"), diff).unwrap();
	let set = out.join("syntax_set.bin");
	syntect::dumps::dump_to_uncompressed_file(&syntaxes::build_syntax_set(), &set).unwrap();
	println!("cargo:rustc-env=OMP_SYNTAX_SET={}", set.display());
}
