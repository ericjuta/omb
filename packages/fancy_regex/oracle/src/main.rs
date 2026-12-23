//! Records what the real `fancy-regex` crate does, for the tests of `omb_fancy_regex`.
//! `../PARITY.md` lists the commands.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::panic::{catch_unwind, AssertUnwindSafe};

use fancy_regex::{
    Absent, Assertion, AstNode, CaptureGroupTarget, Captures, DebugRegex, Expr, Regex, RegexBuilder, RegexInput,
};

mod bench;
mod gen;

fn esc(b: &[u8]) -> String {
    let mut o = String::new();
    for &c in b {
        match c {
            b'\\' => o.push_str("\\\\"),
            32..=126 => o.push(c as char),
            _ => write!(o, "\\x{c:02X}").unwrap(),
        }
    }
    o
}

fn unesc(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let (mut o, mut i) = (Vec::new(), 0);
    while i < b.len() {
        if b[i] != b'\\' {
            o.push(b[i]);
            i += 1;
        } else if b[i + 1] == b'\\' {
            o.push(b'\\');
            i += 2;
        } else {
            o.push(u8::from_str_radix(&s[i + 2..i + 4], 16).unwrap());
            i += 4;
        }
    }
    o
}

/// Text inside a tree dump: everything but letters and digits is escaped.
fn word(s: &str) -> String {
    s.bytes().map(|c| if c.is_ascii_alphanumeric() { (c as char).to_string() } else { format!("\\x{c:02X}") }).collect()
}

fn assertion(a: &Assertion) -> String {
    let (name, crlf) = match a {
        Assertion::StartText => ("StartText", None),
        Assertion::EndText => ("EndText", None),
        Assertion::EndTextIgnoreTrailingNewlines { crlf } => ("EndTextIgnore", Some(*crlf)),
        Assertion::StartLine { crlf } => ("StartLine", Some(*crlf)),
        Assertion::StartLineOniguruma { crlf } => ("StartLineOnig", Some(*crlf)),
        Assertion::EndLine { crlf } => ("EndLine", Some(*crlf)),
        Assertion::LeftWordBoundary => ("Left", None),
        Assertion::LeftWordHalfBoundary => ("LeftHalf", None),
        Assertion::RightWordBoundary => ("Right", None),
        Assertion::RightWordHalfBoundary => ("RightHalf", None),
        Assertion::WordBoundary => ("Word", None),
        Assertion::NotWordBoundary => ("NotWord", None),
    };
    match crlf {
        Some(c) => format!("{name}:{}", c as u8),
        None => name.to_string(),
    }
}

fn dump(e: &Expr, o: &mut String) {
    let num = |n: usize| if n == usize::MAX { "-".to_string() } else { n.to_string() };
    let kids: Vec<&Expr> = e.children_iter().collect();
    let mut names: Vec<&Expr> = kids;
    let head = match e {
        Expr::Empty => "empty".into(),
        Expr::Any { newline, crlf } => format!("any:{}{}", *newline as u8, *crlf as u8),
        Expr::Assertion(a) => format!("as:{}", assertion(a)),
        Expr::GeneralNewline { unicode } => format!("nl:{}", *unicode as u8),
        Expr::Literal { val, casei } => format!("lit:{}:{}", *casei as u8, word(val)),
        Expr::Concat(_) => "cat".into(),
        Expr::Alt(_) => "alt".into(),
        Expr::Group(_) => "grp".into(),
        Expr::LookAround(_, l) => format!("{l:?}"),
        Expr::Repeat { lo, hi, greedy, .. } => format!("rep:{}:{}:{}", num(*lo), num(*hi), *greedy as u8),
        Expr::Delegate { inner, casei } => format!("del:{}:{}", *casei as u8, word(inner)),
        Expr::Backref { group, casei } => format!("ref:{group}:{}", *casei as u8),
        Expr::BackrefWithRelativeRecursionLevel { group, relative_level, casei } => {
            format!("refl:{group}:{relative_level}:{}", *casei as u8)
        }
        Expr::AtomicGroup(_) => "atom".into(),
        Expr::KeepOut => "K".into(),
        Expr::ContinueFromPreviousMatchEnd => "G".into(),
        Expr::BackrefExistsCondition { group, relative_recursion_level } => match relative_recursion_level {
            Some(l) => format!("has:{group}:{l}"),
            None => format!("has:{group}:-"),
        },
        Expr::Conditional { .. } => "if".into(),
        Expr::SubroutineCall(g) => format!("call:{g}"),
        Expr::BacktrackingControlVerb(v) => format!("verb:{v:?}"),
        Expr::Absent(Absent::Repeater(_)) => "absrep".into(),
        Expr::Absent(Absent::Expression { .. }) => "absexp".into(),
        Expr::Absent(Absent::Stopper(_)) => "absstop".into(),
        Expr::Absent(Absent::Clear) => "absclear".into(),
        Expr::DefineGroup { .. } => "def".into(),
        Expr::AstNode(AstNode::SubroutineCall(t), at) => {
            names = Vec::new();
            match t {
                CaptureGroupTarget::ByNumber(n) => format!("callto:{at}:{n}"),
                CaptureGroupTarget::ByName(n) => format!("callto:{at}:{}", word(n)),
                CaptureGroupTarget::Relative(n) => format!("callto:{at}:{n:+}"),
            }
        }
        Expr::AstNode(..) => "?".into(),
    };
    o.push_str(&head);
    if !names.is_empty() {
        o.push('(');
        for (i, k) in names.iter().enumerate() {
            if i > 0 {
                o.push(' ');
            }
            dump(k, o);
        }
        o.push(')');
    }
}

fn tree_line(pattern: &str, flags: u32) -> String {
    let result = match Expr::parse_tree_with_flags(pattern, flags) {
        Err(e) => format!("!{}", esc(e.to_string().as_bytes())),
        Ok(t) => {
            let mut o = String::new();
            dump(&t.expr, &mut o);
            let refs: Vec<String> = t.backrefs.iter().map(|g| g.to_string()).collect();
            let mut names: Vec<String> = t.named_groups.iter().map(|(n, g)| format!("{}:{g}", word(n))).collect();
            names.sort();
            write!(o, " {} {} {}", refs.join(","), names.join(","), t.contains_subroutines as u8).unwrap();
            o
        }
    };
    format!("{}\t{flags}\t{result}", esc(pattern.as_bytes()))
}

fn build(pattern: &str, opts: &str) -> Option<fancy_regex::Result<Regex>> {
    let mut parts = opts.split(',');
    let letters = parts.next().unwrap();
    let on = |c: char| letters.contains(c);
    if on('!') {
        return None;
    }
    let mut b = RegexBuilder::new(pattern);
    b.case_insensitive(on('i')).multi_line(on('m')).dot_matches_new_line(on('s')).ignore_whitespace(on('x'));
    b.crlf(on('R')).unicode_mode(!on('B')).oniguruma_mode(on('O')).ignore_numbered_groups_when_named_groups_exist(on('N'));
    b.find_not_empty(on('E')).disallow_empty_match_at_eof_after_newline(on('Z')).allow_input_assertion_overrides(on('A'));
    for p in parts {
        let n = p[1..].parse().unwrap();
        match &p[..1] {
            "b" => b.backtrack_limit(n),
            "l" => b.delegate_size_limit(n),
            _ => b.delegate_dfa_size_limit(n),
        };
    }
    Some(b.build())
}

fn program_line(pattern: &str, opts: &str) -> Option<String> {
    let result = match build(pattern, opts)? {
        Err(e) => format!("!{}", esc(e.to_string().as_bytes())),
        Ok(re) => {
            let text = DebugRegex(&re).to_string();
            // Rust picks these escapes by properties of the character, which the test does not repeat.
            if text.contains("\\u{") {
                return None;
            }
            let mut lines: Vec<String> = Vec::new();
            for l in text.split('\n') {
                // A class may hold a line break of its own, so only the expected number starts a step.
                match l.trim_start().strip_prefix(&format!("{}: ", lines.len())) {
                    Some(step) => lines.push(step.to_string()),
                    None if lines.is_empty() => lines.push(l.to_string()),
                    None => {
                        let last = lines.last_mut().unwrap();
                        last.push('\n');
                        last.push_str(l);
                    }
                }
            }
            if let Some(last) = lines.last_mut() {
                last.truncate(last.trim_end_matches('\n').len());
            }
            for l in &mut lines {
                // The groups of this engine are never read.
                if l.starts_with("AbsentRepeater") {
                    l.truncate(l.find(", capture_groups").unwrap());
                }
            }
            if lines.len() > 400 {
                return None;
            }
            esc(lines.join(" ; ").as_bytes())
        }
    };
    Some(format!("{}\t{opts}\t{result}", esc(pattern.as_bytes())))
}

fn span(m: Option<(usize, usize)>) -> String {
    m.map_or("-".into(), |(a, b)| format!("{a}-{b}"))
}

fn groups(c: &Captures<'_, str>) -> String {
    c.iter().map(|m| span(m.map(|m| (m.start(), m.end())))).collect::<Vec<_>>().join(",")
}

const TEMPLATES: [&str; 6] = ["<$0>", "$1", "[${1}$$x$n]", "$1a$2", "${n}-", "plain"];

/// `spec` is `start from to flags`, as the patched crate logs it.
fn search_line(pattern: &str, opts: &str, hay: &str, spec: &str) -> Option<String> {
    let re = match build(pattern, opts)? {
        Ok(re) => re,
        Err(_) => return None,
    };
    let f: Vec<&str> = spec.split(' ').collect();
    let n = |i: usize| f[i].parse::<usize>().unwrap();
    let input = || {
        let on = |c: char| f[3].contains(c);
        RegexInput::new(hay)
            .from_pos(n(0))
            .range(n(1)..n(2))
            .anchored(on('a'))
            .start_text(!on('s'))
            .end_text(!on('e'))
            .continue_from_previous_match_end(!on('c'))
    };
    let run = || {
        let mut all = Vec::new();
        for c in re.captures_iter_input(input()) {
            // `(?<=\\Ka)` matches without moving on, and the iterator never ends.
            if all.len() > hay.len() + 1 {
                return None;
            }
            all.push(match c {
                Ok(c) => groups(&c),
                Err(e) => format!("!{e}"),
            });
        }
        let mut finds = Vec::new();
        for m in re.find_iter_input(input()) {
            finds.push(match m {
                Ok(m) => span(Some((m.start(), m.end()))),
                Err(e) => format!("!{e}"),
            });
        }
        let is = match re.is_match_input(input()) {
            Ok(b) => (b as u8).to_string(),
            Err(e) => format!("!{e}"),
        };
        let mut split = Vec::new();
        for p in re.splitn(hay, 3) {
            split.push(match p {
                Ok(p) => p.len().to_string(),
                Err(e) => format!("!{e}"),
            });
        }
        let template = TEMPLATES[(hay.len() + pattern.len()) % TEMPLATES.len()];
        let replaced = match re.try_replacen(hay, 2, template) {
            Ok(s) => esc(s.as_bytes()),
            Err(e) => format!("!{e}"),
        };
        Some(format!("{}\t{}\t{is}\t{}\t{template}\t{replaced}", all.join(";"), finds.join(";"), split.join(",")))
    };
    let out = catch_unwind(AssertUnwindSafe(run)).ok()??;
    Some(format!("{}\t{opts}\t{}\t{spec}\t{out}", esc(pattern.as_bytes()), esc(hay.as_bytes())))
}

fn save(path: &str, lines: impl IntoIterator<Item = String>) {
    let mut out = String::new();
    let mut n = 0;
    for l in lines {
        out.push_str(&l);
        out.push('\n');
        n += 1;
    }
    std::fs::write(path, out).unwrap();
    eprintln!("{path}: {n}");
}

/// Cases that neither upstream's tests nor random patterns reach.
fn extra() -> Vec<String> {
    let mut out: Vec<String> = [
        r"(?<=\w{1,200}a)b", r"(?<=\w{1,20}a)b", r"(?<=\p{L}{1,90})b", r"(?<=\p{L}{1,62})b", r"(?<=\p{L}{1,63}$)(?m:^)b", r"a{4294967296}(?=x)", r"a{4294967296}", r"(?:\w{1000}){1000}",
        r"(?!a)(?:\w{1000}){1000}", r"(?<=(?:\w{1000}){1000})a", r"(?<=a{4294967296,})b", r"\p{GREEK}(?!a)", "\\p{Gree\u{212A}}", r"(?!a)[z-a]", r"(?<=a+[z-a])b",
        r"\k<99999999999999999999>", r"\99999999999999999999", r"(a)\2", r"\g<+99999999999999999999>", r"(?<a>x)(?<a>y)\k<a>",
        r"(?(9)a|b)", r"\b{end-half}(?(2)\b{end-half}|\w(?<=. )\W*)", r"(?(2)a|b)+?(c)*", r"(?<=(a)|b(c)+)\1?", r"(?<=(a+)(b+))c\1", r"(?i)(ß)\1", r"(?i)(ſ)\1", r"(?i)(k)\1", r"(?#\", r"(?x) a # b", r"(?<é1>a)\k<é1>",
        r"\b{ start }", r"(?x)\b{ start }a", r"\B{start}", r"\b{é}", r"\x{ 41 }", r"(?x)\x{ 4 1 }", r"\x{110000}", r"\ud800", r"\x{123456789}", r"(?i)\R(?!a)",
        r"(?:a|b)\K(?:a|b)(?=a)", r"(?(1)(?:a|b))(c)", r"()\1*?a", r"(?:()|a)+?\1b", r"(?>(a)|b)*\1", r"(?:(?>a*)b?)*+c",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    for n in [62, 63, 64] {
        out.push(format!("{}a{}", "(".repeat(n), ")".repeat(n)));
        out.push(format!("{}a{}(?!b)", "(?:".repeat(n), ")".repeat(n)));
    }
    out
}

/// Everything upstream's tests parse, compile and search, as logged by a patched crate.
fn suite(log: &str, dir: &str) {
    let text = std::fs::read_to_string(log).unwrap();
    let (mut trees, mut programs, mut searches) = (BTreeSet::new(), BTreeSet::new(), BTreeSet::new());
    let clean = |o: &str| o.replace('K', "");
    for l in text.lines() {
        let f: Vec<&str> = l.split('\t').collect();
        let pattern = String::from_utf8(unesc(f[1])).unwrap();
        // Two tests feed patterns of 100 kB and more; their limits have tests of their own.
        if pattern.len() > 3000 {
            continue;
        }
        match f[0] {
            "P" => {
                trees.insert(tree_line(&pattern, f[2].parse().unwrap()));
            }
            "C" => {
                programs.extend(program_line(&pattern, &clean(f[2])));
            }
            _ => {
                let Ok(hay) = String::from_utf8(unesc(f[3])) else { continue };
                if hay.len() <= 3000 {
                    searches.extend(search_line(&pattern, &clean(f[2]), &hay, f[4]));
                }
            }
        }
    }
    for p in extra() {
        trees.insert(tree_line(&p, 32));
        programs.extend(program_line(&p, ""));
        for hay in ["", "ab", "aab", "abcab", "ssſs", "kK\u{212a}k", "ßẞß", "xyy", "\r\naé\n"] {
            searches.extend(search_line(&p, "", hay, &format!("0 0 {} ----", hay.len())));
        }
    }
    save(&format!("{dir}/suite_trees.txt"), trees);
    save(&format!("{dir}/suite_programs.txt"), programs);
    save(&format!("{dir}/suite_searches.txt"), searches);
}

fn random(seed: u64, count: u64, dir: &str) {
    let mut r = gen::Rng::new(seed);
    let (mut trees, mut programs, mut searches) = (Vec::new(), Vec::new(), Vec::new());
    for _ in 0..count {
        let (pattern, opts) = (gen::pattern(&mut r), gen::options(&mut r));
        if std::env::var("FRX_TRACE").is_ok() {
            eprintln!("{pattern:?} {opts}");
        }
        let flags = [('i', 1), ('m', 2), ('s', 4), ('x', 16), ('O', 64), ('R', 128), ('N', 256)]
            .iter()
            .filter(|(c, _)| opts.contains(*c))
            .fold(32, |a, (_, b)| a | b);
        trees.push(tree_line(&pattern, flags));
        programs.extend(program_line(&pattern, &opts));
        for _ in 0..3 {
            let hay = gen::hay(&mut r);
            let spec = gen::spec(&mut r, &hay);
            searches.extend(search_line(&pattern, &opts, &hay, &spec));
        }
    }
    save(&format!("{dir}/trees.txt"), trees);
    save(&format!("{dir}/programs.txt"), programs);
    save(&format!("{dir}/searches.txt"), searches);
}

fn main() {
    std::panic::set_hook(Box::new(|_| {}));
    let a: Vec<String> = std::env::args().collect();
    match a[1].as_str() {
        "suite" => suite(&a[2], &a[3]),
        "random" => random(a[2].parse().unwrap(), a[3].parse().unwrap(), &a[4]),
        "bench" => bench::run(),
        other => panic!("unknown command {other}"),
    }
}
