//! Runs upstream's own `crates/natives/src/transcripts.rs` on random transcripts and writes down what it answers.
//!
//! `transcripts-oracle SEED SETS` prints a line of JSON for each set of transcripts: its files, and queries with their
//! answers. `transcripts-oracle time FILE` measures the scans of one file. A byte that is not UTF-8 is the character `U+F800` plus the byte.

mod generate;
mod rng;
mod task;
#[path = "../upstream/crates/natives/src/transcripts.rs"]
mod transcripts;

mod utils {
	pub const fn clamp_u32(value: u64) -> u32 { if value > u32::MAX as u64 { u32::MAX } else { value as u32 } }
}

use std::io::Write;

use napi::Env;
use rng::Rng;
use serde_json::{Value, json};
use transcripts::*;

const ZONE: &str = "America/New_York";
const PATTERNS: &[&str] = &[
	"sed", "error", "Error|TODO", "^sed", "ok$", "\\bsame (\\w+)", "(\\w+) \\1", "(?<=/usr/bin/)sed", "foo(", "fail)", "{x}", "漢.", ".", "", "\\s+", "x{3,}", "é|🦀",
	"[", "a+b", "the.+ok", "\\p{Han}+", "(?i)README", "x$", "\\d", "zzz", "^", "grep me", "\\n", "(?s)the.*",
];
const SOURCES: [TranscriptSource; 5] =
	[TranscriptSource::User, TranscriptSource::Assistant, TranscriptSource::Thinking, TranscriptSource::Args, TranscriptSource::Result];
const KINDS: [TranscriptRecordKind; 5] = [
	TranscriptRecordKind::User,
	TranscriptRecordKind::Assistant,
	TranscriptRecordKind::Thinking,
	TranscriptRecordKind::Call,
	TranscriptRecordKind::Result,
];
const NAMES: [&str; 5] = ["user", "assistant", "thinking", "args", "result"];
const KIND_NAMES: [&str; 5] = ["user", "assistant", "thinking", "call", "result"];
const TOOLS: &[&str] = &["bash", "read", "grep", "漢"];

fn shown(bytes: &[u8]) -> String {
	let mut out = String::new();
	for chunk in bytes.utf8_chunks() {
		out.push_str(chunk.valid());
		out.extend(chunk.invalid().iter().map(|&byte| char::from_u32(0xF800 + u32::from(byte)).unwrap()));
	}
	out
}

fn answer(result: Result<Value, String>) -> Value {
	match result {
		Ok(value) => value,
		Err(error) => json!({ "error": error }),
	}
}

fn some_time(rng: &mut Rng) -> Option<f64> {
	rng.once_in(8).then(|| rng.pick(&[1717236060500.0, 1717236060500.9, 1717236000000.0, 1710054000000.0, 0.0, -1.0, 1.7e12, f64::INFINITY]))
}

fn some_tools(rng: &mut Rng) -> Option<Vec<String>> {
	rng.once_in(3).then(|| (0..rng.below(3)).map(|_| rng.pick(TOOLS).to_owned()).collect())
}

fn number(value: Option<f64>) -> Value {
	match value {
		Some(value) if value.is_infinite() => json!("inf"),
		Some(value) => json!(value),
		None => Value::Null,
	}
}

struct Common {
	since:       Option<f64>,
	until:       Option<f64>,
	ignore_case: bool,
	dot_all:     bool,
	limit:       u32,
}

impl Common {
	fn new(rng: &mut Rng) -> Self {
		Self {
			since:       some_time(rng),
			until:       some_time(rng),
			ignore_case: rng.once_in(4),
			dot_all:     rng.once_in(4),
			limit:       rng.pick(&[1, 2, 3, 5, 100, 100]),
		}
	}

	fn flags(&self) -> Option<TranscriptRegexFlags> {
		Some(TranscriptRegexFlags { ignore_case: Some(self.ignore_case), dot_all: Some(self.dot_all) })
	}

	fn put(&self, query: &mut Value) {
		query["since"] = number(self.since);
		query["until"] = number(self.until);
		query["ignoreCase"] = json!(self.ignore_case);
		query["dotAll"] = json!(self.dot_all);
		query["limit"] = json!(self.limit);
	}
}

fn filter(rng: &mut Rng) -> (TranscriptCallFilter, Value) {
	let tools = some_tools(rng);
	let args = rng.once_in(3).then(|| rng.pick(PATTERNS).to_owned());
	let result = rng.once_in(4).then(|| rng.pick(PATTERNS).to_owned());
	let error = rng.once_in(5).then(|| rng.once_in(2));
	let shown = json!({ "tools": tools, "args": args, "result": result, "error": error });
	(TranscriptCallFilter { tools, args, result, error }, shown)
}

fn headers(headers: Vec<TranscriptHeader>) -> Value {
	headers.into_iter().map(|h| json!([h.file, h.id, h.cwd])).collect()
}

/// One query, with its answer in `want`.
fn query(rng: &mut Rng, files: &dyn Fn() -> Vec<TranscriptFile>) -> Value {
	let env = Env;
	let common = Common::new(rng);
	let mut query;
	let want = match rng.below(5) {
		0 | 1 => {
			let (filter, shown) = filter(rng);
			query = json!({ "op": "calls", "filter": shown });
			transcript_calls(&env, TranscriptCallsOptions {
				files: files(),
				since: common.since,
				until: common.until,
				filter,
				flags: common.flags(),
				limit: common.limit,
				signal: None,
			})
			.map(|found| {
				let calls: Value = found
					.0
					.calls
					.into_iter()
					.map(|c| {
						json!([
							c.file, c.entry, c.at, c.call_id, c.tool, c.args, c.result, c.result_chars, c.is_error, c.reasoning, c.model, c.version
						])
					})
					.collect();
				json!([calls, headers(found.0.headers)])
			})
		},
		2 => {
			let pattern = rng.pick(PATTERNS).to_owned();
			let picked: Vec<usize> = (0..5).filter(|_| !rng.once_in(3)).collect();
			let tools = some_tools(rng);
			query = json!({
				"op": "grep", "pattern": pattern, "tools": tools, "sources": picked.iter().map(|&i| NAMES[i]).collect::<Vec<_>>(),
			});
			transcript_grep(&env, TranscriptGrepOptions {
				files: files(),
				since: common.since,
				until: common.until,
				pattern,
				flags: common.flags(),
				sources: picked.iter().map(|&i| SOURCES[i]).collect(),
				tools,
				limit: common.limit,
				signal: None,
			})
			.map(|found| {
				let hits: Value = found
					.0
					.hits
					.into_iter()
					.map(|h| {
						let source = NAMES[SOURCES.iter().position(|&s| s == h.source).unwrap()];
						json!([h.file, h.entry, h.at, source, h.tool, h.call_id, h.text, h.matched])
					})
					.collect();
				json!([hits, headers(found.0.headers)])
			})
		},
		3 => {
			let (filter, shown) = filter(rng);
			let (name, by) = rng.pick(&[
				("tool", TranscriptStatsKey::Tool),
				("model", TranscriptStatsKey::Model),
				("version", TranscriptStatsKey::Version),
				("day", TranscriptStatsKey::Day),
				("day", TranscriptStatsKey::Day),
				("none", TranscriptStatsKey::PerTranscript),
			]);
			query = json!({ "op": "stats", "filter": shown, "by": name, "tz": ZONE });
			transcript_stats(&env, TranscriptStatsOptions {
				files: files(),
				since: common.since,
				until: common.until,
				filter,
				flags: common.flags(),
				by,
				signal: None,
			})
			.map(|found| {
				// Upstream takes them out of a hash map, in no order.
				let mut stats = found.0.stats;
				stats.sort_by(|a, b| (a.file, &a.key).cmp(&(b.file, &b.key)));
				let stats: Value = stats.into_iter().map(|s| json!([s.file, s.key, s.calls, s.errors])).collect();
				json!([stats, headers(found.0.headers)])
			})
		},
		_ => {
			let files = files();
			let file = rng.below(files.len());
			let picked: Option<Vec<usize>> = rng.once_in(2).then(|| (0..5).filter(|_| rng.once_in(2)).collect());
			query = json!({ "op": "messages", "file": file, "kinds": picked.as_ref().map(|p| p.iter().map(|&i| KIND_NAMES[i]).collect::<Vec<_>>()) });
			transcript_messages(TranscriptMessagesOptions {
				path:   files[file].path.clone(),
				kinds:  picked.map(|p| p.iter().map(|&i| KINDS[i]).collect()),
				since:  common.since,
				until:  common.until,
				limit:  common.limit,
				signal: None,
			})
			.and_then(|promise| promise.0)
			.map(|records| {
				records
					.into_iter()
					.map(|r| {
						let kind = KIND_NAMES[KINDS.iter().position(|&k| k == r.kind).unwrap()];
						json!([r.entry, r.at, kind, r.text, r.tool, r.call_id, r.args, r.is_error])
					})
					.collect()
			})
		},
	};
	common.put(&mut query);
	query["want"] = answer(want.map_err(|error| error.0));
	query
}

/// How long each scan of one file takes.
fn time(path: &str) {
	let files = || vec![TranscriptFile { path: path.to_owned(), newest: 0.0 }];
	let env = Env;
	for name in ["calls", "calls", "grep", "messages"] {
		let from = std::time::Instant::now();
		let found = match name {
			"calls" => {
				let filter = TranscriptCallFilter { tools: None, args: None, result: None, error: None };
				let options = TranscriptCallsOptions { files: files(), since: None, until: None, filter, flags: None, limit: 100, signal: None };
				transcript_calls(&env, options).unwrap().0.calls.len()
			},
			"grep" => {
				let (pattern, sources) = ("zz+y".to_owned(), SOURCES.to_vec());
				let options =
					TranscriptGrepOptions { files: files(), since: None, until: None, pattern, flags: None, sources, tools: None, limit: 100, signal: None };
				transcript_grep(&env, options).unwrap().0.hits.len()
			},
			_ => {
				let options = TranscriptMessagesOptions { path: path.to_owned(), kinds: None, since: None, until: None, limit: 100, signal: None };
				transcript_messages(options).unwrap().0.unwrap().len()
			},
		};
		println!("{name}: {} ms, {found}", from.elapsed().as_millis());
	}
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	// The scans read nothing in a home. Should that change, it must not be a user's.
	let home = std::path::PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
	assert!(home.is_absolute() && home.join(".oracle-scratch").is_file(), "HOME is no scratch directory with a file `.oracle-scratch`");
	let mut arguments = std::env::args().skip(1).peekable();
	if arguments.next_if(|first| first == "time").is_some() {
		return time(&arguments.next().expect("a file"));
	}
	let mut next = || arguments.next().and_then(|n| n.parse::<u64>().ok()).expect("usage: transcripts-oracle SEED SETS");
	let (seed, sets) = (next(), next());
	// SAFETY: nothing else runs yet.
	unsafe { std::env::set_var("TZ", ZONE) };
	std::panic::set_hook(Box::new(|_| {}));
	let folder = std::env::temp_dir().join(format!("transcripts-oracle-{}", std::process::id()));
	std::fs::create_dir_all(&folder).unwrap();
	let mut out = std::io::BufWriter::new(std::io::stdout().lock());
	let cpus = std::thread::available_parallelism().map_or(1, std::num::NonZero::get);
	writeln!(out, "{}", json!({ "batch": cpus * 2 })).unwrap();
	let mut rng = Rng::new(seed);
	for _ in 0..sets {
		let files: Vec<generate::File> = (0..1 + rng.below(4)).map(|number| generate::file(&mut rng, number)).collect();
		for (i, file) in files.iter().enumerate() {
			std::fs::write(folder.join(format!("{i}.jsonl")), &file.bytes).unwrap();
		}
		// One more than there are, now and then: it cannot be read.
		let absent = usize::from(rng.once_in(10));
		let listed = || -> Vec<TranscriptFile> {
			(0..files.len() + absent)
				.map(|i| TranscriptFile {
					path:   folder.join(if i < files.len() { format!("{i}.jsonl") } else { "absent.jsonl".to_owned() }).to_str().unwrap().to_owned(),
					newest: files.get(i).map_or(1e13, |file| file.newest),
				})
				.collect()
		};
		let mut queries: Vec<Value> = (0..4).map(|_| query(&mut rng, &listed)).collect();
		for query in &mut queries {
			if let Some(error) = query["want"].get("error").and_then(Value::as_str) {
				let error = error.replace(folder.to_str().unwrap(), "@");
				query["want"]["error"] = json!(error);
			}
		}
		let shown: Vec<Value> = files.iter().map(|file| json!([file.newest, shown(&file.bytes)])).collect();
		writeln!(out, "{}", json!({ "files": shown, "absent": absent == 1, "queries": queries })).unwrap();
	}
	out.flush().unwrap();
	std::fs::remove_dir_all(&folder).unwrap();
}
