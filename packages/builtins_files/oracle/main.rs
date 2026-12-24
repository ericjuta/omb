//! Runs upstream's utilities on cases, one JSON object on each line of standard input:
//! {"argv": [..], "then": [..], "stdin": "..", "env": {..}, "tree": [..]}, with bytes as the characters U+0000 to
//! U+00FF. The utility runs in ROOT/in. Where a text has "\S", the case means a directory on another
//! file system, and "\R" is ROOT. Entries of the tree, made in order:
//! ["dir", name, mode], ["file", name, content, mode], ["link", name, target], ["hard", name, old],
//! ["old", name] (an earlier time), ["fifo", name, mode], ["socket", name], ["holes", name, size, offset, content].
//! The answer: {"status": .., "out": "..", "err": "..", "after": [..]}, the last with a line for each
//! file that is there then: kind, mode, "@" if it still has the time all files got, name, and "=" with
//! the content, ">" with the target of a link or "~" with the first name of the same file.
use std::{
	collections::HashMap,
	ffi::{CString, OsString},
	fs,
	io::{BufRead, Read, Write},
	os::unix::{ffi::{OsStrExt, OsStringExt}, fs::{FileExt, FileTypeExt, MetadataExt, PermissionsExt}},
	path::{Path, PathBuf},
	time::{Duration, SystemTime, UNIX_EPOCH},
};

use omp_builtins::extras::{Fd, Invocation, run};
use serde_json::{Value, json};

fn written() -> SystemTime { UNIX_EPOCH + Duration::new(1_700_000_000, 123_456_700) }

fn text(b: &[u8]) -> String { b.iter().map(|&b| b as char).collect() }

struct Places { root: PathBuf, side: PathBuf }

impl Places {
	fn bytes(&self, v: &Value) -> Vec<u8> {
		let said = v.as_str().unwrap_or("").replace("\\S", self.side.to_str().unwrap()).replace("\\R", self.root.to_str().unwrap());
		said.chars().map(|c| c as u32 as u8).collect()
	}
	fn path(&self, v: &Value) -> PathBuf { self.root.join("in").join(OsString::from_vec(self.bytes(v))) }
}

fn set_mode(path: &Path, mode: u32) { fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap(); }

fn make(entry: &Value, places: &Places) {
	let path = places.path(&entry[1]);
	let mode = |i: usize, or: u32| entry[i].as_u64().map_or(or, |m| m as u32);
	match entry[0].as_str().unwrap() {
		"dir" => fs::create_dir(&path).unwrap(),
		"file" => {
			fs::write(&path, places.bytes(&entry[2])).unwrap();
			set_mode(&path, mode(3, 0o644));
		},
		"link" => std::os::unix::fs::symlink(OsString::from_vec(places.bytes(&entry[2])), &path).unwrap(),
		"hard" => fs::hard_link(places.path(&entry[2]), &path).unwrap(),
		"fifo" => {
			let name = CString::new(path.as_os_str().as_bytes()).unwrap();
			assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
			set_mode(&path, mode(2, 0o644));
		},
		"socket" => {
			std::os::unix::net::UnixListener::bind(&path).unwrap();
			set_mode(&path, 0o755);
		},
		"holes" => {
			let file = fs::File::create(&path).unwrap();
			file.set_len(entry[2].as_u64().unwrap()).unwrap();
			file.write_all_at(&places.bytes(&entry[4]), entry[3].as_u64().unwrap()).unwrap();
			set_mode(&path, 0o644);
		},
		other => panic!("unknown entry {other}"),
	}
}

/// `["old", name]` gives a file an earlier time.
fn stamp(path: &Path, seconds: i64) {
	let name = CString::new(path.as_os_str().as_bytes()).unwrap();
	let time = libc::timespec { tv_sec: seconds, tv_nsec: 123_456_700 };
	assert_eq!(unsafe { libc::utimensat(libc::AT_FDCWD, name.as_ptr(), [time, time].as_ptr(), libc::AT_SYMLINK_NOFOLLOW) }, 0);
}

fn look(dir: &Path, shown: &str, seen: &mut HashMap<(u64, u64), String>, out: &mut Vec<String>) {
	// A case may move the directory itself.
	let Ok(entries) = fs::read_dir(dir) else { return };
	let mut names: Vec<OsString> = entries.flatten().map(|e| e.file_name()).collect();
	names.sort();
	for name in names {
		let path = dir.join(&name);
		let meta = fs::symlink_metadata(&path).unwrap();
		let kind = meta.file_type();
		let named = format!("{shown}/{}", text(name.as_bytes()));
		let letter = if kind.is_dir() { "d" } else if kind.is_symlink() { "l" } else if kind.is_fifo() { "p" } else if kind.is_socket() { "s" } else { "f" };
		let mode = if kind.is_symlink() { String::new() } else { format!("{:o}", meta.mode() & 0o7777) };
		let old = if meta.modified().unwrap() == written() { "@" } else { "" };
		let mut line = format!("{letter}{mode}{old} {named}");
		if kind.is_dir() {
			out.push(line);
			set_mode(&path, 0o700);
			look(&path, &named, seen, out);
			continue;
		}
		if meta.nlink() > 1 {
			if let Some(first) = seen.get(&(meta.dev(), meta.ino())) {
				out.push(format!("{line}~{first}"));
				continue;
			}
			seen.insert((meta.dev(), meta.ino()), named);
		}
		if kind.is_symlink() {
			line += &format!(">{}", text(fs::read_link(&path).unwrap().as_os_str().as_bytes()));
		} else if kind.is_file() {
			set_mode(&path, 0o600);
			let content = fs::read(&path).unwrap();
			line += &if content.len() > 4096 { format!("#{}", content.len()) } else { format!("={}", text(&content)) };
		}
		out.push(line);
	}
}

fn drain(mut from: std::io::PipeReader) -> std::thread::JoinHandle<Vec<u8>> {
	std::thread::spawn(move || {
		let mut all = Vec::new();
		let _ = from.read_to_end(&mut all);
		all
	})
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let mut args = std::env::args_os().skip(1).map(PathBuf::from);
	let places = Places { root: args.next().expect("a scratch directory"), side: args.next().expect("a directory on another file system") };
	let home = std::env::home_dir().expect("a home directory");
	assert!(home.starts_with(places.root.parent().unwrap()), "HOME has to be a directory beside the scratch directory");
	unsafe { libc::umask(0o022) };
	let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
	let mut out = std::io::BufWriter::new(std::io::stdout());
	std::panic::set_hook(Box::new(|_| {}));
	for line in std::io::stdin().lock().lines() {
		let case: Value = serde_json::from_str(&line.unwrap()).unwrap();
		for dir in [&places.root, &places.side] {
			let _ = fs::remove_dir_all(dir);
			fs::create_dir_all(dir).unwrap();
		}
		fs::create_dir(places.root.join("in")).unwrap();
		let tree = case["tree"].as_array().cloned().unwrap_or_default();
		let (old, tree): (Vec<Value>, Vec<Value>) = tree.into_iter().partition(|e| e[0] == "old");
		for entry in &tree { make(entry, &places); }
		for entry in &old { stamp(&places.path(&entry[1]), 1_600_000_000); }
		for entry in tree.iter().rev() {
			let path = places.path(&entry[1]);
			if !old.iter().any(|o| o[1] == entry[1]) { stamp(&path, 1_700_000_000); }
			if entry[0] == "dir" { set_mode(&path, entry[2].as_u64().map_or(0o755, |m| m as u32)); }
		}
		// A second call sees what the first one did; its output comes after that of the first.
		let mut results = Vec::new();
		for (n, argv) in [&case["argv"], &case["then"]].into_iter().enumerate() {
			let Some(argv) = argv.as_array() else { continue };
			let argv = argv.iter().map(|a| OsString::from_vec(places.bytes(a))).collect();
			let (in_read, mut in_write) = std::io::pipe().unwrap();
			let (out_read, out_write) = std::io::pipe().unwrap();
			let (err_read, err_write) = std::io::pipe().unwrap();
			let mut invocation = Invocation::new(argv, places.root.join("in"), omp_vfs::Fs::native());
			invocation.stdio = [Fd::from(in_read), Fd::from(out_write), Fd::from(err_write)];
			for (key, value) in case["env"].as_object().into_iter().flatten() {
				invocation.env.insert(key.clone(), value.as_str().unwrap().to_owned());
			}
			let input = if n == 0 { places.bytes(&case["stdin"]) } else { Vec::new() };
			let feed = std::thread::spawn(move || { let _ = in_write.write_all(&input); });
			let (said, told) = (drain(out_read), drain(err_read));
			let status = runtime.block_on(run(invocation));
			let _ = feed.join();
			results.push((status, said.join().unwrap(), told.join().unwrap()));
		}
		let status = results[0].0;
		let (said, told) = results.into_iter().fold((Vec::new(), Vec::new()), |mut all, one| {
			all.0.extend(one.1);
			all.1.extend(one.2);
			all
		});
		let mut after = Vec::new();
		let mut seen = HashMap::new();
		look(&places.root.join("in"), "", &mut seen, &mut after);
		look(&places.side, "\\S", &mut seen, &mut after);
		let shown = |b: Vec<u8>| text(&b).replace(places.root.to_str().unwrap(), "\\R").replace(places.side.to_str().unwrap(), "\\S");
		let after: Vec<String> = after.iter().map(|l| l.replace(places.root.to_str().unwrap(), "\\R").replace(places.side.to_str().unwrap(), "\\S")).collect();
		writeln!(out, "{}", json!({"status": status, "out": shown(said), "err": shown(told), "after": after})).unwrap();
	}
	let _ = fs::remove_dir_all(&places.side);
}
