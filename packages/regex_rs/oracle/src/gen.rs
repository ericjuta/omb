//! Random patterns and haystacks. Seeded, so every fixture can be written again.
pub struct Rng(u64);
impl Rng {
    pub fn new(seed: u64) -> Rng { Rng(seed.wrapping_mul(0x9E3779B97F4A7C15) ^ 0xD1B54A32D192ED03) }
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize { (self.next() % n as u64) as usize }
    pub fn chance(&mut self, pct: usize) -> bool { self.below(100) < pct }
    pub fn pick<'a, T: ?Sized>(&mut self, xs: &[&'a T]) -> &'a T { xs[self.below(xs.len())] }
}

const CHARS: &[&str] = &["a", "b", "c", "A", "B", "x", "0", "_", " ", "\n", "\r", "é", "β", "Σ", "ς", "ß", "K", "k", "ſ", "s", "☃", "𝛃", "-", ",", "\u{d7ff}", "\u{e000}"];
const LITS: &[&str] = &["a", "a", "a", "b", "b", "c", "A", "x", "0", "_", " ", "é", "β", "Σ", "ß", "k", "s", "☃", "𝛃", "ab", "abc", "foo", "-", ",", "#", "&", "~", "/", "%", "\n"];
const ESCAPES: &[&str] = &[
    r"\n", r"\r", r"\t", r"\.", r"\\", r"\-", r"\/", r"\%", r"\a", r"\f", r"\v", r"\x61", r"\x{62}", r"\u0063", r"\U00000061",
    r"\x{2603}", r"\xFF", r"\xE2", r"\x80", r"\x{FF}", r"\ ", r"\#", r"\]", r"\[", r"\x{D7FF}", r"\u{E000}",
];
const BAD_ESCAPES: &[&str] = &[r"\8", r"\1", r"\141", r"\q", r"\y", r"\_", r"\é", r"\", r"\x", r"\xZ", r"\x{", r"\x{}", r"\x{D800}", r"\x{110000}", r"\u12", r"\x{FFFFFFFFF}", r"\p", r"\p{", r"\p\w", r"\Q", r"\e"];
const PERL: &[&str] = &[r"\d", r"\D", r"\s", r"\S", r"\w", r"\W"];
const PROPS: &[&str] = &[
    r"\pL", r"\PL", r"\pN", r"\p{Lu}", r"\P{Ll}", r"\p{Greek}", r"\p{sc=Greek}", r"\p{Script=Cyrillic}", r"\p{scx:Grek}", r"\p{scx!=Hira}",
    r"\p{gc=Nd}", r"\p{General_Category=Letter}", r"\p{age=3.0}", r"\p{Age:6.0}", r"\p{gcb=Extend}", r"\p{wb=ALetter}", r"\p{sb=Lower}",
    r"\p{alpha}", r"\p{Alphabetic}", r"\p{Emoji}", r"\p{White_Space}", r"\p{isWord}", r"\p{any}", r"\P{any}", r"\p{ascii}", r"\p{assigned}",
    r"\p{cf}", r"\p{sc}", r"\p{lc}", r"\p{isc}", r"\p{Decimal_Number}", r"\p{ Upper-case }", r"\pc", r"\p{Han}", r"\p{nv=1}", r"\p{math}",
    r"\p{Foo}", r"\p{gc=Foo}", r"\p{Script=Foo}", r"\p{foo=bar}", r"\pX", r"\p{}", r"\p{age=99}", r"\p{lowercase=a}", r"\p{gcb=zz}",
];
const ASCII: &[&str] = &["alnum", "alpha", "ascii", "blank", "cntrl", "digit", "graph", "lower", "print", "punct", "space", "upper", "word", "xdigit", "foo"];
const LOOKS: &[&str] = &["^", "$", r"\A", r"\z", r"\b", r"\B", r"\<", r"\>", r"\b{start}", r"\b{end}", r"\b{start-half}", r"\b{end-half}"];
const BAD_LOOKS: &[&str] = &[r"\b{foo}", r"\b{start", r"\b{", r"\b{ start }", r"\b{3}", r"\b{,}"];
const NOISE: &[&str] = &["(", ")", "[", "]", "{", "}", "?", "*", "+", "|", "^", "$", "\\", "-", "&&", "--", "~~", ":", "(?", "(?P<", "(?<n>", "(?=", "(?<!", "(?i", "<", ">", "{,2}", "{2", "{2,1}", "{ 2 , 3 }", "{99999999999}", "[:", ":]", "#", "\n", "(?x)", "=", "é"];

pub struct Shape { pub depth: usize, pub odd: bool }

pub fn pattern(r: &mut Rng, s: &Shape) -> String {
    let mut out = String::new();
    let mut names = 0;
    alternation(r, s, s.depth, &mut names, &mut out);
    if s.odd && r.chance(45) {
        for _ in 0..1 + r.below(2) {
            let mut at = r.below(out.len() + 1);
            while !out.is_char_boundary(at) { at -= 1; }
            if r.chance(50) || at == out.len() {
                out.insert_str(at, r.pick(NOISE));
            } else {
                out.remove(at);
            }
        }
    }
    out
}

fn alternation(r: &mut Rng, s: &Shape, d: usize, names: &mut usize, out: &mut String) {
    let n = if d > 0 && r.chance(30) { 2 + r.below(3) } else { 1 };
    for i in 0..n {
        if i > 0 { out.push('|'); }
        let k = if r.chance(4) { 0 } else { 1 + r.below(4) };
        for _ in 0..k { repeated(r, s, d, names, out); }
    }
}

fn repeated(r: &mut Rng, s: &Shape, d: usize, names: &mut usize, out: &mut String) {
    atom(r, s, d, names, out);
    if r.chance(28) {
        let op = match r.below(9) {
            0 | 1 => "?".into(), 2 | 3 => "*".into(), 4 | 5 => "+".into(),
            6 => format!("{{{}}}", r.below(4)),
            7 => format!("{{{},}}", r.below(3)),
            _ => { let a = r.below(3); format!("{{{},{}}}", a, a + r.below(3)) }
        };
        out.push_str(&op);
        if r.chance(25) { out.push('?'); }
        if r.chance(3) { out.push('*'); }
    }
}

fn atom(r: &mut Rng, s: &Shape, d: usize, names: &mut usize, out: &mut String) {
    match r.below(100) {
        0..=41 => out.push_str(r.pick(LITS)),
        42..=48 => out.push('.'),
        49..=55 => out.push_str(r.pick(LOOKS)),
        56..=61 => out.push_str(r.pick(PERL)),
        62..=64 => out.push_str(r.pick(ESCAPES)),
        65..=66 => out.push_str(r.pick(PROPS)),
        67..=77 => class(r, s, 2, out),
        78 if s.odd => out.push_str(r.pick(BAD_ESCAPES)),
        79 if s.odd => out.push_str(r.pick(BAD_LOOKS)),
        80..=82 => {
            let f = r.pick(&["i", "m", "s", "U", "R", "-u", "u", "i-s", "-i", "mR", "x", "s-i", "-m", "ims"]);
            out.push_str(&format!("(?{f})"));
        }
        _ if d == 0 => out.push_str(r.pick(LITS)),
        n => {
            match n % 4 {
                0 | 1 => out.push('('),
                2 => out.push_str("(?:"),
                _ if r.chance(50) => {
                    *names += 1;
                    out.push_str(&format!("(?{}<n{}>", if r.chance(50) { "P" } else { "" }, names));
                }
                _ => {
                    let f = r.pick(&["i", "s", "-u", "m", "U", "R", "x", "s-u", "i-u"]);
                    out.push_str(&format!("(?{f}:"));
                }
            }
            alternation(r, s, d - 1, names, out);
            out.push(')');
        }
    }
}

fn class(r: &mut Rng, s: &Shape, d: usize, out: &mut String) {
    out.push('[');
    if r.chance(25) { out.push('^'); }
    for _ in 0..1 + r.below(4) {
        match r.below(20) {
            0..=8 => out.push_str(class_char(r)),
            9..=12 => {
                let (a, b) = (r.pick(CHARS), r.pick(CHARS));
                let (a, b) = if a <= b || (s.odd && r.chance(20)) { (a, b) } else { (b, a) };
                for (i, c) in [a, b].into_iter().enumerate() {
                    if i == 1 { out.push('-'); }
                    if matches!(c, "-" | " " | "#") { out.push('\\'); }
                    out.push_str(c);
                }
            }
            13 => out.push_str(r.pick(PERL)),
            14 => out.push_str(r.pick(PROPS)),
            15 => { let n = r.pick(ASCII); out.push_str(&format!("[:{}{n}:]", if r.chance(30) { "^" } else { "" })) }
            16 => out.push_str(r.pick(ESCAPES)),
            17 | 18 if d > 0 => class(r, s, d - 1, out),
            _ if d > 0 => {
                out.push_str(class_char(r));
                out.push_str(r.pick(&["&&", "--", "~~"]));
                if r.chance(60) { class(r, s, d - 1, out) } else { out.push_str("a-c") }
            }
            _ => out.push_str("a-z"),
        }
    }
    out.push(']');
}

fn class_char(r: &mut Rng) -> &'static str {
    match r.pick(CHARS) { "-" => r"\-", " " => r"\ ", c => c }
}

pub fn haystack(r: &mut Rng, invalid: bool) -> Vec<u8> {
    let mut out = vec![];
    for _ in 0..r.below(14) {
        if invalid && r.chance(18) {
            out.extend_from_slice(r.pick::<[u8]>(&[b"\xFF", b"\x80", b"\xE2", b"\xE2\x98", b"\xF0\x9D", b"\xC3", b"\xED\xA0\x80", b"\xCE"]));
        } else if r.chance(15) {
            out.extend_from_slice(r.pick(&["foo", "abc", "aa", "ab", "\r\n"]).as_bytes());
        } else {
            out.extend_from_slice(r.pick(CHARS).as_bytes());
        }
    }
    out
}

/// One fixture field: printable ASCII as is, everything else as `\xNN`, a backslash doubled.
pub fn esc<B: AsRef<[u8]>>(b: B) -> String {
    let b = b.as_ref();
    let mut s = String::new();
    for &c in b {
        match c { b'\\' => s.push_str("\\\\"), 0x20..=0x7E => s.push(c as char), _ => s.push_str(&format!("\\x{c:02X}")) }
    }
    s
}

/// Options as letters: i m s U x R, `B` = Unicode off, `O` = octal, `Y` = bytes (may match invalid UTF-8).
pub fn flags(r: &mut Rng) -> String {
    let mut out = String::new();
    for (c, p) in [('i', 15), ('m', 12), ('s', 10), ('U', 5), ('x', 7), ('R', 8), ('B', 10), ('O', 5), ('Y', 45)] {
        if r.chance(p) { out.push(c); }
    }
    out
}
