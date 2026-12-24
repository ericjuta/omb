//! Runs upstream's real utilities, and its reader of dates, on cases: one JSON object on each line of
//! standard input. Bytes are written as the characters U+0000 to U+00FF.
//!
//! `{"argv": [..], "stdin": "..", "env": {..}, "files": {"name": "bytes"}}` runs a utility in an empty
//! directory with these files and answers `{"status": n, "out": "..", "err": "..", "files": {..}}`,
//! with the files that are new or changed. `"setup"` is a list of further steps before that: `["dir",
//! name]`, `["link", target, name]`, `["fifo", name]`, `["mode", name, bits]` and `["time", name,
//! second, nanosecond]`, which sets both times. In the answer `<root>` is that directory.
//!
//! `{"date": "text", "now": second, "tz": "name"}` answers `{"second": n, "nano": n, "offset": n,
//! "abbreviation": bool}` or `{"error": true}`.
//!
//! Start it with `scripts/offline`, `ORACLE_SCRATCH` a scratch directory, and `HOME` inside of that.
use std::{
	collections::BTreeMap,
	ffi::OsString,
	fs,
	io::{self, BufRead, Read, Write},
	os::unix::{ffi::OsStringExt, fs::{PermissionsExt, symlink}},
	path::Path,
	process::Command,
	time::{Duration, UNIX_EPOCH},
};

use omp_builtins::extras::{Fd, Invocation, run};
use serde_json::{Value, json};

#[path = "../../builtins/src/date_parser.rs"]
mod date_parser;

fn bytes(v: &Value) -> Vec<u8> { v.as_str().unwrap_or("").chars().map(|c| c as u32 as u8).collect() }

fn text(b: &[u8]) -> String { b.iter().map(|&b| b as char).collect() }

fn read_tree(root: &Path) -> BTreeMap<String, String> {
	let mut out = BTreeMap::new();
	for entry in fs::read_dir(root).unwrap().flatten() {
		if entry.file_type().unwrap().is_file() {
			out.insert(text(&entry.file_name().into_vec()), text(&fs::read(entry.path()).unwrap()));
		}
	}
	out
}

/// Another step of preparing the directory `root`.
fn set_up(root: &Path, step: &Value) {
	let place = |n: usize| root.join(OsString::from_vec(bytes(&step[n])));
	match step[0].as_str().unwrap() {
		"dir" => fs::create_dir(place(1)).unwrap(),
		"link" => symlink(OsString::from_vec(bytes(&step[1])), place(2)).unwrap(),
		"fifo" => assert!(Command::new("mkfifo").arg(place(1)).status().unwrap().success()),
		"mode" => fs::set_permissions(place(1), fs::Permissions::from_mode(step[2].as_u64().unwrap() as u32)).unwrap(),
		"time" => {
			let at = |n: usize| step[n].as_i64().unwrap();
			let time = if at(2) < 0 { UNIX_EPOCH - Duration::from_secs(at(2).unsigned_abs()) } else { UNIX_EPOCH + Duration::from_secs(at(2) as u64) };
			let time = time + Duration::from_nanos(at(3) as u64);
			let file = fs::File::open(place(1)).unwrap();
			file.set_times(fs::FileTimes::new().set_accessed(time).set_modified(time)).unwrap();
		},
		other => panic!("no step {other}"),
	}
}

/// `all` with the directory of the case, which has another name each time, written `<root>`.
fn without_root(all: &[u8], root: &Path) -> String { text(all).replace(root.to_str().unwrap(), "<root>") }

fn date(case: &Value) -> Value {
	let tz = jiff::tz::TimeZone::get(case["tz"].as_str().unwrap()).unwrap();
	let now = jiff::Timestamp::from_second(case["now"].as_i64().unwrap()).unwrap().to_zoned(tz);
	let input = case["date"].as_str().unwrap().to_owned();
	match std::panic::catch_unwind(|| date_parser::parse_date(&input, &now)) {
		Err(_) => json!({"panic": true}),
		Ok(Err(_)) => json!({"error": true}),
		Ok(Ok((zoned, abbreviation))) => {
			let t = zoned.timestamp();
			let nano = t.as_nanosecond();
			json!({
				"second": nano.div_euclid(1_000_000_000) as i64, "nano": nano.rem_euclid(1_000_000_000) as i64,
				"offset": zoned.offset().seconds(), "abbreviation": abbreviation,
			})
		},
	}
}

fn utility(case: &Value, scratch: &Path, runtime: &tokio::runtime::Runtime) -> Value {
	let root = tempfile::tempdir_in(scratch).unwrap();
	for (name, content) in case["files"].as_object().into_iter().flatten() {
		fs::write(root.path().join(name), bytes(content)).unwrap();
	}
	for step in case["setup"].as_array().into_iter().flatten() {
		set_up(root.path(), step);
	}
	let before = read_tree(root.path());
	let argv: Vec<OsString> = case["argv"].as_array().unwrap().iter().map(|a| OsString::from_vec(bytes(a))).collect();
	let mut invocation = Invocation::new(argv, root.path().to_path_buf(), omp_vfs::Fs::native());
	for (name, value) in case["env"].as_object().into_iter().flatten() {
		invocation.env.insert(name.clone(), value.as_str().unwrap().to_owned());
	}
	let (reader, mut writer) = io::pipe().unwrap();
	let input = bytes(&case["stdin"]);
	let feed = std::thread::spawn(move || drop(writer.write_all(&input)));
	let drain = |mut from: io::PipeReader| {
		std::thread::spawn(move || {
			let mut all = Vec::new();
			from.read_to_end(&mut all).unwrap();
			all
		})
	};
	let (out_reader, out) = io::pipe().unwrap();
	let (err_reader, err) = io::pipe().unwrap();
	let (out_text, err_text) = (drain(out_reader), drain(err_reader));
	invocation.stdio = [Fd::from(reader), Fd::from(out), Fd::from(err)];
	let status = runtime.block_on(run(invocation));
	feed.join().unwrap();
	let after: BTreeMap<_, _> = read_tree(root.path()).into_iter().filter(|(k, v)| before.get(k) != Some(v)).collect();
	json!({"status": status, "out": without_root(&out_text.join().unwrap(), root.path()), "err": without_root(&err_text.join().unwrap(), root.path()), "files": after})
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let scratch = std::env::var("ORACLE_SCRATCH").expect("ORACLE_SCRATCH names the scratch directory");
	let scratch = fs::canonicalize(scratch).unwrap();
	let home = std::env::home_dir().and_then(|home| fs::canonicalize(home).ok()).expect("HOME");
	assert!(home != scratch && home.starts_with(&scratch), "HOME is not inside the scratch directory");
	std::panic::set_hook(Box::new(|_| {}));
	let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(2).build().unwrap();
	let mut stdout = io::stdout().lock();
	for line in io::stdin().lock().lines() {
		let case: Value = serde_json::from_str(&line.unwrap()).unwrap();
		let answer = if case["date"].is_string() { date(&case) } else { utility(&case, &scratch, &runtime) };
		writeln!(stdout, "{answer}").unwrap();
	}
}
