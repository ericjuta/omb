//! Writes the syntax set as the tables of `packages/natives_text/syntax_data.blood`.
//!
//! A scope only decides a color, so it is stored as the number of that color, which upstream's own
//! `compute_scope_color` gives. Includes are followed here, so that a context is one list of patterns.
//!
//! All numbers are 32-bit little-endian words. Lists of numbers share one section, each with its
//! length in front, and are named by their index there; list 0 is empty.
use std::{collections::HashMap, fmt::Write as _, io::Write as _};

use serde::Deserialize;
use serde_json::Value;
use syntect::parsing::{
	Scope, SyntaxSet,
	syntax_definition::{Context, ContextId, MatchOperation, Pattern},
};

#[derive(Deserialize)]
struct LazyContexts {
	context_ids: HashMap<String, ContextId>,
	contexts: Vec<Context>,
}

/// Stands for no context, and for a reference that the set does not resolve.
const NONE: u32 = u32::MAX;
const UNRESOLVED: u32 = u32::MAX - 1;

#[derive(Default)]
struct Tables {
	regexes: Vec<String>,
	regex_ids: HashMap<String, u32>,
	lists: Vec<u32>,
	list_ids: HashMap<Vec<u32>, u32>,
	matches: Vec<[u32; 6]>,
	/// The first context of each syntax.
	bases: Vec<u32>,
}

impl Tables {
	fn list(&mut self, list: Vec<u32>) -> u32 {
		if let Some(&id) = self.list_ids.get(&list) {
			return id;
		}
		let id = self.lists.len() as u32;
		self.lists.push(list.len() as u32);
		self.lists.extend(&list);
		self.list_ids.insert(list, id);
		id
	}

	fn scopes(&mut self, scopes: &[Scope]) -> u32 {
		let colors = scopes.iter().map(|&scope| color(scope)).collect();
		self.list(colors)
	}

	fn context(&self, id: &Value) -> u32 {
		let number = |key: &str| id[key].as_u64().unwrap() as usize;
		self.bases[number("syntax_index")] + number("context_index") as u32
	}

	/// The context that a `ContextReference` leads to.
	fn reference(&self, reference: &impl serde::Serialize) -> u32 {
		let value = serde_json::to_value(reference).unwrap();
		value.get("Direct").map_or(UNRESOLVED, |id| self.context(id))
	}
}

fn color(scope: Scope) -> u32 {
	match crate::highlight::compute_scope_color(scope) {
		usize::MAX => 11,
		index => index as u32,
	}
}

fn flatten(context: usize, items: &[Vec<Result<u32, u32>>], out: &mut Vec<u32>, depth: usize) {
	assert!(depth < 200, "an include leads to itself");
	for item in &items[context] {
		match *item {
			Ok(pattern) => out.push(pattern),
			Err(UNRESOLVED) => {},
			Err(include) => flatten(include as usize, items, out, depth + 1),
		}
	}
}

/// Write the tables, as a zlib stream in base64, as a Blood file.
pub fn write(to: &str) {
	const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	let tables = tables(&crate::highlight::SYNTAX_SET);
	let mut deflate = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::best());
	deflate.write_all(&tables).unwrap();
	let packed = deflate.finish().unwrap();
	let mut lines = Vec::new();
	for chunk in packed.chunks(900) {
		let mut line = String::new();
		for group in chunk.chunks(3) {
			let bits = group.iter().chain([&0, &0]).take(3).fold(0, |bits, &byte| bits << 8 | usize::from(byte));
			for digit in 0..4 {
				line.push(if digit <= group.len() { DIGITS[bits >> (18 - digit * 6) & 63] as char } else { '=' });
			}
		}
		lines.push(format!("    \"{line}\",\n"));
	}
	let text = format!(
		"/// The grammars of bat and those that upstream adds, as tables. Written by `oracle/`; see\n\
		 /// `gen_syntax.rs` there for what they hold and `LICENSE-syntaxes` for whose they are.\n\
		 namespace omb_natives_text\n\n\
		 /// Length of the tables in bytes.\n\
		 const SYNTAX_BYTES: u64 = {}\n\n\
		 /// The tables, a zlib stream in base64.\n\
		 const SYNTAX_DATA: [str; {}] = [\n{}]\n",
		tables.len(),
		lines.len(),
		lines.concat(),
	);
	std::fs::write(to, text).unwrap();
}

/// The tables, and the names of the syntaxes with their extensions and first context.
pub fn tables(set: &SyntaxSet) -> Vec<u8> {
	let raw = serde_json::to_value(set).unwrap();
	let mut syntaxes = Vec::new();
	let mut t = Tables::default();
	t.list(Vec::new());
	let mut base = 0;
	for syntax in raw["syntaxes"].as_array().unwrap() {
		let bytes: Vec<u8> = syntax["serialized_lazy_contexts"].as_array().unwrap().iter().map(|byte| byte.as_u64().unwrap() as u8).collect();
		let lazy: LazyContexts = syntect::dumps::from_reader(&bytes[..]).unwrap();
		t.bases.push(base);
		base += lazy.contexts.len() as u32;
		syntaxes.push((syntax, lazy));
	}

	let mut names = String::new();
	let mut contexts = Vec::new();
	let mut items: Vec<Vec<Result<u32, u32>>> = Vec::new();
	for (syntax, lazy) in &syntaxes {
		let start = t.context(&serde_json::to_value(lazy.context_ids["__start"]).unwrap());
		write!(names, "{}\t{start}", syntax["name"].as_str().unwrap()).unwrap();
		for extension in syntax["file_extensions"].as_array().unwrap() {
			let extension = extension.as_str().unwrap();
			assert!(!extension.contains(['\t', '\n']));
			write!(names, "\t{extension}").unwrap();
		}
		names.push('\n');
		for context in &lazy.contexts {
			let clear = serde_json::to_value(context.clear_scopes).unwrap();
			let clear = if clear.is_null() { 0 } else { clear.get("TopN").map_or(NONE, |n| n.as_u64().unwrap() as u32 + 1) };
			let prototype = context.prototype.as_ref().map_or(NONE, |id| t.context(&serde_json::to_value(id).unwrap()));
			contexts.push([t.scopes(&context.meta_scope), t.scopes(&context.meta_content_scope), clear, prototype, u32::from(context.uses_backrefs)]);
			items.push(context.patterns.iter().map(|pattern| match pattern {
				Pattern::Include(reference) => Err(t.reference(reference)),
				Pattern::Match(pattern) => {
					let text = pattern.regex.regex_str().to_owned();
					let next = t.regexes.len() as u32;
					let regex = *t.regex_ids.entry(text.clone()).or_insert(next);
					if regex == next {
						t.regexes.push(text);
					}
					let (operation, references) = match &pattern.operation {
						MatchOperation::None => (0, &Vec::new()),
						MatchOperation::Pop => (1, &Vec::new()),
						MatchOperation::Push(references) => (2, references),
						MatchOperation::Set(references) => (3, references),
					};
					let references = references.iter().map(|reference| t.reference(reference)).collect();
					let mut captures = Vec::new();
					for (group, scopes) in pattern.captures.iter().flatten() {
						captures.extend([*group as u32, scopes.len() as u32]);
						captures.extend(scopes.iter().map(|&scope| color(scope)));
					}
					let row = [
						regex << 1 | u32::from(pattern.has_captures),
						t.scopes(&pattern.scope),
						t.list(captures),
						operation,
						t.list(references),
						pattern.with_prototype.as_ref().map_or(NONE, |reference| t.reference(reference)),
					];
					t.matches.push(row);
					Ok(t.matches.len() as u32 - 1)
				},
			}).collect());
		}
	}

	let mut flat = Vec::new();
	let mut flat_ids: HashMap<Vec<u32>, u32> = HashMap::new();
	let mut rows = Vec::new();
	for (index, context) in contexts.iter().enumerate() {
		let mut patterns = Vec::new();
		flatten(index, &items, &mut patterns, 0);
		let list = *flat_ids.entry(patterns.clone()).or_insert_with(|| {
			let id = flat.len() as u32;
			flat.push(patterns.len() as u32);
			flat.extend(patterns);
			id
		});
		rows.extend(context);
		rows.push(list);
	}

	let mut ends = Vec::new();
	let mut text = String::new();
	for regex in &t.regexes {
		text.push_str(regex);
		ends.push(text.len() as u32);
	}
	eprintln!(
		"{} syntaxes, {} contexts, {} patterns, {} flat, {} list words, {} regexes of {} bytes",
		syntaxes.len(), contexts.len(), t.matches.len(), flat.len(), t.lists.len(), ends.len(), text.len()
	);
	// Six sections, each after its length in words or bytes.
	let mut out = Vec::new();
	for section in [&rows, &flat, &t.matches.concat(), &t.lists, &ends] {
		out.extend((section.len() as u32).to_le_bytes());
		out.extend(section.iter().flat_map(|word| word.to_le_bytes()));
	}
	for section in [&text, &names] {
		out.extend((section.len() as u32).to_le_bytes());
		out.extend(section.as_bytes());
	}
	out
}

/// The grammars that upstream adds to bat's and that are others' work, from the notes in their files.
const ADDED: &str = "\
Grammars that Oh My Pi adds or puts in place of bat's:

- CMake, CMakeCommands: MIT, Copyright (c) 2012-2020 The Sublime CMake authors.
- Git Ignore, Markdown, Rust: from Sublime Text's default packages, under the licence below.
- Gleam: Apache-2.0, Copyright Cora Grant; changed by the authors of Oh My Pi and Stencil.
- Kotlin: Unlicense, from guille/sublime-kotlin.
- Mermaid: MIT, Copyright (c) 2017 Peng Wang.
- Nix: MIT, Copyright (c) 2016 Wout Mertens.
- TypeScript, TypeScriptReact: their files name no licence. bat has them under Apache-2.0.
- ARM64 Assembly, Astro, Blade, CUDA, HLSL, INI, LLVM IR, Metal, PTX, WGSL, x86 Assembly: Oh My Pi and
  Stencil, under Oh My Pi's own licence.

The MIT and Apache-2.0 texts are among those below.

Grammars from Sublime Text's default packages:

    If not otherwise specified (see below), files in this repository fall under the following license:

    Permission to copy, use, modify, sell and distribute this software is granted. This software is
    provided \"as is\" without express or implied warranty, and with no claim as to its suitability for
    any purpose.
";

/// The licences of all grammars. Each text stands once, after the files it covers.
pub fn licences() {
	let mut texts: Vec<(String, Vec<String>)> = Vec::new();
	for license in two_face::acknowledgement::listing().for_syntaxes() {
		let text = license.text.replace("\r\n", "\n").lines().map(str::trim_end).collect::<Vec<_>>().join("\n").trim().to_owned();
		let path = license.rel_path.display().to_string();
		match texts.iter_mut().find(|(known, _)| *known == text) {
			Some((_, paths)) => paths.push(path),
			None => texts.push((text, vec![path])),
		}
	}
	println!("The tables in `syntax_data.blood` are made from the grammars below.\n\n{ADDED}");
	println!("Grammars that bat 0.27.0 collects, taken from the two-face crate 0.5.3, with their paths in bat's\n`assets/`:");
	for (text, paths) in texts {
		println!("\n{}\n", "=".repeat(80));
		paths.iter().for_each(|path| println!("{path}"));
		println!("\n{text}");
	}
}
