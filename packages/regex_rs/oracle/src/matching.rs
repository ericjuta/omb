//! `rx-oracle matching|sets|sizes SEED COUNT OUT`: what the `regex` crate finds.
use crate::gen::*;
use regex::{bytes, RegexBuilder};
use std::fmt::Write;

const HAND: &[(&str, &str, &[u8])] = &[
    ("(|a)*", "", b"aaa"), ("(|a)+", "", b"aaa"), ("(a|ab)(c|bcd)(d*)", "", b"abcd"), ("(a*)*", "", b"b"), ("(a*)+", "", b"aa"), ("(?:a*)*?", "", b"aab"),
    (r"(?:\b|%)+", "", b"z%"), (r"\b\w+\b", "", "héllo wörld".as_bytes()), (r"\B", "", "a☃b".as_bytes()), (r"(?-u:\B)", "", "a☃".as_bytes()), (r"(?-u:\B)", "Y", "a☃".as_bytes()),
    ("", "", "☃é".as_bytes()), ("", "Y", "☃é".as_bytes()), ("a*", "Y", b"\xFFa\xFF"), (r"(?-u)\w+|.", "Y", b"\xFFab\xFF\xE2\x98\x83"), ("(?m)^", "", b"a\nb\n"), ("(?m)$", "", b"a\nb\n"), ("(?mR)^", "", b"a\r\nb\rc\n"), ("(?mR)$", "", b"a\r\nb\rc\n"),
    ("foo$", "", b"foofoo"), ("(foo|foobar)$", "", b"xfoobar"), (r"a+$", "", b"aaba"), (r"\A\s*(\w+)\s*\z", "", b"  hi "), ("(?s)(.*)b(.*)", "", b"abcb\nab"), ("(a)|(b)|(c)", "", b"cab"), ("(?:(a)|b)*", "", b"ab"), ("(?:(a)|(b))+", "", b"abba"),
    (r"[\x{D7FF}-\x{E000}]+", "", "\u{D7FF}\u{E000}".as_bytes()), (r"[^\x{0}-\x{D7FF}\x{E000}-\x{10FFFF}]", "", "a\u{D7FF}\u{E000}b".as_bytes()), ("ab|a", "", b"ab"), ("a|ab", "", b"ab"), ("(ab|a)c?", "", b"abc"), ("(?i)straße", "", "STRAßE".as_bytes()), ("(?i)k+", "", "kK\u{212A}".as_bytes()),
    (r"\b{start}\w", "", "ab cd é".as_bytes()), (r"\w\b{end}", "", b"ab cd"), (r"\b{start-half}.", "", b"ab ,c"), (r".\b{end-half}", "", b"ab ,c"), (r"(\d{4})-(\d{2})", "", b"on 2024-05 and 2025-06"), ("a{2,3}?", "", b"aaaaa"), ("(a{2,3}?)$", "", b"aaaaa"), ("[^a]*a", "", b"bbbabba"), ("(?U)a+", "", b"aaa"),
    ("[a&&b]||c", "", "☃".as_bytes()), (r"\z\b{end}", "Y", b"\xCE\xB2\x80\x80"), (r"\<", "Y", b"a\xC3\xA9\x80_-"),
    ("x*", "", b"axb"), ("(?:x|)", "", b"axx"), ("abc|abd|ab", "", b"ab abd abc"), ("sam|samwise", "", b"samwise"), ("samwise|sam", "", b"samwise sam"), (r"\P{any}", "", b"abc"), (r"a\P{any}|b", "", b"ab"), ("$^", "", b""), ("^$", "", b"a"), (r"\z\A", "", b""),
];
const TEMPLATES: &[&str] = &["$1", "[$0]", "${1}x", "$1x", "$$", "$", "a$", "${n1}-$n2", "${", "${}", "${1", "$n1$1", "<$2$1>", "${01}", "${+1}", "$é", "${é}", "x", "", "$ $-"];

fn bytes_re(p: &str, f: &str) -> Result<bytes::Regex, regex::Error> {
    let on = |c| f.contains(c);
    bytes::RegexBuilder::new(p).case_insensitive(on('i')).multi_line(on('m')).dot_matches_new_line(on('s')).swap_greed(on('U'))
        .ignore_whitespace(on('x')).crlf(on('R')).unicode(!on('B')).octal(on('O')).line_terminator(if on('Z') { 0 } else { b'\n' }).build()
}
fn text_builder(p: &str, f: &str) -> RegexBuilder {
    let on = |c| f.contains(c);
    let mut b = RegexBuilder::new(p);
    b.case_insensitive(on('i')).multi_line(on('m')).dot_matches_new_line(on('s')).swap_greed(on('U'))
        .ignore_whitespace(on('x')).crlf(on('R')).unicode(!on('B')).octal(on('O')).line_terminator(if on('Z') { 0 } else { b'\n' });
    b
}

fn span(out: &mut String, m: Option<(usize, usize)>) {
    match m { Some((a, b)) => write!(out, "{a}-{b}").unwrap(), None => out.push('-') }
}

macro_rules! answers {
    ($re:expr, $hay:expr, $tpl:expr, $start:expr, $to_bytes:expr) => {{
        let (re, hay) = (&$re, $hay);
        let mut all = String::new();
        for (i, c) in re.captures_iter(hay).enumerate() {
            if i > 0 { all.push(';'); }
            for g in 0..c.len() { if g > 0 { all.push(','); } span(&mut all, c.get(g).map(|m| (m.start(), m.end()))); }
        }
        let found: Vec<_> = re.find_iter(hay).map(|m| (m.start(), m.end())).collect();
        let caps: Vec<_> = re.captures_iter(hay).map(|c| { let m = c.get(0).unwrap(); (m.start(), m.end()) }).collect();
        assert_eq!(found, caps);
        let mut at = String::new();
        span(&mut at, re.find_at(hay, $start).map(|m| (m.start(), m.end())));
        let split: Vec<String> = re.split(hay).map(|p| $to_bytes(p).len().to_string()).collect();
        let splitn: Vec<String> = re.splitn(hay, 2).map(|p| $to_bytes(p).len().to_string()).collect();
        let short = re.shortest_match(hay).map_or("-".to_string(), |x| x.to_string());
        let rep = re.replacen(hay, 2, $tpl);
        format!("{all}\t{at}\t{short}\t{}\t{}\t{}\t{}", split.join(","), splitn.join(","), esc($to_bytes(&*rep)),
            re.static_captures_len().map_or("-".into(), |x| x.to_string()))
    }};
}

pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut cases: Vec<(String, String, Vec<Vec<u8>>)> = HAND.iter().map(|&(p, f, h)| (p.into(), f.into(), vec![h.to_vec()])).collect();
    while cases.len() < count + HAND.len() {
        let shape = Shape { depth: r.below(4), odd: false };
        let p = pattern(&mut r, &shape);
        let mut f = flags(&mut r);
        if r.chance(5) { f.push('Z'); }
        let bytes = f.contains('Y');
        if (bytes && bytes_re(&p, &f).is_err()) || (!bytes && text_builder(&p, &f).build().is_err()) { continue; }
        let hays = (0..4).map(|i| { let mut h = haystack(&mut r, bytes); if i == 3 { let more = haystack(&mut r, bytes); let n = 2 + r.below(12); for _ in 0..n { h.extend_from_slice(&more); } } h }).collect();
        cases.push((p, f, hays));
    }
    for (p, f, hays) in cases {
        for hay in hays {
            let tpl = r.pick(TEMPLATES);
            let mut start = r.below(hay.len() + 1);
            let line = if f.contains('Y') {
                answers!(bytes_re(&p, &f).unwrap(), &hay[..], tpl.as_bytes(), start, |x: &[u8]| x.to_vec())
            } else {
                let s = std::str::from_utf8(&hay).unwrap();
                while !s.is_char_boundary(start) { start -= 1; }
                answers!(text_builder(&p, &f).build().unwrap(), s, tpl, start, |x: &str| x.as_bytes().to_vec())
            };
            writeln!(out, "{}\t{}\t{}\t{}\t{}\t{}", esc(p.as_bytes()), f, esc(&hay), start, esc(tpl.as_bytes()), line).unwrap();
        }
    }
    std::fs::write(path, out).unwrap();
}

pub fn sets(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut n = 0;
    while n < count {
        let k = r.below(6);
        let shape = Shape { depth: r.below(3), odd: false };
        let ps: Vec<String> = (0..k).map(|_| pattern(&mut r, &shape)).collect();
        let bytes = r.chance(50);
        let hay = haystack(&mut r, bytes);
        let got: Vec<usize> = if bytes {
            let Ok(s) = bytes::RegexSet::new(&ps) else { continue };
            assert_eq!(s.is_match(&hay), s.matches(&hay).matched_any());
            s.matches(&hay).into_iter().collect()
        } else {
            let Ok(s) = regex::RegexSet::new(&ps) else { continue };
            s.matches(std::str::from_utf8(&hay).unwrap()).into_iter().collect()
        };
        let ps: Vec<String> = ps.iter().map(|p| esc(p.as_bytes())).collect();
        let got: Vec<String> = got.iter().map(|i| i.to_string()).collect();
        writeln!(out, "{}\t{}\t{}\t{}\t{}", if bytes { "Y" } else { "" }, esc(&hay), got.join(","), k, ps.join("\t")).unwrap();
        n += 1;
    }
    std::fs::write(path, out).unwrap();
}

/// The smallest size limit each pattern compiles under.
pub fn sizes(seed: u64, count: usize, path: &str) {
    const HAND: &[&str] = &["a", "", "abc", "[a-z]", "a+", "(a)", ".", r"\w", r"\w+", r"\W", r"\d", r"\s", r"\pL", r"\p{Greek}", r"(?i)\w{3}", r"\w{10}", "(?:foo|bar|quux)x", "foo|foobar|foo|bar|b", "(foo|foobar|foo|b|ba)", r"[^\n]*", r"\b\w+\b", "a{100}", "(a{3}){4}", "a{2,5}", "(?:a|b*)*", r"^\p{L}+$", r"[\p{Han}\p{Hiragana}]", "(?s).{20}", "[a-c]|foo|x*", r"\P{any}", "(?i)hello world", "(?:|a)+", r"(\pL|\d)*?x", "(ab|a|abc|a)*"];
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut pats: Vec<(String, String)> = HAND.iter().flat_map(|p| [(p.to_string(), "".to_string()), (p.to_string(), "Y".into())]).collect();
    while pats.len() < count + 2 * HAND.len() {
        let shape = Shape { depth: r.below(4), odd: false };
        let p = pattern(&mut r, &shape);
        let f = flags(&mut r);
        if (if f.contains('Y') { bytes_re(&p, &f).is_ok() } else { text_builder(&p, &f).build().is_ok() }) { pats.push((p, f)); }
    }
    for (p, f) in pats {
        let ok = |limit: usize| {
            if f.contains('Y') {
                let on = |c| f.contains(c);
                bytes::RegexBuilder::new(&p).case_insensitive(on('i')).multi_line(on('m')).dot_matches_new_line(on('s')).swap_greed(on('U'))
                    .ignore_whitespace(on('x')).crlf(on('R')).unicode(!on('B')).octal(on('O')).size_limit(limit).build().is_ok()
            } else { text_builder(&p, &f).size_limit(limit).build().is_ok() }
        };
        let (mut lo, mut hi) = (0, 10 << 20); // lo is where it may fail, hi where it works
        if ok(0) { hi = 0; }
        while lo + 1 < hi { let mid = (lo + hi) / 2; if ok(mid) { hi = mid } else { lo = mid } }
        writeln!(out, "{}\t{}\t{}", esc(p.as_bytes()), f, hi).unwrap();
    }
    std::fs::write(path, out).unwrap();
}
