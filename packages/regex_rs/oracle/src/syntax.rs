//! `rx-oracle syntax SEED COUNT OUT`: pattern -> HIR or error text.
use crate::gen::*;
use regex_syntax::hir::*;
use std::fmt::Write;

pub const HAND: &[&str] = &[
    "", "a", "(", ")", "a)", "(a", "(a|b", "a||b", "|", "||", "()", "(|)", "(?:)", "a**", "*", "(*)", "(?i)*", "a{", "a{2", "a{2,", "a{,2}", "a{2,1}", "a{}", "a{ 2 }", "a{2 ,3 }?",
    "a{0}", "a{1}", "a{0,0}", "(?:){5}", "(?:^)*", "(?:a|b)*", "(ab|ac)", "ab|ac|ad", "(?:abc|abd)x", "foo1|foo2|bar", "[a]|b|[c-e]", r"\xFF|a", r"(?-u)\xFF|a", r"(?-u)\xFF|[\x80-\x90]",
    "[", "[]", "[]a]", "[^]a]", "[^", "[-", "[--", "[---]", "[a-", "[a-]", "[-a]", "[a--b]", "[a-z&&[^aeiou]]", "[a&&&&b]", "[&&]", "[[:alpha:]]", "[[:^alpha:]]", "[[:foo:]]", "[[:alpha]", "[:alpha:]",
    r"[\w-a]", r"[a-\w]", r"[\b]", r"[\A]", "[z-a]", r"[\d-z]", "[[a]", "[[a]]", "[a[b]", r"[\p{Foo}]", "[a-b-c]",
    "(?", "(?)", "(?i", "(?i:", "(?i)", "(?ii)", "(?i-i)", "(?--i)", "(?i-)", "(?-)", "(?-:a)", "(?z)", "(?iz)", "(?P<", "(?P<>a)", "(?P<a", "(?P<a>", "(?P<1>a)", "(?P<a-b>c)", "(?P<a>x)(?P<a>y)", "(?<a>x)(?P<b.c[0]>y)", "(?<é>x)",
    "(?=a)", "(?!a)", "(?<=a)", "(?<!a)", "( ?=a)", "(?x) a b # c\n d", "(?x)a # c", "(?x)[ a b ]", "(?x)( ?:a)", "(?x)a {2}", "(?x)[a - z]", "(?x)[a -# c\n z]", "(?x)[a- # c\n]", "(?x)\\ a\\#",
    "a\nb(", "a\nb\nc(", "(a\nb", "(?P<a>\n)(?P<a>)", "\n(", "(\n", "é(", "☃☃(\n", "\r\n(", "a\r\nb)", "(?x)\n(?i\n", r"\", r"\1", r"\8", r"\141", r"\p", r"\pN", r"\p{", r"\p{^L}", r"\P{^L}", r"\p{L}", r"\x", r"\xF", r"\x{", r"\x{}", r"\x{zz}", r"\u00", r"\U0010FFFF", r"\U00110000",
    r"(?x)\x { 6 1 }", r"(?x)\x 6 1", r"\b{start}", r"\b{end-half}", r"\b{foo}", r"\b{", r"\b{start", r"\b{ start }", r"(?x)\b{ start }", r"\b{2}", r"\b{,2}", r"\b+", r"^*", r"$+", r"^{2,5}",
    "(?i)k", "(?i)ß", "(?i)[a-z]", "(?i)[^a-z]", "(?i-u)k", "(?i)Σ", "(?-u).", "(?-u)[^a]", r"(?-u)\W", r"(?-u)\w", r"(?-u)☃", r"(?-u)[☃]", r"(?-u)\pL", r"(?-u)\b", "(?s).", "(?R).", "(?Rm)^$", "(?s-u).", "(?Rs).", r"[^\x{0}-\x{D7FF}\x{E000}-\x{10FFFF}]",
    r"[\x{D000}-\x{F000}--\x{D800}-\x{DFFF}]", r"[^\n]", r"[\s\S]", r"[^\s\S]", r"\P{any}", r"\P{any}+", r"(\P{any}|a)", "(a(b(c)))", "((a)|b)", "((a)|(b))", "(a)*", "(a){2}", "(a){0}", "(a){0,2}", "a(?i)b|c", "(?:a(?i)b)c", "(?U)a+a+?", "(?i)(?-i:a)b", "a{4294967295}", "a{4294967296}", "(?:a{4294967295}){4294967295}b",
    r"[a-c~~b-d]", r"[a-c--b]", r"[\w--\d]", r"[\w&&\d]", "(?i)[a-c&&B]", "(?i)[[:upper:]]", "(?i)[^[:upper:]]", "(?-u)[[:^alpha:]]", r"[[:word:]--_]",
];

pub fn parser(flags: &str, line_term: u8) -> regex_syntax::Parser {
    let on = |c: char| flags.contains(c);
    regex_syntax::ParserBuilder::new()
        .case_insensitive(on('i')).multi_line(on('m')).dot_matches_new_line(on('s')).swap_greed(on('U'))
        .ignore_whitespace(on('x')).crlf(on('R')).unicode(!on('B')).octal(on('O')).utf8(!on('Y')).line_terminator(line_term)
        .build()
}

fn ranges(out: &mut String, v: Vec<(u32, u32)>) {
    if v.len() > 12 {
        let mut h: u64 = 0xcbf29ce484222325;
        for (a, b) in &v { for x in [a, b] { h = (h ^ *x as u64).wrapping_mul(0x100000001b3); } }
        write!(out, "#{} {:016x}", v.len(), h).unwrap();
    } else {
        for (i, (a, b)) in v.iter().enumerate() { write!(out, "{}{:x}-{:x}", if i > 0 { "," } else { "" }, a, b).unwrap(); }
    }
}

fn dump(h: &Hir, out: &mut String) {
    let list = |tag: &str, subs: &[Hir], out: &mut String| {
        out.push_str(tag);
        for (i, s) in subs.iter().enumerate() { if i > 0 { out.push(' '); } dump(s, out); }
        out.push(')');
    };
    match h.kind() {
        HirKind::Empty => out.push('E'),
        HirKind::Literal(l) => { out.push('L'); for b in l.0.iter() { write!(out, "{b:02x}").unwrap(); } }
        HirKind::Class(Class::Unicode(c)) => { out.push_str("U["); ranges(out, c.ranges().iter().map(|r| (r.start() as u32, r.end() as u32)).collect()); out.push(']'); }
        HirKind::Class(Class::Bytes(c)) => { out.push_str("B["); ranges(out, c.ranges().iter().map(|r| (r.start() as u32, r.end() as u32)).collect()); out.push(']'); }
        HirKind::Look(l) => write!(out, "K{:x}", l.as_repr()).unwrap(),
        HirKind::Repetition(r) => {
            write!(out, "R{},{}{}(", r.min, r.max.map_or("-".into(), |m| m.to_string()), if r.greedy { "" } else { "?" }).unwrap();
            dump(&r.sub, out);
            out.push(')');
        }
        HirKind::Capture(c) => { write!(out, "P{}{}(", c.index, c.name.as_ref().map_or(String::new(), |n| format!("<{n}>"))).unwrap(); dump(&c.sub, out); out.push(')'); }
        HirKind::Concat(s) => list("S(", s, out),
        HirKind::Alternation(s) => list("A(", s, out),
    }
}

fn props(p: &Properties, out: &mut String) {
    let o = |x: Option<usize>| x.map_or("-".into(), |v| v.to_string());
    write!(out, " {} {} {:x} {:x} {:x} {:x} {:x} {} {} {} {} {}", o(p.minimum_len()), o(p.maximum_len()), p.look_set().bits, p.look_set_prefix().bits,
        p.look_set_suffix().bits, p.look_set_prefix_any().bits, p.look_set_suffix_any().bits, p.is_utf8() as u8, p.explicit_captures_len(),
        o(p.static_explicit_captures_len()), p.is_literal() as u8, p.is_alternation_literal() as u8).unwrap();
}

pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut one = |pat: &str, flags: &str, term: u8| {
        let res = match parser(flags, term).parse(pat) {
            Ok(h) => { let mut s = "+".to_string(); dump(&h, &mut s); props(h.properties(), &mut s); s }
            Err(e) => format!("!{e}"),
        };
        writeln!(out, "{}\t{}\t{}\t{}", esc(pat.as_bytes()), flags, term, esc(res.as_bytes())).unwrap();
    };
    for p in HAND { one(p, "", b'\n'); one(p, "Y", b'\n'); one(p, "xO", b'\n'); }
    let deep = |n: usize| format!("{}a{}", "(".repeat(n), ")".repeat(n));
    for n in [249, 250, 251] { one(&deep(n), "", b'\n'); }
    one(&format!("{}a{}", "[".repeat(200), "]".repeat(200)), "", b'\n');
    one(&format!("{}a{}", "[".repeat(300), "]".repeat(300)), "", b'\n');
    one(&"a?".repeat(300), "", b'\n');
    one(&format!("a{}", "*".repeat(260)), "", b'\n');
    for _ in 0..count {
        let shape = Shape { depth: r.below(4), odd: r.chance(60) };
        let p = pattern(&mut r, &shape);
        let f = flags(&mut r);
        let term = if r.chance(6) { [0, 0xFF, b'a', b'\r'][r.below(4)] } else { b'\n' };
        one(&p, &f, term);
    }
    std::fs::write(path, out).unwrap();
}
