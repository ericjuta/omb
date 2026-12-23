//! Writes `../fixtures/matching.txt`: what the `onig` crate finds.
//!
//!     cargo run --release > ../fixtures/matching.txt
//!
//! A line has tab-separated fields: syntax, encoding (`u` or `a`), options, whether to search (`s`)
//! or match (`m`), start, end, options for that, pattern, text and result. `\xHH` stands for a byte
//! that is not printable ASCII, and `\\` for a backslash. The result is one of
//!
//!     E code message    the pattern is refused
//!     X code message    the search fails
//!     -                 nothing is found
//!     at groups names   groups as `start-end`, or `.` for one that took no part, by commas; then
//!                       each name as `name=1,2`
use std::fmt::Write;

use onig::{EncodedBytes, MatchParam, Regex, RegexOptions, Region, SearchOptions, Syntax};

struct Rng(u64);

impl Rng {
	fn below(&mut self, n: usize) -> usize {
		self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
		let mut z = self.0;
		z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
		z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
		((z ^ (z >> 31)) % n as u64) as usize
	}

	fn pick<'a>(&mut self, from: &[&'a str]) -> &'a str {
		from[self.below(from.len())]
	}
}

fn escape(bytes: &[u8], out: &mut String) {
	for &byte in bytes {
		match byte {
			b'\\' => out.push_str("\\\\"),
			b' '..=b'~' => out.push(byte as char),
			_ => write!(out, "\\x{byte:02x}").unwrap(),
		}
	}
}

const SYNTAXES: [fn() -> &'static Syntax; 7] = [
	|| Syntax::default(),
	|| Syntax::posix_basic(),
	|| Syntax::posix_extended(),
	|| Syntax::emacs(),
	|| Syntax::grep(),
	|| Syntax::perl(),
	|| Syntax::perl_ng(),
];

struct Case<'a> {
	syntax:  usize,
	ascii:   bool,
	options: u32,
	/// Match at `from` instead of searching.
	matches: bool,
	from:    usize,
	to:      usize,
	whole:   bool,
	pattern: &'a [u8],
	text:    &'a [u8],
}

fn run(case: &Case, out: &mut String) {
	let search = if case.whole { SearchOptions::SEARCH_OPTION_WHOLE_STRING } else { SearchOptions::SEARCH_OPTION_NONE };
	write!(
		out,
		"{}\t{}\t{}\t{}\t{}\t{}\t{}\t",
		case.syntax,
		if case.ascii { 'a' } else { 'u' },
		case.options,
		if case.matches { 'm' } else { 's' },
		case.from,
		case.to,
		search.bits()
	)
	.unwrap();
	escape(case.pattern, out);
	out.push('\t');
	escape(case.text, out);
	out.push('\t');
	let options = RegexOptions::from_bits(case.options).unwrap();
	let syntax = SYNTAXES[case.syntax]();
	let compiled = if case.ascii {
		Regex::with_options_and_encoding(EncodedBytes::ascii(case.pattern), options, syntax)
	} else {
		Regex::with_options(std::str::from_utf8(case.pattern).unwrap(), options, syntax)
	};
	let regex = match compiled {
		Ok(regex) => regex,
		Err(error) => {
			write!(out, "E {} ", error.code()).unwrap();
			escape(error.description().as_bytes(), out);
			out.push('\n');
			return;
		},
	};
	let mut region = Region::new();
	let param = MatchParam::default();
	let found = match (case.ascii, case.matches) {
		(true, true) => regex.match_with_param(EncodedBytes::ascii(case.text), case.from, search, Some(&mut region), param),
		(true, false) => regex.search_with_param(EncodedBytes::ascii(case.text), case.from, case.to, search, Some(&mut region), param),
		(false, true) => regex.match_with_param(std::str::from_utf8(case.text).unwrap(), case.from, search, Some(&mut region), param),
		(false, false) => {
			regex.search_with_param(std::str::from_utf8(case.text).unwrap(), case.from, case.to, search, Some(&mut region), param)
		},
	};
	match found {
		Err(error) => write!(out, "X {} {}", error.code(), error.description()).unwrap(),
		Ok(None) => out.push('-'),
		Ok(Some(at)) => {
			write!(out, "{at} ").unwrap();
			assert_eq!(region.len(), regex.captures_len() + 1);
			for group in 0..region.len() {
				if group > 0 {
					out.push(',');
				}
				match region.pos(group) {
					Some((start, end)) => write!(out, "{start}-{end}").unwrap(),
					None => out.push('.'),
				}
			}
			regex.foreach_name(|name, groups| {
				out.push(' ');
				escape(name.as_bytes(), out);
				out.push('=');
				out.push_str(&groups.iter().map(u32::to_string).collect::<Vec<_>>().join(","));
				true
			});
		},
	}
	out.push('\n');
}

/// Patterns for the default syntax, most of a kind that grammars use.
const PATTERNS: &[&str] = &[
	r"e(l+)", r"\b(?:if|else|while)\b", r"(?<foo>h)(?<bar>l+)?(?<bar>o)", r"(?=\{)", r"(?<!\w)\d+(?:\.\d+)?", r"(?i:select)\s+(\*|\w+)",
	r"(?x) a \s # comment", r"(?<q>['\x22]).*?\k<q>", r"[[:alpha:]_][[:alnum:]_]*", r"\p{Lu}\p{Ll}*", r"\p{Word}+", r"\p{foo}", r"\p{Emoji}",
	r"\h{2,}", r"[^\n]*$\n?", r"^\s*$", r"\G.", r"(?m).*", r"(?>a+)b", r"(a|b|ab)*bc", r"(?<p>\((?:[^()]|\g<p>)*\))", r"[a-z&&[^aeiou]]+",
	r"\A\s*", r"\z", r"\Z", r"é", r"[é-ü]+", r"\u00e9", r"\x{1F680}", r"(", r"[a", r"a{2,1}", r"(?<n", r"\k<none>", r"(?<1>a)", r"(?<a-b>x)",
	r"[[:foo:]]", r"*a", r"a**", r"\", r"(?z)", r"(?<=a+)b", r"(?<=a|bc)d", r"\R", r"\X", r"\K", r"a\Kb", r"\O", r"\N+", r"(?~abc)", r"(?(1)a|b)",
	r"(x)?(?(1)y|z)", r"\y\w+\Y", r"(?i)ß", r"(?i)straße", r"(?i)ſ", r"(?W)\w+", r"(*FAIL)", r"a(*SKIP)b|.", r"\x", r"\p{}", r"", r"[z-a]", r"\1", r"(a)\2",
	r"(?<looooooooooooooooooooooooooooooooong>a)\k<nooooooooooooooooooooooooooooooope>", r"\p{ééééééééééééééééééééééééééééééééé}",
];
const TEXTS: &[&str] = &[
	"hello", "if x else y\n", "SELECT * from t", "a # b", "say \"it's\" 'ok'\n", "Été über Straße 12.5 x1", "((a)(b)", "🚀 1F680 é e\u{301}\n", "", "\n", "xy z yz",
	"abab abc bcd ad\r\nabcd", "aaaaab", "foo_bar baz1\n\nqux", "SS ſt ß",
];
/// Pieces of random patterns, for every syntax.
const PIECES: &[&str] = &[
	"a", "b", "ab", "é", "漢", ".", "^", "$", "*", "+", "?", "*?", "|", r"\|", "(", ")", r"\(", r"\)", "(?:", "(?=", "(?!", "(?<=", "(?<!", "(?>", "(?<n>", "(?i)",
	"[ab]", "[^a]", "[]a]", "[[:space:]]", "[é漢]", "{2}", "{1,3}", r"\{2\}", r"\1", r"\2", r"\w", r"\W", r"\d", r"\s", r"\S", r"\b", r"\B", r"\<", r"\>", r"\`", r"\'", " ",
	r"\n", r"\x61", r"\+", r"\?", r"\\", "-", "1", r"\k<n>", r"\A", r"\z",
];
const TEXT_PIECES: &[&str] = &["a", "b", "ab", "aa", "é", "漢", " ", "\n", "1", "-", "|", "(", ")", "{2}", "A", "\\", "+", "\r\n", "🚀"];
/// Bytes that are not UTF-8, for single-byte patterns.
const BYTE_PIECES: &[&[u8]] = &[b"a", b"b", b"ab", b"\xff", b"\xc3", b"\xc3\xa9", b"\x80", b"\0", b" ", b"\n", b"1", b"A"];

fn main() {
	let mut out = String::new();
	let mut rng = Rng(7);
	let case = Case { syntax: 0, ascii: false, options: 0, matches: false, from: 0, to: 0, whole: false, pattern: b"", text: b"" };
	for pattern in PATTERNS {
		for _ in 0..12 {
			let text = rng.pick(TEXTS);
			let options = [0, 256, 256, 1, 2, 4, 8, 16, 32, 257][rng.below(10)];
			let matches = rng.below(5) == 0;
			let mut from = if rng.below(2) == 0 { 0 } else { rng.below(text.len() + 1) };
			while !text.is_char_boundary(from) {
				from -= 1;
			}
			let to = if !matches && rng.below(8) == 0 { 0 } else { text.len() };
			let syntax = [0, 0, 0, 5, 6][rng.below(5)];
			run(&Case { syntax, options, matches, from, to, whole: matches && rng.below(2) == 0, pattern: pattern.as_bytes(), text: text.as_bytes(), ..case }, &mut out);
		}
	}
	for index in 0..2600 {
		let ascii = index % 5 == 0;
		let mut pattern = Vec::new();
		for _ in 0..1 + rng.below(7) {
			pattern.extend_from_slice(rng.pick(PIECES).as_bytes());
		}
		let mut text = Vec::new();
		for _ in 0..rng.below(9) {
			text.extend_from_slice(if ascii { BYTE_PIECES[rng.below(BYTE_PIECES.len())] } else { rng.pick(TEXT_PIECES).as_bytes() });
		}
		let options = [0, 0, 1, 4, 8, 256][rng.below(6)];
		run(&Case { syntax: index % 7, ascii, options, to: text.len(), whole: rng.below(9) == 0, pattern: &pattern, text: &text, ..case }, &mut out);
	}
	print!("{out}");
}
