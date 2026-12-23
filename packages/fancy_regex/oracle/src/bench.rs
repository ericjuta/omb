//! The searches of `../speed_tests.blood`, timed in Rust.

use std::time::Instant;

use fancy_regex::Regex;

/// 1 MiB of made-up prose; the Blood test makes the same.
fn text() -> String {
    let words = "the of and a to in is you that it he was for on are as with his they I'll be this have from don't one had by word but not what all were we 12 when your can said 1984 there use an each which she do how their if will";
    let list: Vec<&str> = words.split(' ').collect();
    let (mut out, mut x, mut on_line) = (String::new(), 88172645463325252u64, 0u64);
    while out.len() < 1 << 20 {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        out.push_str(list[(x >> 8) as usize % list.len()]);
        on_line += 1;
        if on_line > 6 + (x & 7) {
            out.push_str(if (x >> 40) % 97 == 0 { ", caf\u{e9}\n" } else { ".\n" });
            on_line = 0;
        } else {
            out.push(' ');
        }
    }
    out
}

pub const PATTERNS: [(&str, &str); 7] = [
    (
        "qwen2",
        r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+",
    ),
    ("backref", r"(\w)\1"),
    ("lookbehind", r"(?<=the )\w+"),
    ("lookahead", r"\w+(?= of)"),
    ("negative", r"\b(?!the)\w+\b"),
    ("sed", r"(?s)\(*([a-z]*) \1"),
    ("easy", r"[a-z]+ing|wh\w+"),
];

pub fn run() {
    let hay = text();
    for (name, p) in PATTERNS {
        let re = Regex::new(p).unwrap();
        let mut best = u128::MAX;
        let mut n = 0;
        for _ in 0..7 {
            let t = Instant::now();
            n = re.find_iter(&hay).map(|m| m.unwrap().end()).fold(0u64, |a, b| a + b as u64);
            best = best.min(t.elapsed().as_micros());
        }
        println!("{name}\t{best}\t{n}");
    }
}
