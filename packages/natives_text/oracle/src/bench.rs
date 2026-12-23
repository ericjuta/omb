//! Times upstream on the inputs of `packages/natives_text/bench.blood`, in ns for each call.
use std::{hint::black_box, time::Instant};

use crate::{keys, text as t};

const STYLED: &str = "\u{1b}[38;5;196m\u{1b}[1merror\u{1b}[22m\u{1b}[39m: cannot find \u{1b}[4msrc/index.ts\u{1b}[24m in \u{1b}[2m/home/user/project/packages/tui\u{1b}[22m, 3 candidates were skipped";
const PLAIN: &str = "The quick brown fox jumps over the lazy dog and runs along the river until the sun goes down behind the hills. ";
const MIXED: &str = "Résumé: 冒号后面的这段中文本身不含半角空格，用来测试终端换行 🙂👍🏽 — naïve café “quoted” text, 안녕하세요 반갑습니다. ";

fn time<R>(name: &str, mut work: impl FnMut() -> R) {
	let mut best = f64::INFINITY;
	for _ in 0..20 {
		let start = Instant::now();
		for _ in 0..2000 {
			black_box(work());
		}
		best = best.min(start.elapsed().as_nanos() as f64 / 2000.0);
	}
	println!("{name}\t{best:.0}");
}

pub fn run() {
	let u16s = |text: &str| text.encode_utf16().collect::<Vec<u16>>();
	let (styled, plain, mixed) = (u16s(STYLED), u16s(&PLAIN.repeat(9)), u16s(&MIXED.repeat(5)));
	let one = u16s(MIXED);
	time("width_styled", || t::visible_width_u16(&styled, 3));
	time("width_plain_1k", || t::visible_width_u16(&plain, 3));
	time("width_mixed_1k", || t::visible_width_u16(&mixed, 3));
	time("wrap_styled", || t::wrap_text_with_ansi_impl(&styled, 80, 3));
	time("wrap_plain_1k", || t::wrap_text_with_ansi_impl(&plain, 80, 3));
	time("wrap_mixed_1k", || t::wrap_text_with_ansi_impl(&mixed, 80, 3));
	time("truncate_styled", || t::truncate_to_width_impl(napi::JsString(&styled), &styled, 60, t::Ellipsis::Unicode, false, 3).is_a());
	time("truncate_mixed", || t::truncate_to_width_impl(napi::JsString(&one), &one, 60, t::Ellipsis::Unicode, false, 3).is_a());
	time("slice_styled", || t::slice_with_width_impl(&styled, 10, 40, false, 3));
	time("segments_styled", || t::extract_segments_impl(&styled, 20, 40, 30, true, 3));
	for (name, text) in crate::highlight::WARM_SNIPPETS {
		if let "ts" | "rust" | "markdown" = *name {
			let mut best = f64::INFINITY;
			for _ in 0..60 {
				let start = Instant::now();
				black_box(crate::gen_highlight::highlight(text, name));
				best = best.min(start.elapsed().as_nanos() as f64);
			}
			println!("highlight_{name}\t{best:.0}");
		}
	}
	time("parse_key", || {
		["a", "\u{1b}[A", "\u{1b}[97;5u", "\u{1b}[1;3C", "\r"].iter().filter_map(|data| keys::parse_key_inner(data.as_bytes(), true)).map(|key| key.len()).sum::<usize>()
	});
}
