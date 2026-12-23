use std::fmt::Write;

use crate::{gen_text::{Rng, escape}, keys as k};

const NAMES: &[&str] = &[
	"up", "down", "left", "right", "home", "end", "pageUp", "PageDown", "pagedown", "insert", "delete", "clear", "escape", "Esc", "space", "tab", "enter", "return",
	"backspace", "f1", "F2", "f4", "f5", "f9", "f12", "f13", "f0", "a", "b", "c", "f", "m", "Z", "p", "i", "h", "1", "5", "+", "plus", "-", "[", "]", "\\", "/", "_", "@", "é", "xx", "",
];
const MODIFIERS: &[&str] = &["ctrl+", "shift+", "alt+", "super+", "Ctrl + ", "SHIFT+", "+"];
const CODES: &[u32] = &[
	9, 13, 27, 32, 33, 43, 45, 47, 49, 63, 65, 91, 97, 98, 99, 109, 112, 122, 126, 127, 128, 233, 1089, 57344, 57399, 57400, 57403, 57404, 57408, 57409, 57410, 57411, 57412, 57413, 57414,
	57415, 57416, 57417, 57419, 57424, 57426, 57427, 57428, 0, 1, 2, 3, 5, 6, 7, 11, 15, 17, 21, 23, 24, 2147483647, 2147483648, 4294967295, 55296,
];
const FIXED: &[&str] = &[
	"\x1b", "\x1b\x1b", "\x1b\x1bX", "\x1b[Z", "\x1bOM", "\x1b\x1b[Z", "\x1b\x1bOM", "\x1b\x1b\x1b[A", "\x1b[", "\x1bO", "\x1b[27;5;109", "\x1b[27;5~", "\x1b[27;0;97~", "\x1b[1;5D", "\x1b[1;3C",
	"é", "ab", "", "\x1b[[5~", "\x1b[[F", "\x1b[200~", "\x1b[1", "\x1b[1;2:3Q", "\x1b[;5u", "\x1b[97;u", "\x1b[97;;98u", "\x1b[97;;u", "\x1b[97;5;98:99u", "\x1b[97;5;:98:u", "\x1b[97:65:u", "\x1b[97::99:1u",
	"\x1b[27;5;97~\x1b", "\x1b[5:3~", "\x1b[5;2:9~", "\x1bé",
];

fn data(rng: &mut Rng) -> String {
	match rng.below(12) {
		0 => FIXED[rng.below(FIXED.len())].to_owned(),
		1 => ((rng.below(128)) as u8 as char).to_string(),
		2 => format!("\x1b{}", rng.below(128) as u8 as char),
		3 => format!("{}\x1b{}{}", ["", "\x1b"][rng.below(2)], ["O", "[", "[["][rng.below(3)], rng.below(128) as u8 as char),
		4 => format!("\x1b[{}{}", rng.below(30), ["~", "$", "^", "@"][rng.below(4)]),
		5 => format!("\x1b[27;{};{}{}", rng.below(20), CODES[rng.below(CODES.len())], ["~", "", "~"][rng.below(3)]),
		6 => format!("\x1b[{};{}{}~", rng.below(30), [1, 2, 3, 5, 6, 9, 65, 129, 133][rng.below(9)], ["", ":1", ":2", ":3", ":"][rng.below(5)]),
		7 => format!("{}\x1b[1;{}{}{}", ["", "", "\x1b"][rng.below(3)], rng.below(12), ["", ":1", ":3"][rng.below(3)], (b'A' + rng.below(20) as u8) as char),
		_ => {
			let mut out = format!("{}\x1b[{}", ["", "", "", "\x1b"][rng.below(4)], CODES[rng.below(CODES.len())]);
			if rng.below(3) == 0 {
				out.push(':');
				if rng.below(2) == 0 {
					let _ = write!(out, "{}", CODES[rng.below(CODES.len())]);
				}
				if rng.below(2) == 0 {
					let _ = write!(out, ":{}", CODES[rng.below(CODES.len())]);
				}
			}
			if rng.below(4) != 0 {
				let _ = write!(out, ";{}", [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 17, 33, 65, 129, 133, 0][rng.below(16)]);
				if rng.below(4) == 0 {
					let _ = write!(out, ":{}", 1 + rng.below(4));
				}
				if rng.below(5) == 0 {
					let _ = write!(out, ";{}", CODES[rng.below(CODES.len())]);
				}
			}
			out.push('u');
			out
		},
	}
}

fn optional<T: std::fmt::Display>(value: Option<T>) -> String {
	value.map_or("-".to_owned(), |value| value.to_string())
}

/// `data key-legacy key-enhanced kitty id=results..`
pub fn cases(seed: u64, count: usize) -> String {
	let mut rng = Rng(seed);
	let mut out = String::new();
	for _ in 0..count {
		let data = data(&mut rng);
		let bytes = data.as_bytes();
		escape(&data, &mut out);
		let legacy = k::parse_key_inner(bytes, false);
		let enhanced = k::parse_key_inner(bytes, true);
		let _ = write!(out, "\t{}\t{}\t", optional(legacy.as_deref()), optional(enhanced.as_deref()));
		match k::parse_kitty_sequence_bytes(bytes) {
			None => out.push('-'),
			Some(p) => {
				let event = k::optional_kitty_event_type(p.event_type).map(|event| event as u8);
				let _ = write!(out, "{},{},{},{},{}", p.codepoint, optional(p.shifted_key), optional(p.base_layout_key), p.modifier, optional(event));
				// `matches_kitty_sequence` for the key itself and its place on the standard layout.
				for expected in [p.codepoint, p.base_layout_key.unwrap_or(97)] {
					for modifier in [p.modifier & !192, 0, 4] {
						out.push(if k::matches_kitty_sequence_inner(bytes, expected, modifier) { '1' } else { '0' });
					}
				}
			},
		}
		let mut ids: Vec<String> = [legacy, enhanced].into_iter().flatten().map(|key| key.into_owned()).collect();
		for _ in 0..8 {
			let mut id = String::new();
			for _ in 0..rng.below(4) {
				id.push_str(rng.pick(MODIFIERS));
			}
			id.push_str(rng.pick(NAMES));
			ids.push(id);
		}
		for id in ids {
			out.push('\t');
			out.push_str(&id);
			out.push('=');
			for active in [false, true] {
				out.push(if k::matches_key_inner(bytes, &id, active) { '1' } else { '0' });
			}
			out.push(if k::LEGACY_SEQUENCES.get(bytes).is_some_and(|&key| key == id) { '1' } else { '0' });
		}
		out.push('\n');
	}
	out
}
