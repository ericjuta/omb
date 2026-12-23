//! Generated terminal text.
pub struct Rng(pub u64);

impl Rng {
	pub fn next(&mut self) -> u64 {
		self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
		let mut z = self.0;
		z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
		z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
		z ^ (z >> 31)
	}

	pub fn below(&mut self, n: usize) -> usize {
		(self.next() % n as u64) as usize
	}

	pub fn pick<'a, T: ?Sized>(&mut self, items: &[&'a T]) -> &'a T {
		items[self.below(items.len())]
	}
}

const ESCAPES: &[&str] = &[
	"\x1b[31m", "\x1b[0m", "\x1b[m", "\x1b[1;4m", "\x1b[4:3m", "\x1b[4:0m", "\x1b[24m", "\x1b[38;5;196m", "\x1b[48;2;1;2;3m",
	"\x1b[38:2::10:20:30m", "\x1b[48:5:17m", "\x1b[58;5;3m", "\x1b[7m", "\x1b[27m", "\x1b[9m", "\x1b[29m", "\x1b[39m", "\x1b[49m",
	"\x1b[21m", "\x1b[22m", "\x1b[2;3;5;8m", "\x1b[23;25;28m", "\x1b[91;102m", "\x1b[38;7;1m", "\x1b[;;31;m", "\x1b[38:2:1:2:3m",
	"\x1b[38;2;300;4294967299;12m", "\x1b[4:9m", "\x1b[38:9:1m", "\x1b[1:2:3:4:5:6:7m", "\x1b[?25l", "\x1b[2;3H", "\x1b7", "\x1b8", "\x1b=",
	"\x1b(B", "\x1b#8", "\x1b]0;title\x07", "\x1b]8;;https://example.com\x07", "\x1b]8;id=1;http://a.b/é\x1b\\", "\x1b]8;;\x07",
	"\x1b]8;;\x1b\\", "\x1b_pi:c\x07", "\x1bPq#0\x1b\\", "\x1b^pm\x1b\\", "\x1bXsos\x07", "\x1b]66;s=2;Hi\x1b\\", "\x1b]66;w=5;Hi\x07",
	"\x1b]66;s=3:w=4;X\x1b\\", "\x1b]66;;a\t界\x1b\\", "\x1b]66;s=2;e\u{301}界b\x07", "\x1b]66;s=9:w=0:x=1;ab  c\x07", "\x1b]66;s=2\x07", "\x1b]66;s=2;   \x07",
	"\x1b]66;n=1:d=2:w=2;half\x07",
	// Cut off, or not an escape at all.
	"\x1b", "\x1b[", "\x1b[12;", "\x1b]8;;x", "\x1bP", "\x1b\x01", "\x1b\x1b[A", "\x1b\u{e9}", "\x1b[3é1m", "\x1b(", "\x1b]66;s=2;Hi",
];

const CLUSTERS: &[&str] = &[
	"界", "漢字", "、", "。", "「", "」", "ー", "ょ", "（", "）", "，", "〜", "한글", "안녕", "\u{1112}\u{1161}\u{11ab}", "\u{3141}", "\u{3164}", "\u{3131}\u{301}",
	"\u{ff76}\u{ff9e}", "e\u{301}", "a\u{300}\u{301}", "\u{301}", "\u{200d}", "\u{200b}", "\u{feff}", "\u{2060}", "\u{a0}", "\u{2007}", "\u{202f}", "\u{ad}",
	"🙂", "👍🏽", "👨\u{200d}👩\u{200d}👧\u{200d}👦", "🏳\u{fe0f}\u{200d}🌈", "🇺🇸", "🇺", "🇫🇷🇩🇪", "⚠\u{fe0f}", "⚠", "✅\u{fe0e}", "✅", "0\u{fe0f}\u{20e3}", "#\u{fe0f}",
	"❤\u{fe0f}\u{fe0f}", "©\u{fe0f}", "क्ष", "क\u{94d}\u{200d}ष", "กำ", "ຳ", "a\u{e33}", "\u{600}1", "\u{600}", "\u{1f3fb}", "é", "ñ", "ﬁ", "─│┌", "→", "…", "“”", "‘",
	"\u{fffd}", "\u{10ffff}", "\u{e000}", "\u{85}", "\u{9b}31m", "\u{2028}", "𝄞", "𠀀", "\u{1f1e6}\u{301}", "🫩", "\u{16d63}\u{16d67}", "\u{113c9}", "\u{0}", "\u{7f}", "\r\n", "\r", "\u{b}",
];

const WORDS: &[&str] = &["the", "error", "src/index.ts", "a", "TypeScript", "https://example.com/very/long/path", "x", "(foo)", "[bar]", "1,000", "b", "Lorem", "ipsum", "wrap_text_with_ansi", "--flag=1"];

/// One line-ish piece of text. `plain` keeps to ASCII without escapes.
pub fn text(rng: &mut Rng, plain: bool) -> String {
	let mut out = String::new();
	let limit = if rng.below(6) == 0 { 40 } else { 12 };
	let pieces = 1 + rng.below(limit);
	for _ in 0..pieces {
		match rng.below(if plain { 8 } else { 20 }) {
			0..=3 => out.push_str(rng.pick(WORDS)),
			4..=5 => out.push(' '),
			6 => out.push_str(rng.pick(&["  ", "\t", "\n", "    ", " \n ", "\n\n"])),
			7 => {
				for _ in 0..rng.below(20) {
					out.push((0x20 + rng.below(0x5f)) as u8 as char);
				}
			},
			8..=12 => out.push_str(rng.pick(ESCAPES)),
			13..=17 => out.push_str(rng.pick(CLUSTERS)),
			18 => {
				// Any scalar value.
				loop {
					let limit = if rng.below(2) == 0 { 0x11_0000 } else { 0x3_2000 };
					if let Some(c) = char::from_u32(rng.below(limit) as u32) {
						out.push(c);
						break;
					}
				}
			},
			_ => out.push(char::from_u32(rng.below(0x20) as u32).unwrap()),
		}
	}
	out
}

/// `text` on one tab-separated field.
pub fn escape(text: &str, out: &mut String) {
	for c in text.chars() {
		match c {
			'\\' => out.push_str("\\\\"),
			'\0'..='\x1f' | '\x7f' => out.push_str(&format!("\\{:02x}", c as u32)),
			_ => out.push(c),
		}
	}
}
