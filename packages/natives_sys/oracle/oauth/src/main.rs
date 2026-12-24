//! Upstream's own `crates/natives/src/oauth_callback`, with everything it does to a desktop.
//!
//! - `oauth-oracle edits SEED CASES` prints random `mimeapps.list` files, and what a registration and its undoing make
//!   of them, as lines of JSON.
//! - `oauth-oracle leave SCHEME` registers a scheme and ends without undoing it, as a crash does.
//! - `oauth-oracle recover SCHEME` registers it again, which undoes what is left, and undoes that too.
//!
//! It runs only with a scratch `HOME`, see `run.sh`, which also puts stand-ins for the desktop's programs into `PATH`.
#![feature(strip_circumfix, result_option_map_or_default)]
#![allow(stable_features, dead_code, unused_imports)]

#[path = "../../transcripts/src/rng.rs"]
mod rng;
mod task;
#[path = "../upstream/crates/natives/src/nonce.rs"]
mod nonce;
#[path = "../upstream/crates/natives/src/oauth_callback/mod.rs"]
mod oauth_callback;

mod file_lock;

/// The functions that edit `mimeapps.list`, which are private.
mod edits {
	mod context {
		include!("../upstream/crates/natives/src/oauth_callback/context.rs");
	}
	use super::oauth_callback::{validate_scheme, validate_transaction_id};
	mod linux {
		include!("../upstream/crates/natives/src/oauth_callback/linux.rs");

		pub fn registered(content: &str, mime_type: &str, value: &str) -> Result<[String; 3], String> {
			let (section, before) = parse_default_entry(content, mime_type).map_err(|error| error.to_string())?;
			let desired = DefaultEntry { present: true, value: value.to_owned() };
			let changed = change_default(content, mime_type, &desired).map_err(|error| error.to_string())?;
			let mut restored = change_default(&changed, mime_type, &before).map_err(|error| error.to_string())?;
			if !section && !before.present {
				restored = remove_generated_empty_section(&changed, &restored, mime_type, content.ends_with('\n'));
			}
			let entry = if before.present { format!("={}", before.value) } else { String::new() };
			Ok([format!("{section}{entry}"), changed, restored])
		}
	}
	pub use linux::registered;
}

use oauth_callback::{NativeOAuthCallback, NativeOAuthCallbackOptions};
use rng::Rng;
use serde_json::json;

const TYPE: &str = "x-scheme-handler/omp";

fn list(rng: &mut Rng) -> String {
	const LINES: &[&str] = &[
		"[Default Applications]", "[Default Applications]", "[Added Associations]", " [Default Applications] ", "[Default Applications", "[", "[]", "", "", " ",
		"text/html=browser.desktop;", "x-scheme-handler/omp=old.desktop;", " x-scheme-handler/omp = old.desktop;b.desktop; ", "x-scheme-handler/omp",
		"#x-scheme-handler/omp=c.desktop", ";x-scheme-handler/omp=c.desktop", "x-scheme-handler/omp=", "x-scheme-handler/omp2=x.desktop;", "a=b=c",
		"\u{a0}x-scheme-handler/omp=nbsp.desktop",
	];
	let end = if rng.once_in(4) { "\r\n" } else { "\n" };
	let mut out = String::new();
	for _ in 0..rng.below(9) {
		out.push_str(rng.pick(LINES));
		out.push_str(if rng.once_in(12) { "\r\n" } else { end });
	}
	if rng.once_in(4) {
		out.truncate(out.trim_end_matches(['\r', '\n']).len());
	}
	out
}

/// Ends the program unless `HOME` was made for it: a directory with a file `.oracle-scratch` in it. `leave` and `recover`
/// change the desktop settings of that home, which must never be a user's.
fn require_scratch_home() {
	let home = std::path::PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
	let inside = |name: &str| std::env::var_os(name).is_some_and(|value| std::path::Path::new(&value).starts_with(&home));
	if !home.is_absolute() || !home.join(".oracle-scratch").is_file() || !inside("XDG_CONFIG_HOME") || !inside("XDG_DATA_HOME") {
		eprintln!("oauth-oracle: HOME is no scratch directory, or XDG_CONFIG_HOME and XDG_DATA_HOME are not in it");
		std::process::exit(2);
	}
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	require_scratch_home();
	let arguments: Vec<String> = std::env::args().skip(1).collect();
	let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
	match arguments[..] {
		["edits", seed, cases] => {
			let mut rng = Rng::new(seed.parse().unwrap());
			for _ in 0..cases.parse().unwrap() {
				let list = list(&mut rng);
				let made = match edits::registered(&list, TYPE, "ours.desktop;") {
					Ok(made) => json!(made),
					Err(error) => json!(error),
				};
				println!("{}", json!([list, made]));
			}
		},
		["leave", scheme] => {
			let receiver = NativeOAuthCallback::new(NativeOAuthCallbackOptions { scheme: scheme.to_owned() }).unwrap();
			println!("{:?}", receiver.start().0.map_err(|error| error.0));
			std::process::exit(0);
		},
		["recover", scheme] => {
			let receiver = NativeOAuthCallback::new(NativeOAuthCallbackOptions { scheme: scheme.to_owned() }).unwrap();
			println!("{:?}", receiver.start().0.map_err(|error| error.0));
			println!("{:?}", receiver.dispose().0.map_err(|error| error.0));
		},
		_ => panic!("usage: oauth-oracle edits SEED CASES | leave SCHEME | recover SCHEME"),
	}
}
