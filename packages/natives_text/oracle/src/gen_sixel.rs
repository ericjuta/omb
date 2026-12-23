//! Pictures to encode and control strings to decode for `sixel_tests.blood`.
//!
//! `E kind seed width height target_width target_height background same hash`: the picture that
//! `picture` draws, encoded with ties of sorts in their old order. `same` is 1 when upstream's own
//! unstable sorts give the same bytes.
//! `D string width height hash` or `D string ! error`: a control string and its pixels.
use std::{fmt::Write, io::Cursor};

use image::{DynamicImage, ImageFormat, RgbaImage};

use crate::gen_text::{Rng, escape};

pub fn fnv(bytes: &[u8]) -> u64 {
	bytes.iter().fold(0xcbf29ce484222325, |hash, &byte| (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3))
}

/// The same generator as in the test, so that no pixels need to be stored.
fn next(state: &mut u32) -> u32 {
	*state ^= *state << 13;
	*state ^= *state >> 17;
	*state ^= *state << 5;
	*state
}

fn picture(kind: u32, seed: u32, width: u32, height: u32) -> RgbaImage {
	let mut state = seed;
	let base = next(&mut state);
	let mut out = RgbaImage::new(width, height);
	for (x, y, pixel) in out.enumerate_pixels_mut() {
		let color = match kind {
			// Few colors, some of them see-through.
			0 => next(&mut state) & 0x4080_c0c0 | 0x8000_0000,
			// Noise.
			1 => next(&mut state) | 0xff00_0000,
			// Smooth, with holes.
			2 => {
				let (r, g, b) = (x * 255 / width, y * 255 / height, (x + y + base % 64) % 256);
				r | g << 8 | b << 16 | if (x / 4 + y / 4) % 7 == 0 { 0 } else { 0xff00_0000 }
			},
			// Smooth, with any alpha.
			_ => next(&mut state) & 0xff0f_0f0f | (x * 7 % 256) & 0xf0 | ((y * 5 % 256) & 0xf0) << 8,
		};
		pixel.0 = color.to_le_bytes();
	}
	out
}

pub fn cases(seed: u64, count: usize) -> String {
	let mut rng = Rng(seed);
	let mut out = String::new();
	for _ in 0..count {
		let (kind, seed) = (rng.below(4) as u32, rng.below(1 << 30) as u32 + 1);
		let (width, height) = (rng.below(70) as u32 + 1, rng.below(50) as u32 + 1);
		let (tw, th) = if rng.below(3) == 0 { (width, height) } else { (rng.below(90) as u32 + 1, rng.below(60) as u32 + 1) };
		let background = [0, 0xffffff, 0x182c40][rng.below(3)];
		let mut png = Vec::new();
		DynamicImage::ImageRgba8(picture(kind, seed, width, height)).write_to(&mut Cursor::new(&mut png), ImageFormat::Png).unwrap();
		let ours = crate::sixel_stable::encode_image(&png, tw, th, background).unwrap();
		let same = u8::from(crate::sixel::encode_image(&png, tw, th, background).unwrap() == ours);
		writeln!(out, "E\t{kind}\t{seed}\t{width}\t{height}\t{tw}\t{th}\t{background}\t{same}\t{:016x}", fnv(ours.as_bytes())).unwrap();
	}
	for _ in 0..count {
		let text = control_string(&mut rng);
		out.push_str("D\t");
		escape(&text, &mut out);
		out.push('\t');
		match crate::sixel::decode_sixel(text.as_bytes()) {
			Ok(png) => {
				let image = image::load_from_memory(&png).unwrap().into_rgba8();
				writeln!(out, "{}\t{}\t{:016x}", image.width(), image.height(), fnv(image.as_raw())).unwrap();
			},
			Err(error) => writeln!(out, "!\t{error}").unwrap(),
		}
	}
	out
}

fn control_string(rng: &mut Rng) -> String {
	let mut out = String::new();
	out.push_str(["\u{1b}P", "\u{1b}P", "x\u{1b}P", "\u{1b}Q", ""][rng.below(12).min(4).min(rng.below(5))]);
	out.push_str(["", "0;1;0", "9;1", "0;0;8", ";1", "0;2;q"][rng.below(6)]);
	if rng.below(30) != 0 {
		out.push('q');
	}
	for _ in 0..rng.below(40) {
		match rng.below(14) {
			0 => write!(out, "\"1;1;{};{}", rng.below(40), rng.below(40)).unwrap(),
			1 => write!(out, "#{}", rng.below(300)).unwrap(),
			2 => write!(out, "#{};2;{};{};{}", rng.below(20), rng.below(110), rng.below(110), rng.below(110)).unwrap(),
			3 => write!(out, "#{};1;{};{};{}", rng.below(20), rng.below(400), rng.below(110), rng.below(110)).unwrap(),
			4 => out.push('$'),
			5 => out.push('-'),
			6 => write!(out, "!{}{}", rng.below(30), char::from(b'?' + rng.below(64) as u8)).unwrap(),
			7 if rng.below(6) == 0 => out.push_str(["!", "!5", "\"", "\"1", "#", "#1;", "#1;2;3;4;5;6;7", " ", "\n", "\u{18}", "\u{1b}", "!9000~", "\"1;1;9000;1", "!99999999999999999999999~", "z;"][rng.below(15)]),
			_ => out.push(char::from(b'?' + rng.below(64) as u8)),
		}
	}
	if rng.below(10) != 0 {
		out.push_str("\u{1b}\\");
	}
	out
}

/// Write the pixels of an image file: width and height as text, then RGBA.
pub fn pixels(from: &str, to: &str) {
	let image = image::load_from_memory(&std::fs::read(from).unwrap()).unwrap().into_rgba8();
	let mut out = format!("{} {}\n", image.width(), image.height()).into_bytes();
	out.extend_from_slice(image.as_raw());
	std::fs::write(to, out).unwrap();
}
