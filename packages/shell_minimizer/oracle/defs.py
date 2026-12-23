#!/usr/bin/env python3
"""Writes `builtin.blood` from the files in `defs`: Blood cannot embed files.

    oracle/defs.py > builtin.blood
"""
import pathlib, re, tomllib

here = pathlib.Path(__file__).resolve().parent.parent
texts, rows = [], []
for path in sorted((here / "defs").glob("*.toml")):
    text = path.read_text()
    const = "DEF_" + re.sub(r"\W", "_", path.stem).upper()
    hashes = "#"
    while '"' + hashes in text:
        hashes += "#"
    texts.append((path.name, const, f'r{hashes}"{text}"{hashes}'))
    for name, d in tomllib.loads(text)["filters"].items():
        rows.append((name, const, d["match_command"], d.get("match_subcommand")))
rows.sort(key=lambda r: r[0].encode())


def regex(ident, pattern):
    return f'priv const {ident}: omb_regex_rs.Regex = omb_regex_rs.Regex.known(r#"{pattern}"#, omb_regex_rs.Options {{}})\n'


print("/// The pipelines that come with the package. Generated from `defs` by `oracle/defs.py`.")
print("namespace omb_shell_minimizer\n")
print("/// The files of `defs`, in the order of their names.")
print(f"pub const BUILTIN_FILES: [str; {len(texts)}] = [{', '.join(t[1] for t in texts)}]")
print(f"pub const BUILTIN_NAMES: [str; {len(texts)}] = [{', '.join(chr(34) + t[0] + chr(34) for t in texts)}]\n")
for i, (name, const, cmd, sub) in enumerate(rows):
    print(regex(f"CMD_{i}", cmd), end="")
    if sub is not None:
        print(regex(f"SUB_{i}", sub), end="")
print("""
/// The number of the first pipeline, by name, that claims the command.
fn builtin_find(program: str, sub: str) -> Option<u64> {
    let c = omb_regex_rs.Cache.new()""")
for i, (name, const, cmd, sub) in enumerate(rows):
    cond = f"CMD_{i}.is_match(mut c, program)"
    if sub is not None:
        cond += f" && SUB_{i}.is_match(mut c, sub)"
    print(f"    if {cond} {{ return .Some({i}) }}")
print("""    .None
}

/// The pipeline `builtin_find` found.
fn builtin_pipeline(i: u64) -> CompiledPipeline from {} {
    match i {""")
for i, (name, const, cmd, sub) in enumerate(rows):
    print(f'        {i} => compile_builtin("{name}", {const}),')
print("        _ => CompiledPipeline.empty(),\n    }\n}")
for name, const, lit in texts:
    print(f"\n// {name}\npriv const {const}: str = {lit}")
