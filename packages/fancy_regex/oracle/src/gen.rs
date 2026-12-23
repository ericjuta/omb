//! Seeded random patterns and haystacks.

pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    pub fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 11) % n as u64) as usize
    }
    fn pick<'a>(&mut self, of: &[&'a str]) -> &'a str {
        of[self.below(of.len())]
    }
}

const ATOMS: &[&str] = &[
    "a", "b", "ab", "é", "K", "1", " ", "a", "b", ".", ".", "\\w", "\\d", "\\s", "\\W", "\\S", "[ab]", "[^a]", "[a-cé]", "[\\w&&[^b]]",
    "\\h", "\\H", "\\n", "\\R", "\\N", "\\O", "\\x41", "\\p{Lu}", "\\p{^alnum}", "\\p{word}", "[^\\P{L}b]", "[\\h\\s]",
];
const ANCHORS: &[&str] = &["^", "$", "\\A", "\\z", "\\Z", "\\b", "\\B", "\\G", "\\K", "\\<", "\\>", "\\b{start}", "\\b{end-half}"];
const QUANTIFIERS: &[&str] = &["*", "+", "?", "{2}", "{1,2}", "{0,1}", "{1,}", "*?", "+?", "??", "{1,3}?", "*+", "++", "?+", "{0}", "{,2}"];
const REFS: &[&str] = &["\\1", "\\1", "\\2", "\\k<n>", "\\k<-1>", "(?P=n)", "\\3", "\\k'1'"];
const ODD: &[&str] = &[
    "(?i)", "(?-i)", "(?x) a # c\n", "(?#no)", "(?", "(", ")", "[", "\\", "\\q", "{", "}", "*", "(?<n", "\\k<x>", "\\g<x>", "(*FAIL)", "(*F)",
    "(*ACCEPT)", "\\x{e9}", "\\u00e9", "\\xzz", "(?u)", "(?-u)", "\\p{Foo}", "(?|", "[]", "[]a]", "\\0", "(?m)", "(?s)", "(?R)", "(?~|a|b)", "a{5,2}",
];

/// False when no quantifier may follow.
fn atom(r: &mut Rng, depth: usize, out: &mut String, calls: &mut usize) -> bool {
    let n = r.below(if depth == 0 { 12 } else { 30 });
    match n {
        0..=8 => out.push_str(r.pick(ATOMS)),
        9 | 10 => {
            let a = r.pick(ANCHORS);
            out.push_str(a);
            return a != "\\G" && a != "\\K";
        }
        11 => {
            if r.below(8) == 0 {
                out.push_str(r.pick(ODD))
            } else {
                out.push_str(r.pick(REFS))
            }
        }
        28 if *calls == 0 => {
            *calls = 1;
            out.push_str(r.pick(&["\\g<1>", "\\g<2>", "\\g<n>", "(?P>n)", "\\g<0>?", "\\g<+1>", "(?(DEFINE)(a|b))", "\\g<-1>"]));
        }
        29 => {
            out.push_str(r.pick(&["(?(1)", "(?(<n>)", "(?(a)", "(?((?=b))", "(?(2)", "(?(-1)"]));
            branch(r, depth - 1, out, calls);
            if r.below(3) > 0 {
                out.push('|');
                branch(r, depth - 1, out, calls);
            }
            out.push(')');
        }
        _ => {
            let open = r.pick(&[
                "(", "(", "(", "(", "(?:", "(?:", "(?=", "(?=", "(?!", "(?!", "(?<=", "(?<=", "(?<!", "(?>", "(?<n>", "(?i:", "(?~", "(?s:", "(?P<m>",
            ]);
            out.push_str(open);
            alternation(r, depth - 1, out, calls);
            out.push(')');
            return !(open.starts_with("(?=") || open.starts_with("(?!") || open.starts_with("(?<=") || open.starts_with("(?<!"));
        }
    }
    true
}

fn branch(r: &mut Rng, depth: usize, out: &mut String, calls: &mut usize) {
    for _ in 0..r.below(4) + (r.below(8) > 0) as usize {
        let repeatable = atom(r, depth, out, calls);
        if r.below(if repeatable { 3 } else { 60 }) == 0 {
            out.push_str(r.pick(QUANTIFIERS));
        }
    }
}

fn alternation(r: &mut Rng, depth: usize, out: &mut String, calls: &mut usize) {
    branch(r, depth, out, calls);
    while r.below(3) == 0 {
        out.push('|');
        branch(r, depth, out, calls);
    }
}

pub fn pattern(r: &mut Rng) -> String {
    let mut out = String::new();
    // Shapes that the optimizer rewrites are too rare among random ones.
    match r.below(12) {
        0 => {
            let x = r.pick(&["a", "\\w", "[ab]", "(?:ab)"]);
            let (p, q) = (r.pick(&["*", "+"]), r.pick(&["*", "+"]));
            let y = r.pick(&["b?", "\\.?", "b*", "b{0,2}", "(b)?", "a?"]);
            let end = r.pick(&["", "+", "*", "+$", "{2,}"]);
            out.push_str(&format!("^(?:{x}{p}{y}{x}{q}){end}"));
        }
        1 => {
            let x = r.pick(&["a+", "(a+)", "a*", "(?:ab)?", "(a|b)+", "a+?"]);
            let end = r.pick(&["+", "*", "?", "+?", "{1,}"]);
            out.push_str(&format!("({x}){end}"));
        }
        _ => {}
    }
    let depth = 1 + r.below(3);
    alternation(r, depth, &mut out, &mut 0);
    if r.below(10) == 0 {
        out.push_str(r.pick(&["(?=b)", "(?=(a))", "\\Kb", "(?!\\S)", "(?<=a|bb)", "(?<=a+)", "(?<=(a*)b)", "(?<=\\ba+)", "(?<!a|bb)"]));
    }
    out
}

pub fn options(r: &mut Rng) -> String {
    let mut o = String::new();
    if r.below(3) == 0 {
        for c in "imsxRONEZA".chars() {
            if r.below(5) == 0 {
                o.push(c);
            }
        }
    }
    // Keep hopeless patterns short, and hit the limit now and then.
    o.push_str(if r.below(6) == 0 { ",b20" } else { ",b20000" });
    o
}

pub fn hay(r: &mut Rng) -> String {
    let mut o = String::new();
    for _ in 0..r.below(14) {
        o.push_str(r.pick(&["a", "a", "b", "b", "ab", "A", "é", "É", "1", " ", "\n", "\r\n", "\r", "k", "\u{212a}", "."]));
    }
    o
}

pub fn spec(r: &mut Rng, hay: &str) -> String {
    let cut = |r: &mut Rng| {
        let mut i = r.below(hay.len() + 1);
        while !hay.is_char_boundary(i) {
            i -= 1;
        }
        i
    };
    if r.below(3) > 0 {
        return format!("0 0 {} ----", hay.len());
    }
    let (start, mut from, mut to) = (cut(r), 0, hay.len());
    if r.below(2) == 0 {
        from = cut(r);
        to = cut(r).max(from);
    }
    let mut flags = String::new();
    for c in "asec".chars() {
        flags.push(if r.below(4) == 0 { c } else { '-' });
    }
    format!("{start} {from} {to} {flags}")
}
