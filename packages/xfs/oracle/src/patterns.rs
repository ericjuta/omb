use crate::{esc, rng::Rng};
use omp_xfs::pattern::{Dialect, Glob};
use std::fmt::Write;

// Upstream's lists.
const PATTERNS: &[&str] = &[ "*.rs", "**/*.rs", "src/*.rs", "src/**/*.rs", "src/**", "**/src/**", "**", "**/", "***", "a**b", "a/**/b", "a/**/**/b", "**/a/**/*.rs", "a/b/c.rs", "a/*/c.rs", "s?c/*", "?", "[ab]/x.rs", "[!a]*", "[^a]/*", "a[/]b", "[a-c]*", "[]]", "[-a]", "[a-]", "[é]", "[a-é]", "{a,b/c}", "{a,b}/*.rs", "*.{rs,md}", "{x,}y", "{,}", "a/{,x/}b", "{,a/}*.rs", "a{,/x{,/y}}/b", "{**/a,b}", "{a/**,b}", "x/{**/a,b}", "\\*.rs", "a\\/b", "*a*a*a*b", "a/**/", "**/x.rs/**", "é*", "", "a,b", ];
const PATHS: &[&str] = &[ "", "a", "b", "y", "xy", "ab", "axb", "a/b", "a/x/b", "a/x/y/b", "a/b/c.rs", "a/x/c.rs", "a/x/y/c.rs", "b/c", "b/x.rs", "x.rs", "x.md", "src/x.rs", "src/a/b/x.rs", "src", "src/", "q/src/x", "sxc/1", "é", "éa", "]", "-", "*.rs", "a/x.rs/z", "q/a/b/c.rs", "a.rs", "c/d", "x/a", "x/b", "x/q/a", "aaaaab", "aXaYaZb", "a,b", "/a", ];
/// What the tests of `ignore` and `glob` add.
const MORE: &[&str] = &[
    "[abc", "[a[b", "a\\", "{a,b", "a}", "[z-a]", "{a,{b}", "[ab]/[!z]/q", "{a,b/c}/*.rs", "s?c/**", "**/x.rs", "a/*/q/**", "[", "[!", "[]", "[^]", "[]a]", "[!]a]", "[a-", "[a-]b", "[--a]", "[a--]", "[é-ü]", "[é-a]", "[/]", "[!/]",
    "a/**b", "a**/b", "**a/b", "**/**", "**/**/a", "a/**/**", "/**", "/**/a", "**/a/**", "{**/a,**/b}/c", "{a,b/**}/c", "{a/**/b,c}", "a{/**,}", "a{/**/,}b", "{,**/}a", "{}", "a{}b", "{,,}", "{{a,b},{c,d}}", "\\", "\\\\", "\\é", "a\\{b", "a,b}", "*a*a*a*a*b", "?*?*?*?",
];

const ATOMS: &[&str] = &["a", "b", "x", ".", "src", "é", "/", "/", "/", "*", "*", "**", "**/", "/**", "/**/", "?", "[ab]", "[!a]", "[a-c]", "[^x/]", "[é]", "[", "]", "{", "}", ",", "{a,b}", "{a,}", "{,x/}", "{a/**,b}", "\\*", "\\", "-", "!"];
const PARTS: &[&str] = &["a", "b", "x", "ab", "src", "a.b", "é", "*", "-", "[", "", "{a,b}", "axb", "."];

fn bits(it: impl Iterator<Item = bool>) -> String { it.map(|b| if b { '1' } else { '0' }).collect() }

/// `PATHS` lines hold paths, `GLOB` lines a pattern, its dialect and the answers for those paths.
pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    let mut block = |patterns: &[String], paths: &[String], check: bool| {
        writeln!(out, "PATHS\t{}", paths.iter().map(|p| esc(p.as_bytes())).collect::<Vec<_>>().join("\t")).unwrap();
        for p in patterns {
            for (allow_unclosed_class, drop_empty_alternatives) in [(false, false), (true, true)] {
                let dialect = Dialect { allow_unclosed_class, drop_empty_alternatives };
                let ours = Glob::with_dialect(p, dialect);
                if check {
                    let theirs = globset::GlobBuilder::new(p).literal_separator(true).backslash_escape(true)
                        .empty_alternates(!drop_empty_alternatives).allow_unclosed_class(allow_unclosed_class).build().map(|g| g.compile_matcher());
                    match (&ours, &theirs) {
                        (Ok(a), Ok(b)) => for q in paths { assert_eq!(a.is_match(q.as_bytes()), b.is_match(q), "{p} {q}"); },
                        (Err(_), Err(_)) => {}
                        _ => panic!("{p}: {:?}", ours.is_ok()),
                    }
                }
                write!(out, "GLOB\t{}\t{}\t", esc(p.as_bytes()), if drop_empty_alternatives { "ignore" } else { "-" }).unwrap();
                match ours {
                    Err(e) => writeln!(out, "{}", esc(e.to_string().as_bytes())).unwrap(),
                    Ok(g) => writeln!(out, "{}\t{}\t{}\t{}", bits(paths.iter().map(|q| g.is_match(q.as_bytes()))), bits(paths.iter().map(|q| g.may_match_under(q.as_bytes()))),
                        g.max_depth().map_or("-".into(), |d| d.to_string()), g.basename_only()).unwrap(),
                }
            }
        }
    };
    let own = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    block(&own(PATTERNS), &own(PATHS), true);
    block(&own(MORE), &own(PATHS), false);
    let mut left = count;
    while left > 0 {
        let n = left.min(20);
        left -= n;
        let patterns: Vec<String> = (0..n).map(|_| (0..1 + r.below(6)).map(|_| r.pick(ATOMS)).collect()).collect();
        let paths: Vec<String> = (0..30).map(|_| (0..1 + r.below(4)).map(|_| r.pick(PARTS)).collect::<Vec<_>>().join("/")).collect();
        block(&patterns, &paths, false);
    }
    std::fs::write(path, out).unwrap();
}
