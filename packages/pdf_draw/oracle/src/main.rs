//! `pdf-oracle LONG_SIDE OUT_DIR FILE..` draws every page of each file as upstream's `render_page` does and writes
//! `OUT_DIR/<stem>.<page>.rgb`: width and height as little-endian u32, then the red, green and blue bytes.
//! With `PLAIN=1` in the environment glyphs are not hinted, to tell that apart from other differences.
use hayro::{
	RenderCache, RenderSettings,
	hayro_interpret::{InterpreterSettings, util::TransformExt},
	hayro_syntax::Pdf,
	kurbo::Affine,
	render_into,
	vello_cpu::{Pixmap, RasterizerSettings, RenderContext, Resources, TargetInit, color::palette::css::WHITE},
};
use std::io::Write;

fn main() {
	let args: Vec<String> = std::env::args().collect();
	let side: u32 = args[1].parse().unwrap();
	let plain = std::env::var("PLAIN").is_ok();
	for file in &args[3..] {
		let stem = std::path::Path::new(file).file_stem().unwrap().to_string_lossy().to_string();
		let Ok(pdf) = Pdf::new(std::fs::read(file).unwrap()) else {
			println!("{stem} load");
			continue;
		};
		println!("{stem} pages {}", pdf.pages().len());
		for (i, page) in pdf.pages().iter().enumerate() {
			let (pw, ph) = page.render_dimensions();
			let long = pw.max(ph);
			if !(pw > 0.0 && ph > 0.0 && long.is_finite()) {
				println!("{stem} {} area", i + 1);
				continue;
			}
			let scale = if side == 0 { 1.0 } else { side as f32 / long };
			let width = ((pw * scale).round() as u16).max(1);
			let height = ((ph * scale).round() as u16).max(1);
			let mut settings = RenderSettings::default();
			settings.hinting = !plain;
			let begun = std::time::Instant::now();
			let drawn = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
				let mut ctx = RenderContext::new(width, height);
				let transform = Affine::scale_non_uniform(f64::from(width) / f64::from(pw), f64::from(height) / f64::from(ph)) * page.initial_transform(true).to_kurbo();
				render_into(page, &RenderCache::new(), &InterpreterSettings::default(), &settings, &mut ctx, transform);
				ctx.flush();
				let mut pixmap = Pixmap::new(width, height);
				ctx.render_with(&mut pixmap, &mut Resources::default(), RasterizerSettings { target_init: TargetInit::Clear(WHITE), ..Default::default() });
				pixmap
			}));
			let Ok(pixmap) = drawn else {
				println!("{stem} {} panic", i + 1);
				continue;
			};
			println!("{stem} {} {width}x{height} {} us", i + 1, begun.elapsed().as_micros());
			let mut out = Vec::new();
			out.extend_from_slice(&u32::from(width).to_le_bytes());
			out.extend_from_slice(&u32::from(height).to_le_bytes());
			for p in pixmap.data() {
				out.extend_from_slice(&[p.r, p.g, p.b]);
			}
			let mut f = std::fs::File::create(format!("{}/{stem}.{}.rgb", args[2], i + 1)).unwrap();
			f.write_all(&out).unwrap();
		}
	}
}
