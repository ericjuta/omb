//! Runs upstream's utilities on cases, one JSON object on each line of standard input:
//! `{"argv": [..], "stdin": "..", "env": {..}, "files": {"name": "content"}}`, with bytes as the
//! characters U+0000 to U+00FF. Each case gets an empty directory with its files. A name that ends
//! in `/` is a directory, and one that starts with `@` a link to its content.
//! With `"steps"` the utility goes on running (`tail -f`) while the steps are done one after the other:
//! `["wait", ms]`, `["write", name, content]`, `["append", name, content]`, `["rename", from, to]`,
//! `["remove", name]`, `["mkdir", name]` and `["link", target, name]`. Then it is cancelled.
//! The answer: `{"status": .., "out": "..", "err": "..", "files": {..}}`, with the files that changed.
use std::{
	collections::BTreeMap,
	ffi::OsString,
	fs,
	io::{BufRead, Read, Write},
	os::unix::ffi::OsStringExt,
	path::Path,
	time::{Duration, SystemTime, UNIX_EPOCH},
};

use omp_builtins::extras::{Fd, Invocation, run};
use serde_json::{Value, json};

/// When all files of a case were changed, because `diff` shows it.
fn written() -> SystemTime { UNIX_EPOCH + Duration::new(1_700_000_000, 123_456_700) }

fn bytes(v: &Value) -> Vec<u8> {
	v.as_str().unwrap_or("").chars().map(|c| c as u32 as u8).collect()
}

fn text(b: &[u8]) -> String {
	b.iter().map(|&b| b as char).collect()
}

fn read_tree(root: &Path) -> BTreeMap<String, String> {
	let mut out = BTreeMap::new();
	for entry in fs::read_dir(root).unwrap().flatten() {
		if entry.file_type().unwrap().is_file() {
			out.insert(text(&entry.file_name().into_vec()), text(&fs::read(entry.path()).unwrap_or_default()));
		}
	}
	out
}

fn drain(mut from: std::io::PipeReader) -> std::thread::JoinHandle<Vec<u8>> {
	std::thread::spawn(move || {
		let mut all = Vec::new();
		let _ = from.read_to_end(&mut all);
		all
	})
}

fn take(step: &Value, root: &Path) {
	let name = |i: usize| root.join(step[i].as_str().unwrap_or(""));
	match step[0].as_str().unwrap() {
		"wait" => std::thread::sleep(Duration::from_millis(step[1].as_u64().unwrap())),
		"write" => fs::write(name(1), bytes(&step[2])).unwrap(),
		"append" => fs::OpenOptions::new().append(true).open(name(1)).unwrap().write_all(&bytes(&step[2])).unwrap(),
		"rename" => fs::rename(name(1), name(2)).unwrap(),
		"remove" if name(1).is_dir() => fs::remove_dir_all(name(1)).unwrap(),
		"remove" => fs::remove_file(name(1)).unwrap(),
		"mkdir" => fs::create_dir(name(1)).unwrap(),
		"link" => std::os::unix::fs::symlink(step[1].as_str().unwrap(), name(2)).unwrap(),
		other => panic!("unknown step {other}"),
	}
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let root = std::path::PathBuf::from(std::env::args_os().nth(1).expect("a scratch directory"));
	let home = std::env::home_dir().expect("a home directory");
	assert!(home.starts_with(root.parent().unwrap()), "HOME has to be a directory beside the scratch directory");
	let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
	let mut out = std::io::BufWriter::new(std::io::stdout());
	std::panic::set_hook(Box::new(|_| {}));
	for line in std::io::stdin().lock().lines() {
		let case: Value = serde_json::from_str(&line.unwrap()).unwrap();
		let _ = fs::remove_dir_all(&root);
		fs::create_dir_all(&root).unwrap();
		for (name, content) in case["files"].as_object().into_iter().flatten() {
			if let Some(link) = name.strip_prefix('@') {
				std::os::unix::fs::symlink(content.as_str().unwrap(), root.join(link)).unwrap();
			} else if name.ends_with('/') {
				fs::create_dir_all(root.join(name)).unwrap();
			} else {
				let path = root.join(OsString::from_vec(name.chars().map(|c| c as u32 as u8).collect()));
				if let Some(dir) = path.parent() { fs::create_dir_all(dir).unwrap(); }
				fs::write(&path, bytes(content)).unwrap();
				let file = fs::File::options().write(true).open(path).unwrap();
				file.set_times(fs::FileTimes::new().set_modified(written())).unwrap();
			}
		}
		let before = read_tree(&root);
		let argv = case["argv"].as_array().unwrap().iter().map(|a| OsString::from_vec(bytes(a))).collect();
		let (in_read, mut in_write) = std::io::pipe().unwrap();
		let (out_read, out_write) = std::io::pipe().unwrap();
		let (err_read, err_write) = std::io::pipe().unwrap();
		let mut invocation = Invocation::new(argv, root.clone(), omp_vfs::Fs::native());
		invocation.stdio = [Fd::from(in_read), Fd::from(out_write), Fd::from(err_write)];
		for (key, value) in case["env"].as_object().into_iter().flatten() {
			invocation.env.insert(key.clone(), value.as_str().unwrap().to_owned());
		}
		let input = bytes(&case["stdin"]);
		let feed = std::thread::spawn(move || { let _ = in_write.write_all(&input); });
		let (said, told) = (drain(out_read), drain(err_read));
		let cancel = tokio_util::sync::CancellationToken::new();
		let steps = case["steps"].as_array().cloned().map(|steps| {
			invocation.cancel = Some(cancel.clone());
			let root = root.clone();
			std::thread::spawn(move || {
				for step in &steps { take(step, &root); }
				cancel.cancel();
			})
		});
		let status = runtime.block_on(run(invocation));
		if let Some(steps) = steps { let _ = steps.join(); }
		let _ = feed.join();
		let after: BTreeMap<_, _> = read_tree(&root).into_iter().filter(|(k, v)| before.get(k) != Some(v)).collect();
		let mut answer = json!({"status": status, "out": text(&said.join().unwrap()), "err": text(&told.join().unwrap())});
		if !after.is_empty() { answer["files"] = json!(after); }
		writeln!(out, "{answer}").unwrap();
	}
}
