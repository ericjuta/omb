//! Runs pdf-inspector's real code, as `crates/natives/src/pdf.rs` of omp does, on PDF files.
//!
//! `pdf-media-oracle convert FILE..` prints one JSON object per file: what `pdfToMarkdown` returns, or its error.
//! `pdf-media-oracle items FILE..` prints one JSON object per text item, to find where a difference starts.
//! `pdf-media-oracle load FILE..` prints what lopdf makes of the file: objects, pages and the text of its error.

use std::{io::Write, time::Instant};

use pdf_inspector::{MarkdownOptions, PdfOptions, process_pdf_mem_with_options};
use serde_json::{Value, json};

fn convert(input: &[u8]) -> Value {
	let options = PdfOptions::new()
		.markdown(MarkdownOptions { include_page_numbers: true, ..Default::default() });
	let converted = match process_pdf_mem_with_options(input, options) {
		Ok(converted) => converted,
		Err(error) => return json!({"error": format!("PDF conversion failed: {error}")}),
	};
	let kind = format!("{:?}", converted.pdf_type);
	let markdown = match converted.markdown {
		Some(markdown) => markdown,
		None if !converted.pages_needing_ocr.is_empty() => String::new(),
		None => return json!({"error": "PDF conversion failed: converter returned no Markdown"}),
	};
	json!({
		"markdown": markdown,
		"title": converted.title,
		"page_count": converted.page_count,
		"pages_needing_ocr": converted.pages_needing_ocr,
		"has_encoding_issues": converted.has_encoding_issues,
		"kind": kind,
		"tables": converted.layout.pages_with_tables,
		"columns": converted.layout.pages_with_columns,
		"reasons": converted.ocr_reasons_by_page.iter().map(|p| json!([p.page, p.reasons])).collect::<Vec<_>>(),
	})
}

fn items(input: &[u8], out: &mut impl Write) {
	match pdf_inspector::extract_text_with_positions_mem(input) {
		Err(error) => writeln!(out, "{}", json!({"error": error.to_string()})).unwrap(),
		Ok(items) => {
			for i in items {
				let row = json!([
					i.page, i.text, i.x, i.y, i.width, i.height, i.font, i.font_size, i.is_bold, i.is_italic,
					i.is_underline, i.is_strikeout, i.rotation, i.mcid, format!("{:?}", i.item_type)
				]);
				writeln!(out, "{row}").unwrap();
			}
		},
	}
}

fn load(input: &[u8]) -> Value {
	match lopdf::Document::load_mem(input) {
		Err(error) => json!({"error": error.to_string()}),
		Ok(doc) => json!({"objects": doc.objects.len(), "pages": doc.get_pages().len(), "max_id": doc.max_id}),
	}
}

fn main() {
	let args: Vec<String> = std::env::args().skip(1).collect();
	let out = std::io::stdout();
	let mut out = std::io::BufWriter::new(out.lock());
	for path in &args[1..] {
		let input = std::fs::read(path).unwrap();
		let started = Instant::now();
		match args[0].as_str() {
			"convert" => {
				let mut value = convert(&input);
				value["file"] = json!(path.rsplit('/').next());
				if std::env::var_os("ORACLE_TIME").is_some() {
					value["ms"] = json!(started.elapsed().as_secs_f64() * 1000.0);
				}
				writeln!(out, "{value}").unwrap();
			},
			"items" => items(&input, &mut out),
			"load" => {
				let mut value = load(&input);
				value["file"] = json!(path.rsplit('/').next());
				writeln!(out, "{value}").unwrap();
			},
			other => panic!("unknown command {other}"),
		}
		out.flush().unwrap();
	}
}
