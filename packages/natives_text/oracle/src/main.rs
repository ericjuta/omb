//! Runs the text half of upstream's `crates/natives` on generated input and prints what it
//! returned, for `packages/natives_text` to compare with.
#![feature(portable_simd)]
#![allow(dead_code, unused_imports, clippy::all)]

mod bench;
mod gen_highlight;
mod gen_keys;
mod gen_sixel;
mod gen_syntax;
mod gen_text;
mod gen_vectors;
mod ops;

pub mod js {
	use napi::{JsString, Result};

	pub fn utf16(text: JsString<'_>) -> Result<Vec<u16>> {
		Ok(text.0.to_vec())
	}

	pub fn utf8(text: JsString<'_>) -> Result<String> {
		Ok(String::from_utf16_lossy(text.0))
	}

	pub fn utf16_append(text: JsString<'_>, out: &mut Vec<u16>) -> Result<std::ops::Range<usize>> {
		let start = out.len();
		out.extend_from_slice(text.0);
		Ok(start..out.len())
	}

	#[derive(Debug, Clone)]
	pub struct InlineStr<const N: usize>(pub String);
	impl<const N: usize> std::ops::Deref for InlineStr<N> {
		type Target = str;

		fn deref(&self) -> &str {
			&self.0
		}
	}
}

pub mod utils {
	pub const fn clamp_u32(value: u64) -> u32 {
		if value > u32::MAX as u64 { u32::MAX } else { value as u32 }
	}
}

pub mod task {
	use napi::Result;

	pub struct Promise<T>(pub Result<T>);

	#[derive(Default)]
	pub struct CancelToken;
	impl CancelToken {
		pub fn new(_timeout: Option<u32>, _signal: Option<napi::bindgen_prelude::Unknown>) -> Self {
			Self
		}

		pub fn heartbeat(&self) -> Result<()> {
			Ok(())
		}
	}
	impl From<()> for CancelToken {
		fn from((): ()) -> Self {
			Self
		}
	}

	pub fn blocking<T>(_name: &str, cancel: impl Into<CancelToken>, work: impl FnOnce(CancelToken) -> Result<T>) -> Promise<T> {
		Promise(work(cancel.into()))
	}
}

pub mod omp_shell {
	pub fn rayon_global_pool_available() -> bool {
		true
	}
}

macro_rules! upstream {
	($($name:ident),*) => {$(
		pub mod $name { include!(concat!(env!("OUT_DIR"), "/", stringify!($name), ".rs")); }
	)*};
}
upstream!(text, keys, altgr, line_match, omp_diff, vectors, sixel, sixel_stable);
pub mod diff {
	use crate::omp_diff;
	include!(concat!(env!("OUT_DIR"), "/diff.rs"));
}
pub mod highlight {
	use crate::omp_shell;
	include!(concat!(env!("OUT_DIR"), "/highlight.rs"));
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let args: Vec<String> = std::env::args().skip(1).collect();
	ops::run(&args);
}
