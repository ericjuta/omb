//! What upstream makes of source text.
use syntect::parsing::{ParseState, ScopeStack};

use crate::{
	gen_sixel::fnv,
	highlight::{HighlightColors, SYNTAX_SET, find_syntax, get_supported_languages, highlight_into, palette},
	js::InlineStr,
};

fn colors() -> HighlightColors {
	let color = |name: &str| InlineStr(format!("<{name}>"));
	HighlightColors {
		comment: color("c"),
		keyword: color("k"),
		function: color("f"),
		variable: color("v"),
		string: color("s"),
		number: color("n"),
		r#type: color("t"),
		operator: color("o"),
		punctuation: color("p"),
		inserted: Some(color("+")),
		deleted: Some(color("-")),
	}
}

pub fn highlight(code: &str, language: &str) -> String {
	crate::highlight::highlight_code_impl(code, Some(language), &colors())
}

pub fn languages() {
	get_supported_languages().iter().for_each(|name| println!("{name}"));
}

/// For each `file, language` line of `list`: the hash of the highlighted file.
pub fn files(list: &str, to: &str) {
	let lines: Vec<String> = std::fs::read_to_string(list).unwrap().lines().map(str::to_owned).collect();
	let next = std::sync::atomic::AtomicUsize::new(0);
	let out = std::sync::Mutex::new(vec![String::new(); lines.len()]);
	std::thread::scope(|scope| {
		for _ in 0..4 {
			scope.spawn(|| {
				loop {
					let at = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
					let Some(line) = lines.get(at) else { break };
					let (path, language) = line.split_once('\t').unwrap();
					let code = std::fs::read_to_string(path).unwrap();
					let start = std::time::Instant::now();
					let hash = fnv(highlight(&code, language).as_bytes());
					out.lock().unwrap()[at] = format!("{line}\t{hash:016x}\t{}\n", start.elapsed().as_micros());
				}
			});
		}
	});
	std::fs::write(to, out.into_inner().unwrap().concat()).unwrap();
}

/// Lines of the languages in upstream's tests, beside those of `WARM_SNIPPETS`.
const LINES: &str = "[a.b]
k = \"v\" # c
FROM rust:1 AS build
RUN cargo build
resource \"x\" \"y\" { count = 2 }
query Q($id: ID!) { user(id: $id) { name } }
$x = Get-Item -Path 'a' # c
syntax = \"proto3\";
message M { int32 a = 1; }
option (o) = { a: 1 };
cmake_minimum_required(VERSION 3.10)
string(REGEX MATCH \"a+\" out \"aa\")
k=v ; c
!/target/*.rs
$c: #fff; a { b { color: $c; } }
  color: red
let g:x = 1 \" c
fun main() { val s = \"x$y\" }
func f() -> Int { return \"\\(1)\".count }
defmodule M do
  def f(x), do: ~r/a+/
end
function greet(name)
  println(\"héllo $name\")
let name = \"world\"; in { message = ''héllo ${name}''; }
graph TD
  A[\"Start\"] --> B
  %% note
---
<style>a { color: red; }</style>
<a class=\"nav\">{locale === 'tr' ? 'EN' : 'TR'}</a>
Get-ChildItem |
  Where-Object { $_.Length -gt 1 }
\"{0:N2} total\" -f $x
Add-Type @'
'@
<?php echo \"$a[0] {$b->c}\"; ?>
#include <stdio.h>
#define X(a) \\
  mov eax, [ebx+4] ; load
SELECT a, count(*) FROM t WHERE b = 'x' -- c
/* open
*/
(defn f [x] (+ x 1))
+added
-removed
@@ -1,2 +1,2 @@
%{a: 1, \"b\" => [c: 2]}
<<~SQL
SQL
";

/// `language, text, hash` with a text of mixed lines for every language.
pub fn cases(seed: u64, count: usize) -> String {
	let pool: Vec<&str> = crate::highlight::WARM_SNIPPETS.iter().flat_map(|(_, text)| text.lines()).chain(LINES.lines()).collect();
	let mut rng = crate::gen_text::Rng(seed);
	let mut out = String::new();
	for language in get_supported_languages() {
		for _ in 0..count {
			let lines: Vec<&str> = (0..4 + rng.below(10)).map(|_| pool[rng.below(pool.len())]).collect();
			let text = lines.join("\n") + ["\n", ""][rng.below(2)];
			out.push_str(&language);
			out.push('\t');
			crate::gen_text::escape(&text, &mut out);
			out.push_str(&format!("\t{:016x}\n", fnv(highlight(&text, &language).as_bytes())));
		}
	}
	out
}
