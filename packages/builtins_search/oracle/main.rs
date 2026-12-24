//! Runs upstream's own utilities on cases from standard input, one JSON object a line:
//!
//! `{"argv": [hex..], "cwd": "/dir", "env": {"K": "V"}, "stdin": hex or null}`
//!
//! and answers `{"status": n, "out": hex, "err": hex}`. Standard input is a pipe, or the null device
//! for `null`. With `"stdin_file": path` it is that file, and with `"stdout_file": path` standard
//! output is appended to that one, whose bytes are then the answer's `out`. Output goes to files, so nothing depends on how a reader keeps up. Commands of `xargs`
//! and the others are started as processes, found on the `PATH` of the case.

use std::{
	collections::HashMap,
	ffi::OsString,
	io::{self, BufRead, Read, Seek, Write},
	os::unix::{ffi::OsStringExt, process::CommandExt},
	path::PathBuf,
};

use futures::future::BoxFuture;
use omp_builtins::extras::{self, CommandRunner, CommandStatus, EnvChange, Fd, Invocation, ShellCommand};
use serde_json::{Value, json};

struct Processes {
	env: HashMap<String, String>,
	cwd: PathBuf,
	out: std::fs::File,
	err: std::fs::File,
}

fn native(fd: Option<Fd>, other: &std::fs::File) -> io::Result<std::fs::File> {
	match fd {
		Some(Fd::File(file)) => Ok(file),
		Some(Fd::Vfs(_)) => Err(io::Error::other("provider file")),
		Some(Fd::Closed) => null(),
		None => other.try_clone(),
	}
}

fn null() -> io::Result<std::fs::File> { std::fs::OpenOptions::new().read(true).write(true).open("/dev/null") }

impl CommandRunner for Processes {
	fn start(&mut self, mut command: ShellCommand) -> BoxFuture<'static, io::Result<CommandStatus>> {
		let mut env = self.env.clone();
		for change in command.env_changes() {
			match change {
				EnvChange::Clear => env.clear(),
				EnvChange::Remove(name) => drop(env.remove(name)),
				EnvChange::Set(name, value) => drop(env.insert(name.clone(), value.clone())),
			}
		}
		let argv: Vec<OsString> = match command.source() {
			Some(line) => vec!["sh".into(), "-c".into(), line.to_owned()],
			None => command.args().to_vec(),
		};
		let mut child = std::process::Command::new(&argv[0]);
		child.args(&argv[1..]).env_clear().envs(&env).current_dir(command.dir().unwrap_or(&self.cwd));
		if let Some(name) = command.presented_argv0() {
			child.arg0(name);
		}
		let started = (|| {
			let input = match command.take_stdin() {
				Some(fd) => native(Some(fd), &self.out)?,
				None => null()?,
			};
			child.stdin(input);
			child.stdout(native(command.take_stdout(), &self.out)?);
			child.stderr(native(command.take_stderr(), &self.err)?);
			child.spawn()
		})();
		drop(child);
		Box::pin(async move {
			let mut child = started?;
			let status = tokio::task::spawn_blocking(move || child.wait()).await.map_err(io::Error::other)??;
			Ok(status.into())
		})
	}
}

fn unhex(value: &Value) -> Vec<u8> {
	let text = value.as_str().expect("hex").as_bytes();
	text.chunks(2).map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).expect("hex")).collect()
}

fn hex(bytes: &[u8]) -> String { bytes.iter().map(|byte| format!("{byte:02x}")).collect() }

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let home = std::env::var("HOME").unwrap_or_default();
	let scratch = std::env::var("ORACLE_SCRATCH").expect("ORACLE_SCRATCH names the scratch directory");
	assert!(!scratch.is_empty() && home.starts_with(&scratch), "HOME is not inside the scratch directory");
	let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(4).build().unwrap();
	let mut stdout = io::stdout().lock();
	for line in io::stdin().lock().lines() {
		let case: Value = serde_json::from_str(&line.unwrap()).unwrap();
		let argv: Vec<OsString> =
			case["argv"].as_array().unwrap().iter().map(|arg| OsString::from_vec(unhex(arg))).collect();
		let cwd = PathBuf::from(case["cwd"].as_str().unwrap());
		let env: HashMap<String, String> = case["env"]
			.as_object()
			.map(|env| env.iter().map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned())).collect())
			.unwrap_or_default();
		let (mut out, mut err) = (tempfile::tempfile_in(&scratch).unwrap(), tempfile::tempfile_in(&scratch).unwrap());
		if let Some(path) = case["stdout_file"].as_str() {
			out = std::fs::OpenOptions::new().read(true).append(true).open(path).unwrap();
		}
		let input = if let Some(path) = case["stdin_file"].as_str() {
			std::fs::File::open(path).unwrap()
		} else if case["stdin"].is_null() {
			null().unwrap()
		} else {
			let bytes = unhex(&case["stdin"]);
			let (reader, mut writer) = io::pipe().unwrap();
			std::thread::spawn(move || {
				let _ = writer.write_all(&bytes);
			});
			std::os::fd::OwnedFd::from(reader).into()
		};
		let mut invocation = Invocation::new(argv, cwd.clone(), omp_vfs::Fs::native());
		invocation.env = env.clone();
		invocation.stdio = [input.into(), out.try_clone().unwrap().into(), err.try_clone().unwrap().into()];
		invocation.commands =
			Some(Box::new(Processes { env, cwd, out: out.try_clone().unwrap(), err: err.try_clone().unwrap() }));
		let status = runtime.block_on(extras::run(invocation));
		let mut read = |file: &mut std::fs::File| {
			let mut bytes = Vec::new();
			file.rewind().unwrap();
			file.read_to_end(&mut bytes).unwrap();
			hex(&bytes)
		};
		let answer = json!({"status": status, "out": read(&mut out), "err": read(&mut err)});
		writeln!(stdout, "{answer}").unwrap();
		stdout.flush().unwrap();
	}
}
