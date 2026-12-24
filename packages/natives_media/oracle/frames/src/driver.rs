
// Appended to upstream's snapcompact.rs by the build, for its private items.
pub mod oracle {
	use std::{fs, io::Write, sync::Arc};

	use resvg::usvg::fontdb::Database;

	use super::*;

	/// The faces that pictures are drawn with, by their place in the cases. The bundled one comes after them.
	const FILES: [&str; 4] = ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "DejaVuSans-Oblique.ttf", "DejaVuSansMono.ttf"];
	/// These come from the made faces: the one with odd shapes and the one with CFF curves.
	const MADE: [usize; 2] = [0, 26];

	fn draw_db(faces: &str, made: &str) -> Vec<ID> {
		let mut db = Database::new();
		let mut ids = Vec::new();
		for f in FILES {
			let data = fs::read(format!("{faces}/{f}")).expect(f);
			ids.extend(db.load_font_source(Source::Binary(Arc::new(data))));
		}
		let made = db.load_font_source(Source::Binary(Arc::new(fs::read(made).expect("made faces"))));
		ids.extend(MADE.map(|k| made[k]));
		crate::svg::DB.set(db).expect("once");
		ids
	}

	/// The id of a face among the candidates, with its outlines loaded.
	fn candidate(id: Option<ID>) -> u32 {
		let all = &*CANDIDATE_FACES;
		let k = all
			.faces
			.iter()
			.position(|f| match (&f.source, id) {
				(FaceSource::Installed(a), Some(b)) => *a == b,
				(FaceSource::Bundled, None) => true,
				_ => false,
			})
			.expect("the face is a candidate");
		all.faces[k].outlines.get_or_init(|| all.faces[k].source.load());
		k as u32
	}

	struct Random(u64);
	impl Random {
		fn below(&mut self, n: usize) -> usize {
			self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
			((self.0 >> 33) % n as u64) as usize
		}
		fn of<T: Copy>(&mut self, xs: &[T]) -> T {
			xs[self.below(xs.len())]
		}
	}

	/// A text of characters that the face can draw, with spaces, marks and breaks.
	fn text_for(r: &mut Random, chars: &[char], n: usize, doc: bool) -> String {
		let mut out = String::new();
		let from = r.below(chars.len());
		let near = r.below(3) == 0;
		for _ in 0..n {
			match r.below(40) {
				0..=5 => out.push(' '),
				6 => out.push('\u{e}'),
				7 => out.push('\u{f}'),
				8 => out.push('█'),
				9 if doc => out.push('\n'),
				10 if chars.contains(&'.') => out.push_str(". "),
				11 => out.push('\u{3000}'),
				_ if near => out.push(chars[(from + r.below(24)) % chars.len()]),
				_ => out.push(r.of(chars)),
			}
		}
		out
	}

	fn cases(ids: &[ID]) {
		let mut r = Random(7);
		let shapes: [(u32, u32); 12] =
			[(8, 8), (6, 6), (5, 8), (6, 12), (8, 13), (8, 16), (11, 16), (16, 16), (10, 20), (7, 9), (4, 6), (3, 3)];
		let faces = ids.len() + 1;
		let mut coverage = Vec::new();
		for f in 0..faces {
			let id = ids.get(f).copied();
			let k = candidate(id) as usize;
			let face = &CANDIDATE_FACES.faces[k];
			let chars: Vec<char> = (33..0x30000)
				.filter_map(char::from_u32)
				.filter(|&c| needs_glyph(c) && face.covers(&[c]))
				.collect();
			eprintln!("face {f}: {} characters", chars.len());
			coverage.push(chars);
		}
		for i in 0..440 {
			let f = if i % 4 == 0 { faces - 1 } else { i % faces };
			let (mut cw, mut ch) = r.of(&shapes);
			if r.below(5) == 0 {
				(cw, ch) = (1 + r.below(60) as u32, 1 + r.below(60) as u32);
			}
			let size = if i % 40 == 7 { 700 } else { 40 + r.below(180) as u32 };
			let repeat = r.of(&[1, 1, 1, 2, 3]);
			let columns = r.of(&[1, 1, 1, 2]);
			let cells = (size / cw) as usize * (size / ch) as usize / repeat as usize;
			let n = 1 + r.below(cells + 4).min(1500);
			let mut text = text_for(&mut r, &coverage[f], n, columns == 2);
			if i % 37 == 5 {
				text.push('\u{10fffd}');
			}
			let variant = r.of(&["sent", "sent", "bw"]);
			let wide = r.of(&["-", "true", "false"]);
			println!(
				"{f}\t{size}\t{cw}\t{ch}\t{wide}\t{variant}\t{repeat}\t{columns}\t{}",
				serde_json::to_string(&text).unwrap()
			);
		}
	}

	fn options(line: &str, ids: &[ID]) -> (String, SnapcompactRenderOptions) {
		let p: Vec<&str> = line.splitn(9, '\t').collect();
		let f: usize = p[0].parse().unwrap();
		let n = |i: usize| p[i].parse::<u32>().unwrap();
		let options = SnapcompactRenderOptions {
			size:        n(1),
			font_id:     candidate(ids.get(f).copied()),
			cell_width:  n(2),
			cell_height: n(3),
			wide_cells:  p[4].parse().ok(),
			variant:     Some(p[5].into()),
			line_repeat: Some(n(6)),
			columns:     Some(n(7)),
		};
		(serde_json::from_str(p[8]).unwrap(), options)
	}

	/// For each case a byte, 0 for a PNG file and 1 for an error, a length of four bytes and the PNG or the text.
	fn draw(cases: &str, ids: &[ID]) {
		let mut out = std::io::stdout().lock();
		for line in fs::read_to_string(cases).unwrap().lines() {
			let (text, options) = options(line, ids);
			let (kind, bytes) = match render_snapcompact_png(text, options) {
				Ok(s) => (0, STANDARD.decode(&*s).unwrap()),
				Err(e) => (1, e.reason.into_bytes()),
			};
			out.write_all(&[kind]).unwrap();
			out.write_all(&(bytes.len() as u32).to_le_bytes()).unwrap();
			out.write_all(&bytes).unwrap();
		}
	}

	/// `sets.txt`: places in the collection, a tab and the characters. Adds the place of the chosen face to each line.
	fn choose(made: &str, set: &str, chars: &str) {
		let mut all = Database::new();
		let ids = all.load_font_source(Source::Binary(Arc::new(fs::read(made).unwrap())));
		let mut db = Database::new();
		let picked: Vec<usize> = set.split(',').filter(|s| !s.is_empty()).map(|s| s.parse().unwrap()).collect();
		for &k in &picked {
			db.push_face_info(all.face(ids[k]).unwrap().clone());
		}
		let faces: Vec<(ID, u32)> = db.faces().map(|f| (f.id, f.index)).collect();
		crate::svg::DB.set(db).expect("once");
		let mut answers = Vec::new();
		for chars in chars.split(' ') {
			answers.push(match resolve_font(chars) {
				None => "-".to_string(),
				Some(k) => match CANDIDATE_FACES.faces[k as usize].source {
					FaceSource::Bundled => "bundled".into(),
					FaceSource::Installed(id) => faces.iter().find(|f| f.0 == id).unwrap().1.to_string(),
				},
			});
		}
		println!("{set}\t{chars}\t{}", answers.join(" "));
	}

	/// The fonts of this machine: path, index and PostScript name of the face for each argument.
	fn host(texts: &[&str]) {
		let mut db = Database::new();
		db.load_system_fonts();
		crate::svg::DB.set(db).expect("once");
		for text in texts {
			let start = std::time::Instant::now();
			let found = resolve_font(text);
			let name = match found.map(|k| &CANDIDATE_FACES.faces[k as usize].source) {
				None => "-".to_string(),
				Some(FaceSource::Bundled) => "bundled".into(),
				Some(FaceSource::Installed(id)) => {
					let f = crate::svg::system_font_db().face(*id).unwrap();
					let Source::File(p) = &f.source else { panic!("a file") };
					format!("{} {} {}", p.display(), f.index, f.post_script_name)
				},
			};
			eprintln!("{:?}", start.elapsed());
			println!("{name}");
			if let Some(id) = found {
				let options = SnapcompactRenderOptions {
					size: 512,
					font_id: id,
					cell_width: 8,
					cell_height: 13,
					wide_cells: None,
					variant: None,
					line_repeat: None,
					columns: None,
				};
				let png = STANDARD.decode(&*render_snapcompact_png_sync(text.repeat(40), options).unwrap()).unwrap();
				let rgb = image::load_from_memory(&png).unwrap().into_rgb8();
				println!("{:016x}", rgb.as_raw().iter().fold(0xcbf29ce484222325u64, |h, &b| (h ^ u64::from(b)).wrapping_mul(0x100000001b3)));
			}
		}
	}

	/// The least time of a hundred for each case, in milliseconds, and the size of its PNG.
	fn bench(cases: &str, ids: &[ID]) {
		for line in fs::read_to_string(cases).unwrap().lines() {
			let mut best = f64::MAX;
			let mut size = 0;
			for _ in 0..100 {
				let (text, options) = options(line, ids);
				let start = std::time::Instant::now();
				size = render_snapcompact_png_sync(text, options).unwrap().len() / 4 * 3;
				best = best.min(start.elapsed().as_secs_f64() * 1000.0);
			}
			println!("{best:.2} ms, {size} bytes: {}", line.split('\t').take(8).collect::<Vec<_>>().join(" "));
		}
		let start = std::time::Instant::now();
		LoadedFace::parse(&BUNDLED_FONT, 0).unwrap();
		println!("bundled face {:.2} ms", start.elapsed().as_secs_f64() * 1000.0);
	}

	pub fn run(args: &[&str]) {
		match args {
			["cases", faces, made] => cases(&draw_db(faces, made)),
			["draw", list, faces, made] => draw(list, &draw_db(faces, made)),
			["bench", list, faces, made] => bench(list, &draw_db(faces, made)),
			["choose", made, set, chars] => choose(made, set, chars),
			["host", texts @ ..] => host(texts),
			_ => panic!("see README.md"),
		}
	}
}
