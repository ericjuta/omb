//! `pcre2-oracle SEED COUNT OUT`: what omp's own PCRE2 wrapper finds. Copy upstream's
//! `crates/xfs/src/grep/pcre.rs` to `src/pcre.rs` first and build with `PCRE2_SYS_STATIC=1`.
//! `pcre2-oracle crlf SEED COUNT OUT`: the same for UTF patterns without JIT where CR, LF and CRLF all
//! end lines, with many lines and more of what refers to groups. PCRE2 10.46 can report an error it has
//! no text for, on which upstream's `pcre.rs` panics.
//! `pcre2-oracle uppercase OUT` writes the ranges of characters Rust calls uppercase.
//! `pcre2-oracle bench` times searches. With the PCRE2 10.46 of `pcre2-sys` some seeds crash it; `../PARITY.md` says how to build it with the PCRE2 here.
#[allow(dead_code)]
mod pcre;
use grep_matcher::{Captures, Matcher};
use pcre::RegexMatcherBuilder;
use std::fmt::Write;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 >> 8
    }
    fn below(&mut self, n: usize) -> usize { (self.next() % n as u64) as usize }
    fn pick<T: Copy>(&mut self, from: &[T]) -> T { from[self.below(from.len())] }
}

/// Hand-picked patterns (joined by a newline when there are several), flags and haystacks.
const HAND: &[(&str, &str, &[u8])] = &[
    ("b.rd", "", b"a bird flew"), ("zzz", "", b"a bird flew"), ("abc", "c", b"xABC"), (r"(\w+)-(\d+)", "", b"foo-42"), (".", "u", b"\xff\xfe"), (".", "u", b"\xff\xfea"),
    (r"(?<=foo)bar", "up", b"foobar"), (r"(?<!foo)bar", "up", b"foobar bar"), (r"foo(?=bar)", "up", b"foo foobar"), (r"(\w)\1", "up", b"abccd"), (r"(?<y>\d{4})-(?<m>\d\d)", "up", b"on 2024-05"),
    (r"\d", "u", "\u{663}".as_bytes()), (r"\d", "ua", "\u{663}7".as_bytes()), (r"\w+", "u", "héllo wörld".as_bytes()), (r"\w+", "", "héllo".as_bytes()), (r"\w+", "p", "héllo".as_bytes()), (".", "p", b"\xff"), ("é", "p", b"ab\xff\xc3\xa9"), ("É", "uc", "é".as_bytes()),
    ("abc", "s", b"ABC"), ("aBc", "s", b"ABC aBc"), (r"\Wabc", "s", b" ABC"), (r"\W\Eé", "s", " É".as_bytes()), ("É", "su", "é É".as_bytes()), (r"\Éx", "su", "Éx ÉX".as_bytes()), ("ä\\", "su", "ä\\".as_bytes()), ("ǅ", "su", "ǆ".as_bytes()), ("ⅷ", "su", "Ⅷ".as_bytes()), ("\u{a7ce}x", "su", "\u{a7ce}X \u{a7ce}x".as_bytes()), ("x\u{16ea0}", "s", "X\u{16ea0} x\u{16ea0}".as_bytes()), (r"\\É", "su", r"\é \É".as_bytes()),
    ("foo", "w", b"afoo foo"), ("foo|bar", "w", b"foob bar"), ("foo", "l", b"foo bar\nfoo\n"), ("foo|bar", "lw", b"xbar\nbar"), ("a.c", "f", b"abc a.c"), (r"(a)[b]{c}|^$#-\d", "f", br"x(a)[b]{c}|^$#-\d"), ("é+", "fu", "ééé é+".as_bytes()),
    ("a\nb\nab", "", b"ab"), ("ab\nb", "", b"ab"), ("(a)\n(b)", "", b"ba"), ("\u{0}", "", b"abc"),
    ("^b$", "", b"a\nb\nc"), ("^b$", "m", b"a\nb\nc"), ("^b$", "mr", b"a\r\nb\r\nc"), ("^b$", "m", b"a\r\nb\r\nc"), ("a.b", "", b"a\nb"), ("a.b", "d", b"a\nb"), ("a.b", "r", b"a\rb"), ("a$", "r", b"a\r\n"), (r"a\Rb", "", b"a\r\nb"), (r"a\Nb", "r", b"a\rb axb"),
    (r"(?|(a)|(b))\1", "", b"abb"), (r"(?J)(?<n>a)|(?<n>b)", "", b"b"), (r"(?>a+)b", "", b"aaab"), (r"a++b", "", b"aaab"), (r"^(?:(a)|b)*$", "", b"ab"), (r"(?R)?x", "", b"xx"), (r"^(\((?:[^()]|(?1))*\))$", "", b"(a(b)c)"), (r"foo\Kbar", "", b"foobar"), (r"(?i)straße", "u", "STRAßE".as_bytes()), (r"\p{Greek}+", "u", "abγδ".as_bytes()), (r"\X", "u", "e\u{301}x".as_bytes()), (r"\bfoo\b", "u", "éfoo foo".as_bytes()),
    ("", "", b""), ("", "", b"ab"), ("x*", "", b"ab"), (r"\z", "", b"ab"), ("a|", "", b"ba"), (r"\C", "p", "é".as_bytes()), (r"a\Cb", "u", b"axb"), (r"(*UTF)é", "", "é".as_bytes()), (r"(*LIMIT_MATCH=5)a*b", "", b"aaaaaaaaaaaaaaaac"), (r"(*NO_JIT)ab", "", b"ab"),
    ("(", "", b""), (")", "", b""), ("[", "", b""), ("[z-a]", "", b""), ("*a", "", b""), (r"\", "", b""), (r"(?<n>a)(?<n>b)", "", b""), (r"\1", "", b"a"), (r"(?<=a+)b", "", b""), (r"(?<=a{1,3})b", "", b"aab"), (r"\p{Nope}", "u", b""), ("a{99999}", "", b""), (r"(?P<1a>x)", "", b""), (r"(?&x)", "", b""), (r"\x{110000}", "u", b""), (r"\x{d800}", "u", b""), ("(?z)", "", b""), ("(?", "", b""), ("[[:foo:]]", "", b""), (r"\g{5}", "", b""), (r"\k<x>", "", b""), (r"(?(1)a|b|c)", "", b""), (r"\N{U+41}", "u", b"A"), (r"\N{U+41}", "", b"A"), (r"\c", "", b""), ("(?C300)", "", b""), (r"(*FOO)", "", b""), (r"(?[a])", "", b""),
    (r"^(a+)+$", "", b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab"), (r"(x+x+)+y", "u", b"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"),
];

const ATOMS: &[&str] = &[
    "a", "b", "c", "é", "ß", "K", "A", "foo", "bar", ".", r"\w", r"\d", r"\s", r"\W", r"\D", r"\b", r"\B", "^", "$", "[ab]", "[^a]", "[a-c]", r"[\w-]", r"[[:alpha:]]", r"\1", r"\2", r"\p{L}", r"\p{Lu}", r"\x{e9}", r"\R", r"\h", r"\N", r"\K", r"\A", r"\z", r"\Z", " ", "-", r"\.", "\n", r"\n", "١", "}", "]",
];
const OPEN: &[&str] = &["(", "(", "(?:", "(?=", "(?!", "(?<=", "(?<!", "(?>", "(?<n>", "(?i:", "(?s:", "(?m:", "(?|"];
/// What could notice something added to the pattern.
const DELICATE: &[&str] = &[
    "^", "^", "^", "$", "(?R)", "(?R)?", "(?1)", "(?-1)", "(?+1)", "(?&n)", r"\g{-1}", r"\g{1}", r"\k<n>", "(?(1)a|b)", "(?(n)b|a)", "(?(R)a|b)", "(?(<n>)^)", "(?|(a)|(b)|^)",
    "(*PRUNE)", "(*SKIP)", "(*THEN)", "(*COMMIT)", "(*ACCEPT)", "(*FAIL)", "(*MARK:m)", "(?i)", "(?-i)", "(?s)", "(?-m)", "(?x)", "(?J)", "(?(DEFINE)(?<n>a))", r"\K", r"\G", r"(?<=^)", r"(?<=\R)", "(?=^)", "(?<=a{0,2})", "(?<=^a)", "(?<=^a)", "(?<=^foo)", "(?<!^)", "(?<=^.{1,3})", "(?<=(?<=^)a)",
];
const LINES: &[&[u8]] = &[b"\r\n", b"\r", b"\n", b"\r\n", b"\n\r", b"a", b"b", b"ab", b"foo", b"y", b" ", "é".as_bytes(), "☃".as_bytes(), b"\xff", b"\x85", "\u{2028}".as_bytes()];
const REPEAT: &[&str] = &["*", "+", "?", "*?", "+?", "??", "*+", "++", "{2}", "{1,3}", "{0,2}?", "{,2}"];
const PIECES: &[&[u8]] = &[b"a", b"b", b"c", b"ab", b"foo", b"bar", b"A", b"K", b"k", b" ", b"-", b".", b"\n", b"\r\n", b"\r", b"1", b"42", b"}", b"]", "é".as_bytes(), "É".as_bytes(), "ß".as_bytes(), "١".as_bytes(), "☃".as_bytes(), "\u{212a}".as_bytes(), b"\xff", b"\xc3", b"\x80"];
const FLAGS: &str = "cswflmdrpuaj";

fn random_pattern(r: &mut Rng, depth: usize, delicate: bool, out: &mut String) {
    for i in 0..1 + r.below(4) {
        if i > 0 && r.below(6) == 0 { out.push('|'); }
        if depth > 0 && r.below(3) == 0 {
            out.push_str(r.pick(OPEN));
            random_pattern(r, depth - 1, delicate, out);
            if r.below(40) > 0 { out.push(')'); }
        } else if delicate && r.below(3) == 0 { out.push_str(r.pick(DELICATE)); } else { out.push_str(r.pick(ATOMS)); }
        if r.below(3) == 0 { out.push_str(r.pick(REPEAT)); }
    }
}

fn random_haystack(r: &mut Rng) -> Vec<u8> {
    let valid = r.below(3) > 0;
    let mut out = Vec::new();
    for _ in 0..r.below(12) { out.extend(r.pick(if valid { &PIECES[..PIECES.len() - 3] } else { PIECES })); }
    out
}

fn esc(b: &[u8]) -> String {
    let mut out = String::new();
    for &c in b {
        match c { b' '..=b'~' if c != b'\\' => out.push(c as char), _ => write!(out, "\\x{c:02X}").unwrap() }
    }
    out
}

fn answer(patterns: &str, flags: &str, hay: &[u8], start: usize) -> String {
    let on = |c| flags.contains(c);
    let mut b = RegexMatcherBuilder::new();
    b.caseless(on('c')).case_smart(on('s')).word(on('w')).fixed_strings(on('f')).whole_line(on('l')).multi_line(on('m')).dotall(on('d'))
        .crlf(on('r')).utf(on('p')).ucp(on('u')).ascii_bsd(on('a')).jit_if_available(on('j'));
    let list: Vec<&str> = if patterns == "\0" { vec![] } else { patterns.split('\n').collect() };
    let m = match b.build_many(&list) { Ok(m) => m, Err(e) => return format!("E {e}") };
    let mut caps = m.new_captures().unwrap();
    let mut out = format!("{} {} ", m.capture_count(), m.capture_index("n").map_or("-".into(), |i| i.to_string()));
    match m.captures_at(hay, start, &mut caps) {
        Err(e) => write!(out, "M {e}").unwrap(),
        Ok(false) => out.push('-'),
        Ok(true) => for i in 0..caps.len() {
            if i > 0 { out.push(','); }
            match caps.get(i) { Some(g) => write!(out, "{}-{}", g.start(), g.end()).unwrap(), None => out.push('-') }
        },
    }
    out
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["uppercase", path] => {
            let mut out = String::new();
            let mut from = None;
            for c in (0..=char::MAX as u32 + 1).filter(|c| !(0xD800..0xE000).contains(c)) {
                match (char::from_u32(c).is_some_and(char::is_uppercase), from) {
                    (true, None) => from = Some(c),
                    (false, Some(first)) => { writeln!(out, "{first} {}", c - 1).unwrap(); from = None; }
                    _ => {}
                }
            }
            std::fs::write(path, out).unwrap();
        }
        ["bench"] => bench(),
        ["crlf", seed, count, path] => {
            let mut r = Rng(seed.parse::<u64>().unwrap().wrapping_mul(0x9E3779B97F4A7C15) | 1);
            let mut out = String::new();
            for _ in 0..count.parse::<usize>().unwrap() {
                let mut p = String::new();
                random_pattern(&mut r, 2, true, &mut p);
                if r.below(8) == 0 { p.push('\n'); random_pattern(&mut r, 1, true, &mut p); }
                let mut f: String = "cwlmda".chars().filter(|&c| if c == 'm' { r.below(4) > 0 } else { r.below(8) == 0 }).collect();
                f.push_str(r.pick(&["ru", "ru", "rp", "rup"]));
                for _ in 0..3 {
                    let valid = r.below(4) > 0;
                    let mut h: Vec<u8> = Vec::new();
                    for _ in 0..1 + r.below(12) { h.extend(r.pick(LINES)); }
                    if valid { h = String::from_utf8_lossy(&h).replace('\u{fffd}', "y").into_bytes(); }
                    let mut at = r.below(h.len() + 1);
                    while at > 0 && valid && !std::str::from_utf8(&h).unwrap().is_char_boundary(at) { at -= 1; }
                    writeln!(out, "{}\t{f}\t{}\t{at}\t{}", esc(p.as_bytes()), esc(&h), esc(answer(&p, &f, &h, at).as_bytes())).unwrap();
                }
            }
            std::fs::write(path, out).unwrap();
        }
        [seed, count, path] => {
            let mut r = Rng(seed.parse::<u64>().unwrap().wrapping_mul(0x9E3779B97F4A7C15) | 1);
            let mut out = String::new();
            let mut line = |p: &str, f: &str, h: &[u8], start: usize| {
                writeln!(out, "{}\t{f}\t{}\t{start}\t{}", esc(p.as_bytes()), esc(h), esc(answer(p, f, h, start).as_bytes())).unwrap();
            };
            for &(p, f, h) in HAND { line(p, f, h, 0); line(p, &format!("{f}j"), h, 0); }
            for _ in 0..count.parse::<usize>().unwrap() {
                let mut p = String::new();
                random_pattern(&mut r, 2, false, &mut p);
                let mut f: String = FLAGS.chars().filter(|_| r.below(5) == 0).collect();
                if r.below(2) == 0 && !f.contains('u') { f.push('u'); }
                for _ in 0..2 { let h = random_haystack(&mut r); let at = if r.below(4) == 0 { r.below(h.len() + 1) } else { 0 }; line(&p, &f, &h, at); }
            }
            std::fs::write(path, out).unwrap();
        }
        _ => { eprintln!("usage: pcre2-oracle SEED COUNT OUT | crlf SEED COUNT OUT | uppercase OUT | bench"); std::process::exit(2); }
    }
}

fn bench() {
    let mut text = Vec::new();
    let mut x = 88172645463325252u64;
    let words = ["the", "quick", "brown", "fox", "jumps", "over", "lazy", "dog", "different", "animal"];
    while text.len() < 1 << 20 { x ^= x << 13; x ^= x >> 7; x ^= x << 17; text.extend(words[(x >> 8) as usize % words.len()].as_bytes()); text.push(if x % 9 == 0 { b'\n' } else { b' ' }); }
    for jit in [true, false] {
        for p in [r"(?<=lazy )dog", r"(\w)\1", r"\w+ing\b"] {
            let m = RegexMatcherBuilder::new().utf(true).ucp(true).jit_if_available(jit).build(p).unwrap();
            let mut best = f64::MAX;
            let mut n = 0;
            for _ in 0..7 {
                let t = std::time::Instant::now();
                n = 0;
                let mut at = 0;
                while let Some(f) = m.find_at(&text, at).unwrap() { n += 1; at = f.end().max(at + 1); }
                best = best.min(t.elapsed().as_secs_f64() * 1e6);
            }
            println!("{p}\tjit={jit}\t{best:.0} us\t{n}");
        }
    }
}
