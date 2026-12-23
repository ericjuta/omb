use crate::{esc, rng::Rng};
use omp_xfs::{fs::Fs, glob::Selector, grep::{self, Engine, GrepOptions, Match, Mode, SearchOptions}};
use std::{fmt::Write, path::Path, time::Instant};

const PATTERNS: &[&str] = &[
    "", "a", "^", "$", "^$", "a$", "^a", "\\bab\\b", "a.b", "a\\nb", "a\\sb", "\\s", "\\s+$", "[^a]", "[^a]+", "(?s)a.*b", "a(?=\\nb)", "(?<=^)a", "(?<!a)b", "(\\w)\\1", "\\A", "\\z", "\\Aa", "a\\z", "${ab}", "a{", "a{2", "a}", "{}", "\\x{61}",
    "\\p{Lu}", "\\p{Lu", "fn(", "fn()", ")a", "a(b", "(((", "a[b", "[a", "+a", "*", "?", "a**", "a{,3}", "a{1,2}{2}", "\\", "a\\", "é", "É", "(?i)É", "a|b|", "x*", "(?-u)\\xFF", "\\xFF", "(?>a+)b", "a++b", "(?<n>a)\\k<n>", "\\w+ab\\w+",
    "[a-z]+(ab|cd|ef)[a-z]+x", "\\d{3}", "(?m)^a$", "(?-m)^a$", "\\r", "\\r?\\n", "\\n", "\\n\\n", "a\\n+", "$\\n^", "(a|b)(?!c)", "\\G", "\\Ra", "\\x00", "\u{2028}", "a\u{a0}", "(?x) a b # c", "[[:upper:]]", "[\\n]", "[\\na]", "\\bé\\b",
];
const ATOMS: &[&str] = &[
    "a", "b", "ab", "x", "fn", " ", "é", "É", "1", ".", ".*", ".+?", "\\s", "\\S", "\\w", "\\w+", "\\W", "\\d", "[ab]", "[^a]", "[a-z]+", "[^\\n]", "^", "$", "\\b", "\\B", "\\n", "\\r", "(a|b)", "(ab|x)+", "(?:x|y)?", "a*", "b+", "x{2}", "a{1,2}",
    "(?=b)", "(?!b)", "(?<=a)", "(?<!a)", "(a)\\1", "|", "|", "{", "}", "(", ")", "[", "]", "\\p{L}", "\\x{62}", "\\.", "?", "(?i)", "ab*c",
];
const WORDS: &[&str] = &["a", "b", "ab", "x", "fn(", "fn()", "é", "É", "É é", "1", "123", " ", "  ", "\t", "aab", "abc", "xx", "${ab}", "cab", "{", "}", ".", "\u{a0}", "\u{2028}", "a b", "aXb", "bb", "AB", "\r"];

fn text(r: &mut Rng) -> Vec<u8> {
    let mut out = Vec::new();
    for _ in 0..r.below(12) {
        for _ in 0..r.below(5) { out.extend_from_slice(r.pick(WORDS).as_bytes()); }
        if r.below(40) == 0 { out.push(0xFF); }
        if r.below(60) == 0 { out.extend_from_slice(b"\xE2\x82"); }
        if r.below(150) == 0 { out.push(0); }
        if r.below(10) == 0 { out.push(b'\r'); }
        out.push(b'\n');
    }
    if r.below(3) == 0 { out.pop(); }
    out
}

fn shown(m: &Match, out: &mut String) {
    for c in &m.before { write!(out, " {}-{}|", c.line, esc(c.text.as_bytes())).unwrap(); }
    write!(out, " {}:{}|", m.line, esc(m.text.as_bytes())).unwrap();
    if m.truncated { write!(out, "@{}", m.column.map_or("-".into(), |n| n.to_string())).unwrap(); }
    for c in &m.after { write!(out, " {}+{}|", c.line, esc(c.text.as_bytes())).unwrap(); }
}

/// `SEARCH` lines: pattern, ignore case, multiline, `before after max_columns offset max_count` (`-` for none), text, the engine, and what `search` gave.
pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut n = 0;
    while n < count {
        let pattern: String = if n < PATTERNS.len() * 4 { PATTERNS[n / 4].into() } else { (0..1 + r.below(5)).map(|_| r.pick(ATOMS)).collect() };
        n += 1;
        let (ignore_case, multiline) = (r.below(4) == 0, r.below(3) == 0);
        let opt = |v: usize| if v == 0 { "-".to_string() } else { (v - 1).to_string() };
        let (before, after, cols, offset, max) = (r.below(3), r.below(3), if r.below(3) == 0 { 1 + r.below(16) } else { 0 }, if r.below(4) == 0 { r.below(4) } else { 0 }, if r.below(3) == 0 { 1 + r.below(4) } else { 0 });
        let hay = text(&mut r);
        write!(out, "SEARCH\t{}\t{}\t{}\t{before} {after} {} {offset} {}\t{}\t", esc(pattern.as_bytes()), ignore_case as u8, multiline as u8, opt(cols), opt(max), esc(&hay)).unwrap();
        match Engine::compile(&pattern, ignore_case, multiline) {
            Err(e) => writeln!(out, "refused\t{}", esc(e.as_bytes())).unwrap(),
            Ok(engine) => {
                let opts = SearchOptions { multiline, mode: Mode::Content, before, after, max_columns: cols.checked_sub(1), offset: offset as u64, max_count: max.checked_sub(1).map(|n| n as u64) };
                write!(out, "{}\t", if matches!(engine, Engine::Rust(_)) { "rust" } else { "pcre" }).unwrap();
                match grep::search(&engine, &hay, &opts) {
                    Err(e) => writeln!(out, "error {}", esc(e.as_bytes())).unwrap(),
                    Ok(res) => {
                        write!(out, "{} {}", res.match_count, res.limit_reached as u8).unwrap();
                        for m in &res.matches { shown(m, &mut out); }
                        out.push('\n');
                    }
                }
            }
        }
    }
    std::fs::write(path, out).unwrap();
}

const GLOBS: &[&str] = &["a", "b", "src", "*", "*", "**", "**/", "/", "/", ".ts", "{a,b}", "{a}", "{", "}", ",", "[ab]", "[{]", "[", "\\", "?", "é", " ", "node_modules", ".git", "{a,{b}}", "x"];
const PARTS: &[&str] = &["a", "b", "src", "a.ts", "b.ts", "x", "{a}", "é", "node_modules", ".git", "ab", "{", "a}"];

/// `SELECT` lines: pattern, kind (`new`, `scope` or `exclude`), recursive, paths, and what the selector says of them.
pub fn write_selectors(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    for _ in 0..count {
        let pattern: String = (0..1 + r.below(6)).map(|_| r.pick(GLOBS)).collect();
        let (kind, recursive) = (r.pick(&["new", "scope", "exclude"]), r.below(2) == 0);
        let paths: Vec<String> = (0..12).map(|_| (0..1 + r.below(4)).map(|_| r.pick(PARTS)).collect::<Vec<_>>().join("/")).collect();
        write!(out, "SELECT\t{}\t{kind}\t{}\t{}\t", esc(pattern.as_bytes()), recursive as u8, paths.iter().map(|p| esc(p.as_bytes())).collect::<Vec<_>>().join("|")).unwrap();
        let made = match kind { "new" => Selector::new(&pattern, recursive).map(Some), "scope" => Selector::scope(&pattern, recursive).map(Some), _ => Selector::exclude(&[pattern.clone()]) };
        match made {
            Err(e) => writeln!(out, "{}", esc(e.to_string().as_bytes())).unwrap(),
            Ok(None) => writeln!(out, "none").unwrap(),
            Ok(Some(s)) => {
                let bits = |f: &dyn Fn(&[u8]) -> bool| paths.iter().map(|p| if f(p.as_bytes()) { '1' } else { '0' }).collect::<String>();
                writeln!(out, "{} {} {} {} {}", bits(&|p| s.matches(p)), bits(&|p| s.prunes(p)), s.max_depth().map_or("-".into(), |d| d.to_string()), s.mentions_node_modules() as u8, s.mentions_git() as u8).unwrap();
            }
        }
    }
    std::fs::write(path, out).unwrap();
}

/// A search of a directory tree and its median time. `FLAGS`: g(itignore) i(gnore case) m(ultiline) c(ount) f(iles) C(ontext lines, 2) 1-9 (a limit of 10 to that power, less one).
pub fn write_grep(root: &str, flags: &str, pattern: &str, runs: usize, out: &str) {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut opts = GrepOptions::compile(pattern.into(), flags.contains('i'), flags.contains('m')).unwrap();
    opts.source = None;
    opts.walk.gitignore = flags.contains('g');
    opts.max_columns = Some(512);
    if flags.contains('c') { opts.mode = Mode::Count; }
    if flags.contains('f') { opts.mode = Mode::FilesWithMatches; }
    if flags.contains('C') { opts.before = 2; opts.after = 2; }
    for c in flags.chars() { if let Some(d) = c.to_digit(10) { opts.max_count = Some(10u64.pow(d) - 1); } }
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..runs {
        let at = Instant::now();
        let got = rt.block_on(grep::grep(&Fs::native(), Path::new(root), opts.clone())).unwrap();
        times.push(at.elapsed());
        last = Some(got);
    }
    let got = last.unwrap();
    let mut text = format!("{} {} {} {} {}\n", got.total_matches, got.files_with_matches, got.files_searched, got.limit_reached as u8, got.skipped_oversized);
    for b in &got.binary_matches { writeln!(text, "binary {}", esc(b.as_bytes())).unwrap(); }
    for m in &got.matches {
        write!(text, "{} {}", esc(m.path.as_bytes()), m.count.map_or("-".into(), |n| n.to_string())).unwrap();
        shown(m, &mut text);
        text.push('\n');
    }
    times.sort();
    eprintln!("rust  {flags} {pattern}: {} matches, median {} us, best {} us", got.total_matches, times[runs / 2].as_micros(), times[0].as_micros());
    std::fs::write(out, text).unwrap();
}
