use crate::{esc, rng::Rng};
use omp_xfs::ignore::{Match, Rules};
use std::fmt::Write;

const PIECES: &[&str] = &["a", "b", "x", ".log", "src", "é", "/", "/", "/", "*", "*", "**", "**/", "/**", "?", "[ab]", "[!a]", "[", "]", "{a,b}", "{a,}", "{", "\\ ", " ", "  ", "\\", "\\!", "\\#", "!", "#", "\t"];
const STARTS: &[&str] = &["", "", "", "", "!", "/", "!/", "\\!", "\\#", "#", " ", "\u{feff}"];
const ENDS: &[&str] = &["\n", "\n", "\n", "\n", "/\n", "/\n", "\r\n", " \n", "\\/\n", "\n\n", "\r", ""];
const PARTS: &[&str] = &["a", "b", "x", "ab", "src", "a.log", "x.log", "é", " ", "!a", "#", "a ", "*", "["];

fn letter(m: Match) -> char { match m { Match::None => '-', Match::Ignore => 'i', Match::Whitelist => 'w' } }

/// `PATHS` lines hold paths. A `RULES` line holds a file and, for those paths, what its rules say of
/// each as a file, as a directory, and as a file whose directories count.
pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut paths: Vec<String> = Vec::new();
    for i in 0..count {
        if i % 20 == 0 {
            paths = (0..25).map(|_| (0..1 + r.below(4)).map(|_| r.pick(PARTS)).collect::<Vec<_>>().join("/")).collect();
            writeln!(out, "PATHS\t{}", paths.iter().map(|p| esc(p.as_bytes())).collect::<Vec<_>>().join("\t")).unwrap();
        }
        let mut data: Vec<u8> = Vec::new();
        for _ in 0..1 + r.below(4) {
            data.extend(r.pick(STARTS).as_bytes());
            for _ in 0..r.below(5) { data.extend(r.pick(PIECES).as_bytes()); }
            if r.below(30) == 0 { data.push(0xFF); }
            data.extend(r.pick(ENDS).as_bytes());
        }
        let rules = Rules::parse(&data);
        let all = |f: &dyn Fn(&[u8]) -> Match| paths.iter().map(|p| letter(f(p.as_bytes()))).collect::<String>();
        writeln!(out, "RULES\t{}\t{}\t{}\t{}\t{}", esc(&data), rules.is_empty(), all(&|p| rules.matched(p, false)), all(&|p| rules.matched(p, true)), all(&|p| rules.matched_path_or_parents(p, false))).unwrap();
    }
    std::fs::write(path, out).unwrap();
}
