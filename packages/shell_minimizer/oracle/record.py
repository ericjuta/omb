#!/usr/bin/env python3
"""Records what upstream's minimizer returns, for `upstream_tests.blood`.

    scripts/offline CARGO_HOME=<cargo> RUSTUP_HOME=<rustup> packages/shell_minimizer/oracle/record.py UPSTREAM SCRATCH

Copies the minimizer and the parser it uses out of a checkout of upstream into a crate in SCRATCH, puts
`rec.rs` around the functions that the tests call, and runs upstream's tests. Every outermost call becomes
a line `[test, function, arguments, result]` of `fixtures/upstream.jsonl.gz`. Then `mini.rs` answers the
changed inputs of `fuzz.py`, which become `fixtures/fuzz.jsonl.gz`. Needs cargo and the crates on disk.
"""
import glob, gzip, os, pathlib, re, shutil, subprocess, sys

subprocess.run([os.environ.get("OMB_OFFLINE", "scripts/offline"), "--check"], check=True)
upstream, scratch = (pathlib.Path(p).resolve() for p in sys.argv[1:3])
here = pathlib.Path(__file__).resolve().parent
shell = upstream / "crates/shell"
src = scratch / "src"
shutil.rmtree(src, ignore_errors=True)
shutil.copytree(shell / "src/minimizer", src / "minimizer")
for part in ("syntax", "pattern"):
    shutil.copytree(shell / "src/bash" / part, src / "bash" / part)
for name in ("ascii.rs", "minimizer.rs"):
    shutil.copy(shell / "src" / name, src / name)
shutil.copytree(shell / "tests/fixtures/minimizer", scratch / "tests/fixtures/minimizer", dirs_exist_ok=True)
shutil.copy(shell / "tests/minimizer_fixtures.rs", scratch / "tests")
shutil.copy(shell / "build.rs", scratch)
shutil.copy(upstream / "rust-toolchain.toml", scratch)
shutil.copy(here / "rec.rs", src / "rec.rs")
shutil.copy(here / "mini.rs", src / "main.rs")
(src / "bash/mod.rs").write_text("pub mod syntax; pub mod pattern;\n")
(src / "lib.rs").write_text("#![allow(warnings)]\nextern crate alloc;\npub mod ascii;\npub mod bash;\npub mod minimizer;\npub mod rec;\n")
(scratch / "Cargo.toml").write_text('''
[package]
name = "omp-shell"
version = "0.0.0"
edition = "2024"
[lib]
path = "src/lib.rs"
[[bin]]
name = "mini"
path = "src/main.rs"
[features]
alloc-stats = []
no-safepoint-check = []
[dependencies]
regex = "1"
serde = { version = "1.0", features = ["derive"] }
serde_json = { version = "1.0", features = ["preserve_order"] }
toml = "1.2"
xutf = "2.4.1"
xxhash-rust = { version = "0.8", features = ["xxh64", "xxh32"] }
bstr = "1"
memchr = "2"
hashbrown = "0.17"
thiserror = "2"
smallvec = { version = "1.16.6", features = ["const_generics","const_new","union","write"] }
libc = "0.2"
postcard = { version = "1", features = ["use-std"] }
[profile.dev]
debug = 0
opt-level = 1
''')

U, D = str(shell / 'src/minimizer'), str(src / 'minimizer')
SKIP={'push_file_list','parse_surefire_close','filter_maven_with_cap','with_ascii_lowercase','filter_lines_regex','push_line','lower_into','strip_lines','join_lines','run_tests','verify_builtin_filters'}
only={'engine':{'apply','mode_for','should_minimize'},'detect':{'detect'},'plan':{'analyze'},
 'primitives':None}
for f in glob.glob(U+'/filters/*.rs')+[U+'/%s.rs'%n for n in only]:
    s=open(f).read(); mod=os.path.basename(f)[:-3]
    s=re.sub(r'(?m)^\t?use super::\*;',lambda m:m[0],s)
    i=s.find('#[cfg(test)]')
    if mod=='engine': i=s.find('#[cfg(test)]\nmod tests')
    if mod=='detect': i=s.find('#[cfg(test)]\nmod tests')
    if i<0: i=len(s)
    a,b=s[:i],s[i:]
    names=set(re.findall(r'\b(\w+)\(',b))
    def rep(m):
        n=m.group('n')
        if n in SKIP or m.group('ret') is None: return m[0]
        if n!='filter' and n not in names: return m[0]
        if mod in only and only[mod] is not None and n not in only[mod]: return m[0]
        ps=[p.strip() for p in re.sub(r'\s+',' ',m.group('p')).strip().rstrip(',').split(', ') if p.strip()]
        an=[p.split(':')[0].strip() for p in ps]
        if '&mut' in m.group('p') or 'impl ' in m.group('p'): return m[0]
        pre=(m.group('vis') or '')
        g=m.group('g') or ''
        params=', '.join(f'{x}: {p.split(":",1)[1].strip()}' for x,p in zip([q.lstrip('_') for q in an],ps))
        an2=[q.lstrip('_') for q in an]
        label=mod+'.'+n
        w=f"{pre}fn {n}{g}({params}) -> {m.group('ret').strip()} {{\n\tcrate::rec::call(\"{label}\", || serde_json::json!([{', '.join('crate::rec::J::j(&'+x+')' for x in an2)}]), || {n}__inner({', '.join(an2)}))\n}}\n"
        return w+f"fn {n}__inner{g}({m.group('p')}) -> {m.group('ret')}{{"
    a=re.sub(r'(?m)^(?P<vis>pub(?:\([a-z]+\))? )?(?:const )?fn (?P<n>\w+)(?P<g><[^(]*>)?\((?P<p>[^)]*(?:\([^)]*\)[^)]*)*)\)(?: -> (?P<ret>[^{]+))?\{',rep,a)
    out=D+f[len(U):]
    if mod=='listing': a+='\nimpl crate::rec::J for LsEntry { fn j(&self) -> serde_json::Value { serde_json::json!([self.name, self.is_dir, self.size, self.is_file]) } }\n'
    open(out,'w').write(a+b)
c=open(U+'/config.rs').read()
c=c.replace("pub legacy_filters_active: bool,\n}","pub legacy_filters_active: bool,\n\tpub raw_settings: Option<String>,\n}").replace("legacy_filters_active: false,\n\t\t}","legacy_filters_active: false,\n\t\t\traw_settings: None,\n\t\t}").replace("if let Ok(file) = toml::from_str::<SettingsFile>(&contents) {","cfg.raw_settings = Some(contents.clone());\n\t\t\t\tif let Ok(file) = toml::from_str::<SettingsFile>(&contents) {")
open(D+'/config.rs','w').write(c)

home = scratch / "home"
home.mkdir(exist_ok=True)
real = pathlib.Path.home()
env = {"PATH": os.environ["PATH"], "HOME": str(home), "OMP_BAZEL_BUILD": "1", "CARGO_INCREMENTAL": "0", "CARGO_NET_OFFLINE": "true"}
env |= {f"XDG_{n}_HOME": str(home) for n in ("CONFIG", "DATA", "CACHE", "STATE")}
env |= {"CARGO_HOME": os.environ.get("CARGO_HOME", str(real / ".cargo")), "RUSTUP_HOME": os.environ.get("RUSTUP_HOME", str(real / ".rustup"))}
record = scratch / "rec.jsonl"
record.unlink(missing_ok=True)
subprocess.run(["cargo", "test", "-j2", "--lib", "minimizer::", "--", "--test-threads=2"], cwd=scratch, env=env | {"MINI_REC": str(record)}, check=True)


def pack(data, name):
    with open(here.parent / "fixtures" / name, "wb") as f, gzip.GzipFile("", "wb", 9, f, 0) as z:
        z.write(data)


pack(record.read_bytes(), "upstream.jsonl.gz")
subprocess.run(["cargo", "build", "-j2", "--bin", "mini"], cwd=scratch, env=env, check=True)
cases = subprocess.run([sys.executable, here / "fuzz.py", here.parent / "fixtures/upstream.jsonl.gz", "2400", "1"], capture_output=True, check=True).stdout
pack(subprocess.run([scratch / "target/debug/mini"], input=cases, capture_output=True, env=env, check=True).stdout, "fuzz.jsonl.gz")
