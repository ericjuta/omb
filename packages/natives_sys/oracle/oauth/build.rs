//! Builds upstream's relay, which `oauth_callback/mod.rs` puts into the program.
use std::{env, path::Path, process::Command};

fn main() {
	let out = Path::new(&env::var("OUT_DIR").unwrap()).join("oauth-callback-relay");
	let source = "upstream/crates/natives/src/oauth_callback/relay.rs";
	println!("cargo:rerun-if-changed={source}");
	let status = Command::new(env::var("RUSTC").unwrap()).args(["--edition=2024", "-O", source, "-o"]).arg(&out).status().unwrap();
	assert!(status.success());
	println!("cargo:rustc-env=OMP_OAUTH_RELAY_BINARY={}", out.display());
}
