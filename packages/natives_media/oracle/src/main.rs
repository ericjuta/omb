//! `media-oracle draw CASES FONTS OUT` draws every case with resvg and writes the premultiplied pixels, gzipped.
//! `media-oracle time SVG FONTS WIDTH HEIGHT SCALE ROUNDS` measures one picture as upstream's `rasterizeSvg` draws it.
//! `media-oracle shape FONT TEXTS` shapes each line of TEXTS with harfrust, as usvg does. A line is `ltr` or `rtl`, then
//! `kern`, `nokern` or `smcp`, then the text; the answer is the line and `glyph:cluster:advance:dx:dy` for each glyph.
//! `media-oracle errors FILE` answers each line of FILE, read as an SVG file, with upstream's error or `ok`.
//! `media-oracle system SVG OUT` draws one picture with the fonts of this machine as PNG.
//! `media-oracle fonts` lists the fonts and generic families that fontdb finds on this machine.
//!
//! CASES: blocks of a line `=== NAME WIDTH HEIGHT SCALE` and the SVG text below it. FONTS: a directory of font files.
//! OUT: for each case its width and height as u32 LE and the pixels; 0 0 for one that is refused.
use std::{fs, io::Write, sync::Arc, time::Instant};

use resvg::{tiny_skia, usvg};
use usvg::fontdb::Database;

fn fonts(dir: &str) -> Arc<Database> {
	let mut files: Vec<_> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().path()).collect();
	files.retain(|p| p.extension().is_some_and(|e| e == "ttf" || e == "otf"));
	files.sort();
	let mut db = Database::new();
	for f in files {
		db.load_font_data(fs::read(f).unwrap());
	}
	db.set_serif_family("DejaVu Sans");
	db.set_sans_serif_family("DejaVu Sans");
	db.set_monospace_family("DejaVu Sans Mono");
	Arc::new(db)
}

/// As `rasterize_svg_sync` of upstream's crates/natives/src/svg.rs.
fn draw(input: &[u8], db: &Arc<Database>, max_w: u32, max_h: u32, scale: f64) -> Option<tiny_skia::Pixmap> {
	let mut options = usvg::Options { fontdb: Arc::clone(db), ..usvg::Options::default() };
	options.image_href_resolver.resolve_string = Box::new(|_, _| None);
	let tree = usvg::Tree::from_data(input, &options).ok()?;
	let source = tree.size();
	let fit = (max_w as f32 / source.width()).min(max_h as f32 / source.height()).min(scale as f32);
	let width = (source.width() * fit).ceil().max(1.0) as u32;
	let height = (source.height() * fit).ceil().max(1.0) as u32;
	let mut pixmap = tiny_skia::Pixmap::new(width, height)?;
	resvg::render(&tree, tiny_skia::Transform::from_scale(fit, fit), &mut pixmap.as_mut());
	Some(pixmap)
}

fn main() {
	let args: Vec<String> = std::env::args().collect();
	match args[1].as_str() {
		"draw" => {
			let text = fs::read_to_string(&args[2]).unwrap();
			let db = fonts(&args[3]);
			let mut out = flate2::write::GzEncoder::new(fs::File::create(&args[4]).unwrap(), flate2::Compression::best());
			let mut count = 0;
			for block in text.split("\n=== ").skip(1) {
				let (head, svg) = block.split_once('\n').unwrap();
				let h: Vec<&str> = head.split(' ').collect();
				let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| draw(svg.as_bytes(), &db, h[1].parse().unwrap(), h[2].parse().unwrap(), h[3].parse().unwrap()))).ok().flatten();
				let (w, t, data) = made.map_or((0, 0, vec![]), |p| (p.width(), p.height(), p.data().to_vec()));
				if w == 0 || data.iter().all(|b| *b == 0) {
					eprintln!("{}: {}", h[0], if w == 0 { "refused" } else { "empty" });
				}
				out.write_all(&w.to_le_bytes()).unwrap();
				out.write_all(&t.to_le_bytes()).unwrap();
				out.write_all(&data).unwrap();
				count += 1;
			}
			out.finish().unwrap();
			eprintln!("{count} cases");
		},
		"time" => {
			let svg = fs::read(&args[2]).unwrap();
			let db = fonts(&args[3]);
			let n: u32 = args[7].parse().unwrap();
			let (mut drawn, mut whole) = (std::time::Duration::MAX, std::time::Duration::MAX);
			for _ in 0..n {
				let start = Instant::now();
				let p = draw(&svg, &db, args[4].parse().unwrap(), args[5].parse().unwrap(), args[6].parse().unwrap()).unwrap();
				drawn = drawn.min(start.elapsed());
				std::hint::black_box(p.encode_png().unwrap());
				whole = whole.min(start.elapsed());
			}
			println!("least of {n}: drawn {drawn:?}, with png {whole:?}");
		},
		"shape" => {
			use harfrust::{Buffer, Direction, Feature, ShapeOptions, ShaperFont, Tag};
			let font = skrifa::Font::new(fs::read(&args[2]).unwrap(), 0).unwrap();
			let shaper = ShaperFont::new(&font);
			for line in fs::read_to_string(&args[3]).unwrap().lines() {
				let parts: Vec<&str> = line.splitn(3, ' ').collect();
				let features = match parts[1] {
					"nokern" => vec![Feature::new(Tag::new(b"kern"), 0, ..)],
					"smcp" => vec![Feature::new(Tag::new(b"smcp"), 1, ..)],
					_ => vec![],
				};
				let mut buffer = Buffer::new();
				buffer.push_str(parts[2]);
				buffer.set_direction(if parts[0] == "rtl" { Direction::RightToLeft } else { Direction::LeftToRight });
				buffer.guess_segment_properties();
				harfrust::shape(&shaper, &mut buffer, ShapeOptions::new().features(&features)).unwrap();
				let glyphs: Vec<String> = (0..buffer.len())
					.map(|i| {
						let (g, p) = (buffer.glyph_infos()[i], buffer.glyph_positions()[i]);
						format!("{}:{}:{}:{}:{}", g.glyph_id, g.cluster, p.x_advance, p.x_offset, p.y_offset)
					})
					.collect();
				println!("{line}\n{}", glyphs.join(" "));
			}
		},
		"errors" => {
			for line in fs::read_to_string(&args[2]).unwrap().lines() {
				let made = usvg::Tree::from_data(line.as_bytes(), &usvg::Options::default());
				println!("{line}\n{}", made.map_or_else(|e| e.to_string(), |_| "ok".to_string()));
			}
		},
		"system" => {
			let mut db = Database::new();
			db.load_system_fonts();
			let p = draw(&fs::read(&args[2]).unwrap(), &Arc::new(db), 4000, 4000, 1.0).unwrap();
			p.save_png(&args[3]).unwrap();
		},
		"fonts" => {
			let mut db = Database::new();
			db.load_system_fonts();
			use usvg::fontdb::{Family, Source};
			for f in [Family::Serif, Family::SansSerif, Family::Cursive, Family::Fantasy, Family::Monospace] {
				println!("{f:?}: {}", db.family_name(&f));
			}
			let mut lines: Vec<String> = db
				.faces()
				.map(|f| {
					let path = match &f.source {
						Source::File(p) => p.display().to_string(),
						Source::Binary(_) => String::new(),
					};
					let names: Vec<&str> = f.families.iter().map(|n| n.0.as_str()).collect();
					format!("{path} {} {:?} {:?} {} {:?} {}", f.index, names, f.style, f.weight.0, f.stretch, f.monospaced)
				})
				.collect();
			lines.sort();
			println!("{}", lines.join("\n"));
		},
		_ => panic!("unknown command"),
	}
}
