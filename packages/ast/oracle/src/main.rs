//! `ast-oracle files LIST OUT [GRAMMARS]`: what omp's own `crates/ast` finds in each file that LIST
//! names, one path on a line. `oracle_tests.blood` prints the same from `omb_ast`. `upstream` must be
//! a link to a checkout of omp. GRAMMARS is a directory with the published `.wasm` files.
use std::{fmt::Write as _, fs, path::Path};

use ast_grep_core::tree_sitter::LanguageExt;
use omp_ast::{
	SupportLang, block, debug, language, outline,
	search::{self, MatchStrictness, Mode, Page, Query, Rewrite},
	summary::{SummaryOptions, summarize_code},
};
use tokio_util::sync::CancellationToken;

fn hash(text: &str) -> String {
	let mut h: u64 = 0xcbf29ce484222325;
	for &b in text.as_bytes() {
		h = (h ^ u64::from(b)).wrapping_mul(0x100000001b3);
	}
	format!("{h:016x}")
}

/// Patterns made from the file itself: some of its nodes, with their named children as metavariables.
fn patterns(source: &str, lang: SupportLang) -> Vec<String> {
	let ast = lang.ast_grep(source);
	let nodes: Vec<_> = ast.root().dfs().filter(|n| n.is_named() && !n.is_leaf()).collect();
	let mut out = Vec::new();
	let step = (nodes.len() / 12).max(1);
	for node in nodes.iter().step_by(step) {
		let range = node.range();
		if range.len() > 400 || range.is_empty() {
			continue;
		}
		out.push(source[range.clone()].to_owned());
		let mut text = String::new();
		let mut at = range.start;
		for (i, child) in node.children().filter(|c| c.is_named()).enumerate() {
			let r = child.range();
			if r.start < at || r.is_empty() {
				continue;
			}
			text.push_str(&source[at..r.start]);
			let _ = match i % 3 {
				0 => write!(text, "$A"),
				1 => write!(text, "$$$B"),
				_ => write!(text, "$_"),
			};
			at = r.end;
		}
		text.push_str(&source[at..range.end]);
		out.push(text);
	}
	out
}

const STRICTNESS: [(&str, MatchStrictness); 6] = [
	("cst", MatchStrictness::Cst),
	("smart", MatchStrictness::Smart),
	("ast", MatchStrictness::Ast),
	("relaxed", MatchStrictness::Relaxed),
	("signature", MatchStrictness::Signature),
	("template", MatchStrictness::Template),
];

fn report(path: &str, source: &str, lang: SupportLang, out: &mut String) {
	let name = Some(lang.canonical_name().to_owned());
	let _ = writeln!(out, "file {path} {lang}");
	let _ = writeln!(out, "cst {}", hash(&debug::dump_tree(source, lang, false)));
	let _ = writeln!(out, "ast {}", hash(&debug::dump_tree(source, lang, true)));
	let _ = writeln!(out, "sexp {}", hash(&debug::dump_sexp(source, lang)));

	let lines = source.split('\n').count().min(1500) as u32;
	let mut blocks = String::new();
	let mut chains = String::new();
	for line in 1..=lines {
		let options =
			block::BlockRangeOptions { code: source.to_owned(), lang: name.clone(), path: None, line };
		match block::block_range_at(options.clone()).unwrap() {
			Some(r) => {
				let _ = write!(blocks, " {}-{}", r.start_line, r.end_line);
			},
			None => blocks.push_str(" -"),
		}
		if let Some(chain) = block::node_chain_at(options).unwrap() {
			for n in chain {
				let _ = write!(chains, "{}-{}{} ", n.start_line, n.end_line, n.kind);
			}
		}
		chains.push('\n');
	}
	let _ = writeln!(out, "blocks{blocks}");
	let _ = writeln!(out, "chains {}", hash(&chains));

	out.push_str("boundaries");
	for start in (1..=lines).step_by(13) {
		let options = block::EnclosingBoundaryOptions {
			code:   source.to_owned(),
			lang:   name.clone(),
			path:   None,
			ranges: vec![
				block::LineRange { start_line: start, end_line: start + 4 },
				block::LineRange { start_line: start + 7, end_line: start + 9 },
			],
		};
		let _ = match block::enclosing_block_boundaries(options).unwrap() {
			Some(found) => write!(out, " {found:?}"),
			None => write!(out, " none"),
		};
	}
	out.push('\n');

	for (body, comment, until, limit) in
		[(None, None, None, None), (Some(2), Some(4), None, None), (None, None, Some(40), None), (Some(3), None, Some(20), Some(90))]
	{
		let result = summarize_code(SummaryOptions {
			code: source.to_owned(),
			lang: name.clone(),
			path: None,
			min_body_lines: body,
			min_comment_lines: comment,
			unfold_until_lines: until,
			unfold_limit_lines: limit,
		})
		.unwrap();
		let _ = write!(out, "summary {:?} {} {} {}", result.language, result.parsed, result.elided, result.total_lines);
		for s in &result.segments {
			let _ = write!(out, " {}{}-{}", &s.kind[..1], s.start_line, s.end_line);
			if let Some(text) = &s.text {
				let _ = write!(out, "={}", hash(text));
			}
		}
		out.push('\n');
	}

	let entry = |out: &mut String, e: &outline::Entry| {
		let r = &e.range;
		let _ = write!(
			out,
			"{} {} {} {} {}-{} {}:{}-{}:{}",
			e.symbol_type.name(), e.ast_kind, hash(&e.name), hash(&e.signature), r.byte_offset.start, r.byte_offset.end, r.start.line,
			r.start.column, r.end.line, r.end.column
		);
	};
	for item in outline::outline(source, lang) {
		out.push_str("item ");
		entry(out, &item.entry);
		let _ = writeln!(out, " {} {}", item.is_import, item.is_exported);
		for m in &item.members {
			out.push_str("member ");
			entry(out, &m.entry);
			let _ = writeln!(out, " {}", m.is_public);
		}
	}

	let cancel = CancellationToken::new();
	for (i, pattern) in patterns(source, lang).into_iter().enumerate() {
		let (label, strictness) = &STRICTNESS[if i % 3 == 0 { 1 } else { i % 6 }];
		let _ = write!(out, "pattern {label} {}", hash(&pattern));
		let _ = write!(out, " dump {}", hash(&debug::dump_pattern(&pattern, lang)));
		let texts = [pattern.clone()];
		let query = Query { patterns: &texts, lang: None, selector: None, strictness: strictness.clone(), captures: true };
		let page = Page { offset: 1, limit: 200 };
		match search::find_source(source, lang, &query, page, &cancel) {
			Ok(found) => {
				let _ = write!(out, " {} {} {}", found.total_matches, found.limit_reached, hash(&found.warnings.join("\n")));
				let mut all = String::new();
				for m in &found.matches {
					let _ = write!(all, "{} {} {}:{} {}:{}", m.span.start, m.span.end, m.span.start_pos.line, m.span.start_pos.column, m.span.end_pos.line, m.span.end_pos.column);
					let captures = m.captures.as_ref().unwrap();
					for (name, c) in &captures.single {
						let _ = write!(all, " {name}={}-{}", c.span.start, c.span.end);
					}
					for (name, cs) in &captures.multi {
						let _ = write!(all, " {name}=");
						for c in cs {
							let _ = write!(all, "{}-{},", c.span.start, c.span.end);
						}
					}
					all.push('\n');
				}
				let _ = write!(out, " {}", hash(&all));
			},
			Err(err) => {
				let _ = write!(out, " {err}");
			},
		}
		let rules = [(pattern, "wrap(\n    $A,\n  $$$B)".to_owned())];
		let rewrite = Rewrite {
			rules: &rules, lang: None, selector: None, strictness: strictness.clone(), max_replacements: 50,
			max_files: 1, fail_on_parse_error: false, skip_overlaps: i % 2 == 0, mode: Mode::Render,
		};
		let _ = match search::rewrite_source(source, lang, &rewrite, &cancel) {
			Ok(edit) => writeln!(out, " {} {}", edit.changes.len(), hash(&edit.content)),
			Err(err) => writeln!(out, " {err}"),
		};
	}
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	let args: Vec<String> = std::env::args().collect();
	if let Some(dir) = args.get(4) {
		language::grammar::set_grammar_dir(dir.into());
	}
	let list = fs::read_to_string(&args[2]).unwrap();
	let mut out = String::new();
	for path in list.lines() {
		let Ok(source) = fs::read_to_string(path) else { continue };
		let Some(lang) = SupportLang::from_path(Path::new(path)) else { continue };
		if lang.wasm_grammar().is_some_and(|g| !g.is_installed()) {
			continue;
		}
		report(path, &source, lang, &mut out);
	}
	fs::write(&args[3], out).unwrap();
}
