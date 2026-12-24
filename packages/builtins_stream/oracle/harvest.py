#!/usr/bin/env python3
"""Take the calls out of upstream's own tests: `harvest.py OUT`, OUT as `prepare.py` made it.

The tests run a utility through `run_util`. This lets the copy in OUT write down each call, with the
files its directory has at that moment, one JSON object on each line as `main.rs` reads them. Then:

    cd OUT/omp && <omb>/scripts/offline CARGO_HOME=<cargo> RUSTUP_HOME=<rustup> CARGO_NET_OFFLINE=true CASE_LOG=OUT/harvest.jsonl cargo test -j2 -p omp-builtins --no-default-features \\
        --features util.sed,util.sd,util.awk --lib -- --test-threads 1 sed:: sd:: awk::

`cases.py` puts them before its own when it is given that file.
"""

import pathlib
import sys

host = pathlib.Path(sys.argv[1]) / "omp/crates/builtins/src/host.rs"
text = host.read_text()
start = "\t\tlet spec = Spec::of_sync::<U>();\n\t\tlet (mut host, capture) = test_host(spec, stdin, cwd);\n"
assert text.count(start) == 1
text = text.replace(start, "\t\tlet cwd: PathBuf = cwd.into();\n\t\tlog_case(U::NAME, argv, stdin, &cwd);\n" + start)
anchor = "\t/// An in-memory host for a utility with `spec`.\n"
assert text.count(anchor) == 1
text = text.replace(anchor, r'''	fn log_case(name: &str, argv: &[&str], stdin: &str, cwd: &std::path::Path) {
		use std::{io::Write as _, os::unix::ffi::OsStrExt as _};
		fn quoted(b: &[u8]) -> String {
			let inner: String = b.iter().map(|b| format!("\\u{b:04x}")).collect();
			format!("\"{inner}\"")
		}
		fn walk(root: &std::path::Path, dir: &std::path::Path, out: &mut Vec<String>) {
			for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
				let path = entry.path();
				let name = path.strip_prefix(root).unwrap().as_os_str().as_bytes().to_vec();
				let kind = entry.file_type().unwrap();
				let (name, content) = if kind.is_symlink() {
					([b"@", &name[..]].concat(), std::fs::read_link(&path).unwrap().as_os_str().as_bytes().to_vec())
				} else if kind.is_dir() {
					walk(root, &path, out);
					([&name[..], b"/"].concat(), Vec::new())
				} else {
					(name, std::fs::read(&path).unwrap_or_default())
				};
				out.push(format!("{}: {}", quoted(&name), quoted(&content)));
			}
		}
		let Some(log) = std::env::var_os("CASE_LOG") else { return };
		let mut files = Vec::new();
		if cwd != std::path::Path::new("/") { walk(cwd, cwd, &mut files); }
		let argv: Vec<String> = std::iter::once(name).chain(argv.iter().copied()).map(|a| quoted(a.as_bytes())).collect();
		let mut log = std::fs::File::options().create(true).append(true).open(log).unwrap();
		writeln!(log, "{{\"argv\": [{}], \"stdin\": {}, \"files\": {{{}}}, \"root\": {}}}",
			argv.join(", "), quoted(stdin.as_bytes()), files.join(", "), quoted(cwd.as_os_str().as_bytes())).unwrap();
	}

''' + anchor)
host.write_text(text)
