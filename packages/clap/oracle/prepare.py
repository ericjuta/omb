#!/usr/bin/env python3
"""Set up the oracle: `prepare.py UPSTREAM CLAP_BUILDER OUT`.

UPSTREAM is the oh-my-pi checkout, CLAP_BUILDER the source of clap_builder 4.6.10 as cargo unpacks
it, OUT a scratch directory outside the repository. Then, in OUT/omp:

    cargo build -j2 -p clap-oracle
    ../target/debug/clap-oracle dump > commands.jsonl
    cases.py -1 12 < commands.jsonl > in.jsonl
    ../target/debug/clap-oracle run < in.jsonl > out.jsonl
    record.py commands.jsonl in.jsonl out.jsonl FIXTURES

The oracle reads nothing but its input; point HOME at a scratch directory all the same.

clap's logic is untouched. Added are: writing a `Command` and an `ArgMatches` as JSON, and a log
of what value parsers made from functions answered.
"""

import pathlib
import re
import shutil
import sys

here = pathlib.Path(__file__).parent
upstream, clap, out = map(pathlib.Path, sys.argv[1:4])
omp, builder = out / "omp", out / "clap_builder"


def replace(path, old, new):
    text = path.read_text()
    if old not in text:
        sys.exit(f"{path}: not found: {old!r}")
    path.write_text(text.replace(old, new, 1))


omp.mkdir(parents=True)
shutil.copytree(upstream / "crates", omp / "crates", ignore=shutil.ignore_patterns("target", "node_modules"))
shutil.copytree(upstream / ".cargo", omp / ".cargo")
for name in ("Cargo.toml", "Cargo.lock", "rust-toolchain.toml"):
    shutil.copy(upstream / name, omp / name)
shutil.copytree(clap, builder)

# clap_builder: no lints or dev-dependencies of its own, and the dump.
manifest = builder / "Cargo.toml"
text = manifest.read_text().split("\n[lints", 1)[0]
manifest.write_text(re.sub(r"\n\[dev-dependencies\.[^\n]*\n(?:[^\[\n][^\n]*\n)*", "\n", text) + "\n")
shutil.copy(here / "dump.rs", builder / "src/oracle.rs")
lib = builder / "src/lib.rs"
lib.write_text(re.sub(r"(?m)^#!\[forbid.*\n", "", lib.read_text()) + "\n#[doc(hidden)]\npub mod oracle;\n")
replace(builder / "src/builder/mod.rs", "mod app_settings;", "pub(crate) mod app_settings;")

values = builder / "src/builder/value_parser.rs"
replace(values, "    fn clone_any(&self) -> Box<dyn AnyValueParser>;\n",
        "    fn clone_any(&self) -> Box<dyn AnyValueParser>;\n"
        "    fn oracle_name(&self) -> (&'static str, &'static str);\n"
        "    fn oracle_debug(&self) -> String;\n")
clone = "    fn clone_any(&self) -> Box<dyn AnyValueParser> {\n        Box::new(self.clone())\n    }\n"
replace(values, clone, clone +
        "    fn oracle_name(&self) -> (&'static str, &'static str) { (std::any::type_name::<P>(), std::any::type_name::<T>()) }\n"
        "    fn oracle_debug(&self) -> String { P::oracle_bounds(self) }\n")
text = values.read_text()
at = text.index("{", text.index("pub trait TypedValueParser")) + 1
text = text[:at] + "\n    #[doc(hidden)]\n    fn oracle_bounds(&self) -> String { String::new() }\n" + text[at:]
for kind in ("I64", "U64"):
    m = re.search(r"TypedValueParser for Ranged%sValueParser<T>.*?\{\n    type Value = T;\n" % kind, text, re.S)
    text = text[:m.end()] + "    fn oracle_bounds(&self) -> String { self.format_bounds() }\n" + text[m.end():]
text += """
impl ValueParser {
    pub(crate) fn oracle_desc(&self) -> (String, String, String) {
        let p = self.any_value_parser();
        let n = p.oracle_name();
        (n.0.to_owned(), n.1.to_owned(), p.oracle_debug())
    }
}
"""
values.write_text(text)
replace(values, "        let value = ok!((self)(value).map_err(|e| {",
        "        let result = (self)(value).map_err(|e| -> Box<dyn std::error::Error + Send + Sync + 'static> { e.into() });\n"
        "        crate::oracle::LOG.with(|l| l.borrow_mut().push((std::any::type_name::<F>().to_owned(), value.to_owned(), "
        "result.as_ref().err().map(|e| e.to_string()))));\n"
        "        let value = ok!(result.map_err(|e| {")

# upstream: every command by name.
extras = omp / "crates/builtins/src/extras.rs"
extras.write_text(extras.read_text() + """
macro_rules! oracle_table {
	($($kind:ident [$cfg:meta] $name:literal $ty:path;)*) => {{
		let mut table: Vec<(&'static str, fn() -> clap::Command)> = Vec::new();
		$(
			#[cfg($cfg)]
			table.push(($name, <$ty as clap::CommandFactory>::command));
		)*
		table
	}};
}
pub fn oracle_commands() -> Vec<(&'static str, fn() -> clap::Command)> { for_each_extra!(oracle_table) }
""")
crate = omp / "crates/oracle"
(crate / "src").mkdir(parents=True)
shutil.copy(here / "main.rs", crate / "src/main.rs")
(crate / "Cargo.toml").write_text("""[package]
name = "clap-oracle"
version = "0.0.0"
edition = "2024"
[dependencies]
clap = "4.6.10"
clap_builder = "4.6.10"
serde_json = "1"
omp-builtins = { path = "../builtins" }
""")
replace(omp / "Cargo.toml", "members = [", 'members = [\n   "crates/oracle",')
replace(omp / "Cargo.toml", "[patch.crates-io]", '[patch.crates-io]\nclap_builder = { path = "../clap_builder" }')
