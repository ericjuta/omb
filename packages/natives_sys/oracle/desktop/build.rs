//! Cuts the Linux module out of upstream's `power.rs`: the rest of that file needs Node.
use std::{env, fs, path::Path};

fn main() {
	println!("cargo:rerun-if-env-changed=OMP_NATIVES_SRC");
	let src = env::var("OMP_NATIVES_SRC").expect("OMP_NATIVES_SRC: upstream's crates/natives/src");
	let out = env::var("OUT_DIR").unwrap();
	let power = fs::read_to_string(Path::new(&src).join("power.rs")).unwrap();
	let start = power.find("#[cfg(target_os = \"linux\")]\nmod platform {").unwrap();
	let end = power[start..].find("\n\t#[cfg(test)]").unwrap() + start;
	let module = power[start..end].replace("#[cfg(target_os = \"linux\")]\nmod platform", "pub mod platform");
	fs::write(Path::new(&out).join("power.rs"), module + "\n}\n").unwrap();
	// An included file cannot start with inner documentation.
	let runtime = fs::read_to_string(Path::new(&src).join("dbus_rt.rs")).unwrap();
	let body: String = runtime.lines().filter(|l| !l.starts_with("//!")).map(|l| format!("{l}\n")).collect();
	fs::write(Path::new(&out).join("dbus_rt_body.rs"), body).unwrap();
}
