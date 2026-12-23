//! `rx-oracle bench`: the searches of `bench.blood`, in Rust. The checksums must agree.
use regex::bytes::Regex;
use std::time::Instant;

pub fn text(words: &str) -> Vec<u8> {
    let list: Vec<&str> = words.split(' ').collect();
    let (mut out, mut x, mut on_line) = (vec![], 88172645463325252u64, 0);
    while out.len() < 1048576 {
        x ^= x << 13; x ^= x >> 7; x ^= x << 17;
        out.extend_from_slice(list[((x >> 8) % list.len() as u64) as usize].as_bytes());
        on_line += 1;
        if on_line > 6 + (x & 7) {
            out.extend_from_slice(if (x >> 40) % 97 == 0 { ", café\n" } else { ".\n" }.as_bytes());
            on_line = 0;
        } else { out.push(b' '); }
    }
    out
}

fn time(name: &str, mut f: impl FnMut() -> u64) {
    let sum = f();
    let mut best = f64::MAX;
    let begin = Instant::now();
    let mut n = 0;
    while n < 5 || begin.elapsed().as_millis() < 300 {
        let t = Instant::now();
        assert_eq!(std::hint::black_box(f()), sum);
        best = best.min(t.elapsed().as_secs_f64());
        n += 1;
    }
    println!("{name}\t{:.1} us\t{sum}", best * 1e6);
}

/// `source` is `bench.blood`, which holds the word list.
pub fn run(source: &str) {
    let src = std::fs::read_to_string(source).unwrap();
    let words = src.split("let words: str = \"").nth(1).unwrap().split('"').next().unwrap();
    let t = text(words);
    for (name, p) in [("literal_rare", "different animal"), ("literal_common", "the"), ("alternation", "picture|sentence|animal|mother"),
        ("case_insensitive", "(?i)different"), ("suffix", "[a-z]+ture"), ("words", r"\w+"), ("ascii_words", r"(?-u)\b\w{8}\b"),
        ("unicode_boundary", r"\banswer\b"), ("lines", "(?m)^.*picture.*$"), ("no_match", "[0-9]{3}-[0-9]{4}")] {
        let re = Regex::new(p).unwrap();
        time(name, || re.find_iter(&t).map(|m| m.end() as u64).sum());
    }
    let re = Regex::new(r"(\w+) (?:and|or) (\w+)").unwrap();
    time("captures", || re.captures_iter(&t).map(|c| c.get(2).unwrap().end() as u64).sum());
    let re = Regex::new(r"wat[a-z]+\s+(been|call)").unwrap();
    time("short_lines", || t.split(|&b| b == b'\n').filter(|l| re.is_match(l)).count() as u64);
    for (name, p) in [("compile_small", "foo[a-z]+(bar|baz)?"), ("compile_unicode", r"(?i)\b\w+\s+\w+")] {
        time(name, || regex::Regex::new(p).unwrap().captures_len() as u64);
    }
}
