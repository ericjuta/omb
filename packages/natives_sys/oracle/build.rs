//! Takes the scoring half of upstream's `fd.rs` as it is; the rest of that file needs Node's headers.
//! `upstream` is a link to a checkout of omp.
use std::{env, fs, path::Path};

fn main() {
	println!("cargo:rerun-if-changed=upstream/crates/natives/src/fd.rs");
	let text = fs::read_to_string("upstream/crates/natives/src/fd.rs").expect("link `upstream` to a checkout of omp");
	let from = text.find("/// Write the subsequence-matching form").unwrap();
	let to = text.find("/// Directory depth of a relative match path").unwrap();
	fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("score.rs"), &text[from..to]).unwrap();
}
