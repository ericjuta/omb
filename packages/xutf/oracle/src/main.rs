//! Records what the xutf crate answers, for the tests of `omb_xutf`.
//!
//!     cargo run --release -- code_points > ../fixtures/code_points.txt
//!     cargo run --release -- pieces > ../fixtures/pieces.txt
//!     cargo run --release -- soup > ../fixtures/soup.txt
//!     cargo run --release -- texts > ../fixtures/texts.txt
//!     cargo run --release -- bench
//!
//! `../generated_tests.blood` builds the same inputs and must fold them the same way.

use xutf::{LineEnds, Utf8};

/// General categories in the order `GeneralCategory` of `omb_xutf` lists them.
const CATEGORIES: [&str; 30] = [
	"UppercaseLetter", "LowercaseLetter", "TitlecaseLetter", "ModifierLetter", "OtherLetter",
	"NonspacingMark", "SpacingMark", "EnclosingMark",
	"DecimalNumber", "LetterNumber", "OtherNumber",
	"ConnectorPunctuation", "DashPunctuation", "OpenPunctuation", "ClosePunctuation",
	"InitialPunctuation", "FinalPunctuation", "OtherPunctuation",
	"MathSymbol", "CurrencySymbol", "ModifierSymbol", "OtherSymbol",
	"SpaceSeparator", "LineSeparator", "ParagraphSeparator",
	"Control", "Format", "Surrogate", "PrivateUse", "Unassigned",
];

/// What stands before and after each code point.
const CONTEXTS: [(&str, &str); 14] = [
	("", ""),
	("a", "b"),
	("", "\u{fe0f}"),
	("", "\u{fe0e}"),
	("\u{1f469}\u{200d}", ""),
	("\u{915}\u{94d}", ""),
	("\u{915}", "\u{937}"),
	("\u{915}\u{94d}", "\u{937}"),
	("\u{1100}", "\u{1161}"),
	("\u{ac00}", "\u{11a8}"),
	("\u{1f1e6}", "\u{1f1e7}"),
	("\u{600}", "\u{301}"),
	("\u{1f469}", "\u{200d}\u{1f469}"),
	("\u{e01}", "\u{e33}"),
];

/// What stands before and after each code point for normalization.
const NORMAL_CONTEXTS: [(&str, &str); 7] = [
	("", ""),
	("a", "\u{301}"),
	("a\u{301}", "\u{316}"),
	("", "\u{338}"),
	("e\u{327}", ""),
	("\u{1100}", "\u{11a8}"),
	("\u{b47}", "\u{323}\u{302}"),
];

const PIECES: &[&[u8]] = &[
	b"a", b"0", b" ", b"hello ", b"plain printable ASCII that fills more than one vector block",
	b"\r\n", b"\n", b"\r", b"\t", b"\x00", b"\x7f",
	"\u{e9}".as_bytes(), "\u{301}".as_bytes(), "\u{316}".as_bytes(), "e\u{327}\u{301}".as_bytes(),
	"\u{4e2d}\u{6587}\u{5b57}".as_bytes(), "\u{3042}".as_bytes(), "\u{ff21}".as_bytes(),
	"\u{ac00}".as_bytes(), "\u{ac01}".as_bytes(), "\u{1100}".as_bytes(), "\u{1161}".as_bytes(), "\u{11a8}".as_bytes(),
	"\u{1f642}".as_bytes(), "\u{2764}".as_bytes(), "\u{fe0f}".as_bytes(), "\u{fe0e}".as_bytes(), "\u{20e3}".as_bytes(),
	"\u{200d}".as_bytes(), "\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}".as_bytes(), "\u{1f3fd}".as_bytes(),
	"\u{1f1fa}".as_bytes(), "\u{1f1f8}".as_bytes(), "\u{e0067}".as_bytes(), "\u{e007f}".as_bytes(),
	"\u{915}".as_bytes(), "\u{94d}".as_bytes(), "\u{937}".as_bytes(), "\u{93f}".as_bytes(), "\u{600}".as_bytes(),
	"\u{e01}".as_bytes(), "\u{e33}".as_bytes(), "\u{85}".as_bytes(), "\u{a9}".as_bytes(), "\u{2028}".as_bytes(), "\u{10ffff}".as_bytes(),
	b"\x1b[31m", b"\x1b[0m", b"\x1b[38;5;12m", b"\x1b]8;;https://x.y\x07", b"\x1b]0;t\x1b\\", b"\x1bPq\x1b\\", b"\x1b(B", b"\x1bM", b"\x1b",
	b"\x1b[", b"\x1b]", "\u{9b}2J".as_bytes(), "\u{9d}t\u{9c}".as_bytes(), "\u{90}q\u{9c}".as_bytes(), "\u{98}s\u{9c}".as_bytes(),
	b"\x80", b"\xbf", b"\xc0", b"\xc2", b"\xe0\x80", b"\xe4\xb8", b"\xed\xa0\x80", b"\xf0\x9f", b"\xf0\x9f\x99", b"\xf4\x90\x80\x80", b"\xf8", b"\xff",
];

struct Rng(u64);

impl Rng {
	fn below(&mut self, bound: u64) -> u64 {
		self.0 ^= self.0 << 13;
		self.0 ^= self.0 >> 7;
		self.0 ^= self.0 << 17;
		self.0 % bound
	}
}

struct Fold(u64);

impl Fold {
	fn new() -> Self {
		Self(0xcbf2_9ce4_8422_2325)
	}

	fn add(&mut self, value: u64) {
		self.0 = (self.0 ^ value).wrapping_mul(0x0100_0000_01b3);
	}
}

/// Pieces in random order. The first `clean` ones only when no malformed bytes are wanted.
fn soup(rng: &mut Rng) -> Vec<u8> {
	let clean = PIECES.len() as u64 - 12;
	let choices = match rng.below(4) {
		0 => 46,
		1 | 2 => clean,
		_ => PIECES.len() as u64,
	};
	let mut bytes = Vec::new();
	for _ in 0..rng.below(24) {
		bytes.extend_from_slice(PIECES[rng.below(choices) as usize]);
	}
	bytes
}

/// Everything the crate says about `bytes`; `n` varies the questions.
fn answers(bytes: &[u8], n: usize) -> Vec<u64> {
	let mut out = Vec::new();
	let mut put = |value: usize| out.push(value as u64);
	for cluster in xutf::graphemes::<Utf8>(bytes) {
		put(cluster.units.len());
		put(cluster.width);
	}
	put(xutf::width::<Utf8>(bytes));
	put(xutf::width_ansi::<Utf8>(bytes));
	for max in [0, 1, 2, n] {
		let (kept, width) = xutf::truncate_measured::<Utf8>(bytes, max);
		put(kept.len());
		put(width);
	}
	put(xutf::plain_prefix(bytes));
	let mut rest = bytes;
	loop {
		match xutf::decode(rest) {
			Ok(text) => {
				put(text.len());
				break;
			},
			Err(xutf::DecodeError::Invalid { valid_prefix, invalid_sequence, remaining_input }) => {
				put(valid_prefix.len());
				put(invalid_sequence.len());
				rest = remaining_input;
			},
			Err(xutf::DecodeError::Incomplete { valid_prefix, .. }) => {
				put(valid_prefix.len());
				break;
			},
		}
	}
	let text = String::from_utf8_lossy(bytes);
	put(xutf::width_str(&text));
	put(xutf::width_ansi_str(&text));
	put(xutf::transcoded_len::<Utf8, xutf::Utf16>(text.as_bytes()));
	put(xutf::unit_offset::<Utf8, xutf::Utf16>(text.as_bytes(), n));
	put(xutf::unit_offset::<Utf8, xutf::Utf32>(text.as_bytes(), n));
	for line in xutf::lines_str(&text, LineEnds::Lf) {
		put(line.at());
		put(line.at() + line.text().len());
		put(line.at() + line.with_end().len());
	}
	put(usize::from(xutf::is_nfc(&text)));
	fold_text(&mut out, &text);
	out
}

fn fold_text(out: &mut Vec<u64>, text: &str) {
	use xutf::ToUnicodeNormalized as _;
	let mut fold = Fold::new();
	for &byte in text.to_nfc().as_bytes() {
		fold.add(u64::from(byte));
	}
	out.push(fold.0);
}

fn code_points() {
	use xutf::ToUnicodeNormalized as _;
	for first in (0..0x11_0000u32).step_by(0x1000) {
		let (mut cells, mut kinds, mut normal) = (Fold::new(), Fold::new(), Fold::new());
		for cp in first..first + 0x1000 {
			let name = format!("{:?}", xutf::general_category(cp));
			kinds.add(CATEGORIES.iter().position(|&n| n == name).expect("a listed category") as u64);
			kinds.add(u64::from(xutf::script(cp) == xutf::Script::Han));
			normal.add(u64::from(xutf::canonical_combining_class(cp)));
			normal.add(u64::from(xutf::is_nfc_codepoints([cp])));
			let Some(c) = char::from_u32(cp) else { continue };
			cells.add(xutf::width_char(c) as u64);
			for (before, after) in CONTEXTS {
				for cluster in xutf::graphemes::<Utf8>(format!("{before}{c}{after}").as_bytes()) {
					cells.add(cluster.units.len() as u64);
					cells.add(cluster.width as u64);
				}
			}
			for (before, after) in NORMAL_CONTEXTS {
				let text = format!("{before}{c}{after}");
				normal.add(u64::from(xutf::is_nfc(&text)));
				for &byte in text.to_nfc().as_bytes() {
					normal.add(u64::from(byte));
				}
			}
		}
		println!("{:016x} {:016x} {:016x}", cells.0, kinds.0, normal.0);
	}
}

fn hex(bytes: &[u8]) -> String {
	bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Nanoseconds per call on the lines of `../bench.blood`.
fn bench() {
	const PROSE: &str = "    let total = lines.iter().map(|line| width_str(line)).sum::<usize>(); // how wide it is\n";
	const CJK: &str = "状态 café 漢字のテスト、中文段落的宽度测量。한국어 문장도 같은 방법으로 재어 본다 🦀 e\u{301} 👩‍🚀";
	const COLOURED: &str = "\x1b[38;5;12mfn\x1b[0m \x1b[1mwidth_ansi_str\x1b[0m(input: &\x1b[33mstr\x1b[0m) -> usize {";
	fn time(name: &str, text: &str, f: impl Fn(&str) -> usize) {
		let mut best = f64::MAX;
		for _ in 0..20 {
			let start = std::time::Instant::now();
			for _ in 0..100_000 {
				std::hint::black_box(f(std::hint::black_box(text)));
			}
			best = best.min(start.elapsed().as_nanos() as f64 / 100_000.0);
		}
		println!("{name:16} {best:8.1} ns");
	}
	time("width_ascii", PROSE, xutf::width_str);
	time("width_cjk", CJK, xutf::width_str);
	time("width_ansi", COLOURED, xutf::width_ansi_str);
	time("graphemes_ascii", PROSE, |s| xutf::graphemes::<Utf8>(s.as_bytes()).map(|g| g.width).sum());
	time("graphemes_cjk", CJK, |s| xutf::graphemes::<Utf8>(s.as_bytes()).map(|g| g.width).sum());
	time("truncate_ascii", PROSE, |s| xutf::truncate_measured_str(s, 60).1);
	time("utf16_len", CJK, |s| xutf::transcoded_len::<Utf8, xutf::Utf16>(s.as_bytes()));
}

fn main() {
	match std::env::args().nth(1).as_deref() {
		Some("code_points") => code_points(),
		Some("pieces") => PIECES.iter().for_each(|piece| println!("{}", hex(piece))),
		Some("soup") => {
			for seed in 1..=64 {
				let mut rng = Rng(seed);
				let mut fold = Fold::new();
				for _ in 0..500 {
					let bytes = soup(&mut rng);
					let n = rng.below(60) as usize;
					answers(&bytes, n).into_iter().for_each(|value| fold.add(value));
				}
				println!("{:016x}", fold.0);
			}
		},
		Some("texts") => {
			let mut rng = Rng(0x9e37_79b9);
			for _ in 0..400 {
				let bytes = soup(&mut rng);
				let n = rng.below(60) as usize;
				let list: Vec<String> = answers(&bytes, n).iter().map(u64::to_string).collect();
				println!("{}\t{n}\t{}", hex(&bytes), list.join(" "));
			}
		},
		Some("bench") => bench(),
		_ => panic!("bench, code_points, pieces, soup or texts"),
	}
}
