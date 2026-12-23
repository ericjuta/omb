use std::fmt::Write as _;

use crate::{gen_text::{Rng, escape, text}, text as t};

fn u16s(text: &str) -> Vec<u16> {
	text.encode_utf16().collect()
}

fn units(units: &[u16], out: &mut String) {
	// JavaScript never sees trailing NULs (`build_utf16_string`).
	let end = units.iter().rposition(|&unit| unit != 0).map_or(0, |at| at + 1);
	out.push('\t');
	escape(&String::from_utf16(&units[..end]).unwrap(), out);
}

pub fn run(args: &[String]) {
	if let [command, to] = args
		&& command == "syntax"
	{
		return crate::gen_syntax::write(to);
	}
	if let [command, from, to] = args
		&& command == "pixels"
	{
		return crate::gen_sixel::pixels(from, to);
	}
	if let [command, list, to] = args
		&& command == "files"
	{
		return crate::gen_highlight::files(list, to);
	}
	let seed = args.get(1).map_or(1, |n| n.parse().unwrap());
	let count = args.get(2).map_or(1000, |n| n.parse().unwrap());
	let out = match args.first().map(String::as_str) {
		Some("text") => text_cases(seed, count),
		Some("keys") => crate::gen_keys::cases(seed, count),
		Some("sixel") => crate::gen_sixel::cases(seed, count),
		Some("bench") => return crate::bench::run(),
		Some("highlight") => crate::gen_highlight::cases(seed, count),
		Some("languages") => return crate::gen_highlight::languages(),
		Some("licences") => return crate::gen_syntax::licences(),
		Some("vectors") => return crate::gen_vectors::run(),
		_ => panic!("unknown command"),
	};
	print!("{out}");
}

/// `op tab jamo args.. text results..`
fn text_cases(seed: u64, count: usize) -> String {
	let mut rng = Rng(seed);
	let mut out = String::new();
	for index in 0..count {
		let plain = rng.below(8) == 0;
		let line = text(&mut rng, plain);
		let data = u16s(&line);
		let tab = [3, 3, 1, 4, 8][rng.below(5)];
		let jamo = [0, 0, 0, 1, 2, 3][rng.below(6)];
		t::set_hangul_compat_jamo_width_override(jamo);
		let limit = if rng.below(3) == 0 { 80 } else { 14 };
		let small = 1 + rng.below(limit);
		match index % 5 {
			0 => {
				let _ = write!(out, "w\t{tab}\t{jamo}\t\t");
				escape(&line, &mut out);
				let _ = write!(out, "\t{}", t::visible_width_u16(&data, tab));
			},
			1 => {
				let width = if rng.below(20) == 0 { 0 } else { small };
				let _ = write!(out, "r\t{tab}\t{jamo}\t{width}\t");
				escape(&line, &mut out);
				for row in t::wrap_text_with_ansi_impl(&data, width, tab) {
					units(&row, &mut out);
				}
			},
			2 => {
				let width = if rng.below(20) == 0 { 0 } else { small };
				let kind = rng.below(3);
				let pad = rng.below(2) == 0;
				let _ = write!(out, "t\t{tab}\t{jamo}\t{width},{kind},{}\t", u8::from(pad));
				escape(&line, &mut out);
				let ellipsis = match kind {
					0 => t::Ellipsis::Unicode,
					1 => t::Ellipsis::Ascii,
					_ => t::Ellipsis::Omit,
				};
				match t::truncate_to_width_impl(napi::JsString(&data), &data, width, ellipsis, pad, tab) {
					napi::Either::A(_) => out.push_str("\t="),
					napi::Either::B(text) => units(&text, &mut out),
				}
			},
			3 => {
				let start = rng.below(small + 4);
				let strict = rng.below(2) == 0;
				let _ = write!(out, "s\t{tab}\t{jamo}\t{start},{small},{}\t", u8::from(strict));
				escape(&line, &mut out);
				let (slice, width) = t::slice_with_width_impl(&data, start, small, strict, tab);
				let _ = write!(out, "\t{width}");
				units(&slice, &mut out);
			},
			_ => {
				let before = rng.below(16);
				let after = before + rng.below(12);
				let len = rng.below(20);
				let strict = rng.below(2) == 0;
				let _ = write!(out, "e\t{tab}\t{jamo}\t{before},{after},{len},{}\t", u8::from(strict));
				escape(&line, &mut out);
				let (head, head_w, tail, tail_w) = t::extract_segments_impl(&data, before, after, len, strict, tab);
				let _ = write!(out, "\t{head_w}");
				units(&head, &mut out);
				let _ = write!(out, "\t{tail_w}");
				units(&tail, &mut out);
			},
		}
		out.push('\n');
	}
	out
}
