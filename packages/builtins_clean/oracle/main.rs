//! Runs upstream's utilities on cases, one JSON object on each line of standard input:
//! `{"argv": [..], "stdin": "..", "env": {..}, "files": {"name": "content"}}`, with bytes as the
//! characters U+0000 to U+00FF. Each case gets an empty directory with its files. A name that ends
//! in `/` is a directory, and one that starts with `@` a link to its content.
//! With `"steps"` the utility goes on running (`tail -f`) while the steps are done one after the other:
//! `["wait", ms]`, `["write", name, content]`, `["append", name, content]`, `["rename", from, to]`,
//! `["remove", name]`, `["mkdir", name]` and `["link", target, name]`. Then it is cancelled.
//! `"tty": [columns, rows]` makes standard output a terminal.
//! The answer: `{"status": .., "out": "..", "err": "..", "files": {..}, "ran": [..]}`, with the files that
//! changed and the commands the utility asked for. No command runs: `"answer"` of the case says how it
//! ends, as an exit status, a negative signal number or the name of an error.
use std::{
	collections::BTreeMap,
	ffi::OsString,
	fs,
	io::{BufRead, Read, Write},
	os::{fd::{FromRawFd, OwnedFd}, unix::ffi::OsStringExt},
	path::Path,
	pin::Pin,
	sync::{Arc, Mutex},
};

use omp_builtins::extras::{CommandRunner, CommandStatus, EnvChange, Fd, Invocation, ShellCommand, run};
use serde_json::{Value, json};

fn bytes(v: &Value) -> Vec<u8> {
	v.as_str().unwrap_or("").chars().map(|c| c as u32 as u8).collect()
}

fn text(b: &[u8]) -> String {
	b.iter().map(|&b| b as char).collect()
}

fn os_text(s: &std::ffi::OsStr) -> String {
	use std::os::unix::ffi::OsStrExt;
	text(s.as_bytes())
}

struct Recorder {
	root: std::path::PathBuf,
	answer: Value,
	ran: Arc<Mutex<Vec<Value>>>,
}

impl CommandRunner for Recorder {
	fn start(&mut self, mut command: ShellCommand) -> Pin<Box<dyn Future<Output = std::io::Result<CommandStatus>> + Send>> {
		let env: Vec<Value> = command
			.env_changes()
			.iter()
			.map(|c| match c {
				EnvChange::Clear => json!([]),
				EnvChange::Remove(name) => json!([text(name.as_bytes())]),
				EnvChange::Set(name, value) => json!([text(name.as_bytes()), text(value.as_bytes())]),
			})
			.collect();
		let dir = command.dir().map(|d| os_text(d.strip_prefix(&self.root).unwrap_or(d).as_os_str()));
		self.ran.lock().unwrap().push(json!({
			"argv": command.args().iter().map(|a| os_text(a)).collect::<Vec<_>>(),
			"argv0": command.presented_argv0().map(os_text), "dir": dir, "env": env,
			"stdin": command.take_stdin().is_some(),
		}));
		let answer = match &self.answer {
			Value::String(kind) => Err(match kind.as_str() {
				"NotFound" => std::io::Error::from_raw_os_error(2),
				"PermissionDenied" => std::io::Error::from_raw_os_error(13),
				"NoExec" => std::io::Error::from_raw_os_error(8),
				other => std::io::Error::other(other.to_owned()),
			}),
			other => {
				let n = other.as_i64().unwrap_or(0);
				Ok(if n < 0 { CommandStatus::Signaled(-n as i32) } else { CommandStatus::Exited(n as u8) })
			},
		};
		Box::pin(async move { answer })
	}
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

/// Both ends of a terminal of `[columns, rows]` that leaves newlines alone.
fn terminal(size: &Value) -> (OwnedFd, OwnedFd) {
	let side = |i: usize| size[i].as_u64().unwrap() as u16;
	let size = libc::winsize { ws_col: side(0), ws_row: side(1), ws_xpixel: 0, ws_ypixel: 0 };
	unsafe {
		let mut modes: libc::termios = std::mem::zeroed();
		libc::cfmakeraw(&mut modes);
		let (mut ours, mut theirs) = (0, 0);
		assert_eq!(libc::openpty(&mut ours, &mut theirs, std::ptr::null_mut(), &modes, &size), 0);
		(OwnedFd::from_raw_fd(ours), OwnedFd::from_raw_fd(theirs))
	}
}

fn drain(from: OwnedFd) -> std::thread::JoinHandle<Vec<u8>> {
	let mut from = fs::File::from(from);
	std::thread::spawn(move || {
		let mut all = Vec::new();
		let _ = from.read_to_end(&mut all);
		all
	})
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let root = std::path::PathBuf::from(std::env::args_os().nth(1).expect("a scratch directory"));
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
				fs::write(path, bytes(content)).unwrap();
			}
		}
		let before = read_tree(&root);
		let argv = case["argv"].as_array().unwrap().iter().map(|a| OsString::from_vec(bytes(a))).collect();
		let (in_read, mut in_write) = std::io::pipe().unwrap();
		let (out_read, out_write) = if case["tty"].is_array() { terminal(&case["tty"]) } else {
			let (r, w) = std::io::pipe().unwrap();
			(r.into(), w.into())
		};
		let (err_read, err_write) = std::io::pipe().unwrap();
		let mut invocation = Invocation::new(argv, root.clone(), omp_vfs::Fs::native());
		invocation.stdio = [Fd::from(in_read), Fd::from(fs::File::from(out_write)), Fd::from(err_write)];
		for (key, value) in case["env"].as_object().into_iter().flatten() {
			invocation.env.insert(key.clone(), value.as_str().unwrap().to_owned());
		}
		let ran = Arc::new(Mutex::new(Vec::new()));
		invocation.commands = Some(Box::new(Recorder { root: root.clone(), answer: case["answer"].clone(), ran: Arc::clone(&ran) }));
		let input = bytes(&case["stdin"]);
		let feed = std::thread::spawn(move || { let _ = in_write.write_all(&input); });
		let (said, told) = (drain(out_read), drain(err_read.into()));
		let status = runtime.block_on(run(invocation));
		let _ = feed.join();
		let after: BTreeMap<_, _> = read_tree(&root).into_iter().filter(|(k, v)| before.get(k) != Some(v)).collect();
		let mut answer = json!({"status": status, "out": text(&said.join().unwrap()), "err": text(&told.join().unwrap())});
		let ran = std::mem::take(&mut *ran.lock().unwrap());
		if !ran.is_empty() { answer["ran"] = json!(ran); }
		if !after.is_empty() { answer["files"] = json!(after); }
		writeln!(out, "{answer}").unwrap();
	}
}
