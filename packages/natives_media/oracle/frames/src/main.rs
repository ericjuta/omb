//! Draws the cases with upstream's snapcompact.rs and records which face it chooses. See README.md.
mod snapcompact;

/// In place of the crate's worker threads.
pub mod task {
	use napi::bindgen_prelude::Result;
	pub type Promise<T> = Result<T>;
	pub fn blocking<T>(_: &str, (): (), work: impl FnOnce(()) -> Result<T>) -> Promise<T> {
		work(())
	}
}

/// In place of the crate's svg.rs: the fonts that the command line names.
pub mod svg {
	use std::sync::OnceLock;

	use resvg::usvg::fontdb::Database;
	pub static DB: OnceLock<Database> = OnceLock::new();
	pub fn system_font_db() -> &'static Database {
		DB.get().expect("fonts are set first")
	}
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let args: Vec<String> = std::env::args().skip(1).collect();
	snapcompact::oracle::run(&args.iter().map(String::as_str).collect::<Vec<_>>());
}
