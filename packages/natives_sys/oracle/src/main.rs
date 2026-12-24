//! Writes `fixtures/natives.txt`: what upstream's own code answers for random input.
//!
//! One case a line, fields between tabs, bytes in hexadecimal:
//! `score <query> <path> <is directory> <score>`, `endpoint <dir> <name> <uid> <room> <endpoint>`,
//! `lines <max> <chunk>,<chunk>.. <line>,<line>.. <how it ended>`, `flame <folded> <svg or ->`.
#![allow(dead_code)]

#[path = "../upstream/crates/natives/src/ipc/endpoint.rs"]
mod endpoint;
#[path = "../upstream/crates/natives/src/prof/flamegraph.rs"]
mod flamegraph;
#[path = "../upstream/crates/natives/src/ipc/lines.rs"]
mod lines;
mod score {
	use std::path::Path;
	include!(concat!(env!("OUT_DIR"), "/score.rs"));
	pub fn of(query: &str, path: &str, is_directory: bool) -> u32 {
		score_fuzzy_path(path, is_directory, &FuzzyQuery::new(query), &mut ScoreScratch::default())
	}
}

struct Random(u64);

impl Random {
	fn next(&mut self, n: usize) -> usize {
		self.0 ^= self.0 << 13;
		self.0 ^= self.0 >> 7;
		self.0 ^= self.0 << 17;
		(self.0 >> 11) as usize % n
	}

	fn text(&mut self, parts: &[&str], most: usize) -> String {
		(0..self.next(most + 1)).map(|_| parts[self.next(parts.len())]).collect()
	}
}

fn hex(bytes: &[u8]) -> String {
	bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	// Upstream's code must never see the home of whoever runs this.
	let scratch = std::env::var("ORACLE_SCRATCH").unwrap_or_default();
	if scratch.is_empty() || std::env::var("HOME") != Ok(scratch) {
		eprintln!("start this with a scratch directory as HOME, as the README says");
		std::process::exit(1);
	}
	let mut r = Random(0x9e37_79b9_7f4a_7c15);
	let names = [
		"a", "b", "s", "S", "C", "/", "/", "_", "-", ".", " ", "src", "Test", "main", ".ts", "É", "é", "İ", "ß", "Σ", "ΑΣ", "日", "\u{3000}", "\\",
	];
	for _ in 0..4000 {
		let (query, path) = (r.text(&names, 5), format!("{}{}", r.text(&names, 9), names[r.next(5)]));
		let path = path.trim_matches('/').replace("//", "/");
		if path.is_empty() || path.contains("//") {
			continue;
		}
		let dir = r.next(2) == 1;
		println!("score\t{}\t{}\t{}\t{}", hex(query.as_bytes()), hex(path.as_bytes()), u8::from(dir), score::of(&query, &path, dir));
	}
	for _ in 0..500 {
		let dir = endpoint::resolve_dir(&format!("/{}", r.text(&["a", "bc", "/", "/..", "/./", "a longer part ", "é", "x"], 40)));
		let (name, uid, room) = (r.text(&names, 8), r.next(3) as u32 * 500, [104, 108][r.next(2)]);
		println!("endpoint\t{}\t{}\t{uid}\t{room}\t{}", hex(dir.as_bytes()), hex(name.as_bytes()), hex(endpoint::unix_endpoint(&dir, &name, uid, room).as_bytes()));
	}
	for _ in 0..1500 {
		let max = 1 + r.next(12);
		let mut reader = lines::LineReader::new(max);
		let (mut chunks, mut out, mut end) = (Vec::new(), Vec::new(), "more");
		let mut take = |(batch, outcome): (Option<lines::LineBatch>, Result<(), lines::FrameTooLarge>)| {
			if let Some(batch) = batch {
				out.extend(batch.spans.iter().map(|&span| hex(String::from_utf8_lossy(batch.line(span)).as_bytes())));
			}
			outcome.is_err()
		};
		for _ in 0..1 + r.next(5) {
			let chunk: Vec<u8> = (0..1 + r.next(9)).map(|_| b"abc\n\n\r\xc3\xa9\xff"[r.next(9)]).collect();
			chunks.push(hex(&chunk));
			reader.spare().extend_from_slice(&chunk);
			if take(reader.take()) {
				end = "long";
				break;
			}
		}
		if end == "more" && take(reader.finish()) {
			end = "long";
		}
		println!("lines\t{max}\t{}\t{}\t{end}", chunks.join(","), out.join(","));
	}
	for _ in 0..150 {
		let folded: String = (0..1 + r.next(6))
			.map(|_| {
				let stack: Vec<_> = (0..1 + r.next(3)).map(|_| ["parse", "a<b>&\"'", "é日本語 long name of a frame", "x", "grep\u{1}", "walk dir"][r.next(6)]).collect();
				format!("{} {}\n", stack.join(";"), [r.next(5), r.next(100_000), r.next(3_000_000_000)][r.next(3)])
			})
			.collect();
		println!("flame\t{}\t{}", hex(folded.as_bytes()), flamegraph::generate(&folded).map_or("-".to_owned(), |svg| hex(svg.as_bytes())));
	}
}
