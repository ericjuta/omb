//! regex-syntax keeps its tables private, so this reads their source files. Set
//! `REGEX_SYNTAX_TABLES` to `src/unicode_tables` of regex-syntax 0.8.12 when building.
#![allow(dead_code)]
use std::fmt::Write;
mod age { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/age.rs")); }
mod case_folding_simple { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/case_folding_simple.rs")); }
mod general_category { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/general_category.rs")); }
mod grapheme_cluster_break { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/grapheme_cluster_break.rs")); }
mod perl_word { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/perl_word.rs")); }
mod property_bool { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/property_bool.rs")); }
mod property_names { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/property_names.rs")); }
mod property_values { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/property_values.rs")); }
mod script { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/script.rs")); }
mod script_extension { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/script_extension.rs")); }
mod sentence_break { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/sentence_break.rs")); }
mod word_break { include!(concat!(env!("REGEX_SYNTAX_TABLES"), "/word_break.rs")); }

const DIGITS: &[u8; 64] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/";

fn var(out: &mut String, mut v: u32) {
    loop {
        let more = v >= 32;
        out.push(DIGITS[((v & 31) << 1 | more as u32) as usize] as char);
        if !more { break; }
        v >>= 5;
    }
}

/// Sorted inclusive ranges as (gap from the previous end, length - 1) pairs.
fn pack(ranges: &[(u32, u32)]) -> String {
    let mut out = String::new();
    let mut prev = 0;
    for &(lo, hi) in ranges {
        var(&mut out, lo - prev);
        var(&mut out, hi - lo);
        prev = hi + 1;
    }
    out
}

fn chars(r: &[(char, char)]) -> Vec<(u32, u32)> {
    r.iter().map(|&(a, b)| (a as u32, b as u32)).collect()
}

fn from_pred(f: impl Fn(char) -> bool) -> Vec<(u32, u32)> {
    let mut out: Vec<(u32, u32)> = vec![];
    for c in '\0'..=char::MAX {
        if f(c) {
            let c = c as u32;
            match out.last_mut() {
                Some(l) if l.1 + 1 == c => l.1 = c,
                _ => out.push((c, c)),
            }
        }
    }
    out
}

fn strs(out: &mut String, name: &str, doc: &str, xs: &[String]) {
    writeln!(out, "\n/// {doc}\npub const {name}: [str; {}] = [", xs.len()).unwrap();
    for x in xs { writeln!(out, "    \"{x}\",").unwrap(); }
    writeln!(out, "]").unwrap();
}

fn nums(out: &mut String, name: &str, doc: &str, xs: &[u32]) {
    writeln!(out, "\n/// {doc}\npub const {name}: [u32; {}] = [", xs.len()).unwrap();
    for row in xs.chunks(12) {
        let row: Vec<String> = row.iter().map(|x| x.to_string()).collect();
        writeln!(out, "    {},", row.join(", ")).unwrap();
    }
    writeln!(out, "]").unwrap();
}

fn named(out: &mut String, name: &str, doc: &str, t: &[(&str, &[(char, char)])]) {
    strs(out, &format!("{name}_NAMES"), doc, &t.iter().map(|e| e.0.to_string()).collect::<Vec<_>>());
    strs(out, &format!("{name}_RANGES"), "Packed ranges, in the order of the names above.",
        &t.iter().map(|e| pack(&chars(e.1))).collect::<Vec<_>>());
}

pub fn write(path: &str) {
    let mut o = String::from(
"/// Unicode tables. Written by `rx-oracle tables`; do not edit.
///
/// Everything but `RUST_ALPHABETIC` and `RUST_NUMERIC` is Unicode 16.0.0 data from
/// `regex-syntax` 0.8.12. Those two are `char::is_alphabetic` and `char::is_numeric` of the Rust
/// standard library, which decide what a capture group name may hold.
namespace omb_regex_rs.ucd
");
    let mut one = |name: &str, doc: &str, r: Vec<(u32, u32)>| {
        writeln!(o, "\n/// {doc}\npub const {name}: str = \"{}\"", pack(&r)).unwrap();
    };
    let v = char::UNICODE_VERSION;
    one("RUST_ALPHABETIC", &format!("`char::is_alphabetic`, Unicode {}.{}.{}.", v.0, v.1, v.2), from_pred(char::is_alphabetic));
    one("RUST_NUMERIC", &format!("`char::is_numeric`, Unicode {}.{}.{}.", v.0, v.1, v.2), from_pred(char::is_numeric));
    let word: Vec<u32> = perl_word::PERL_WORD.iter().flat_map(|&(a, b)| [a as u32, b as u32]).collect();
    nums(&mut o, "PERL_WORD", "`\\w` as inclusive (first, last) pairs.", &word);
    let (mut keys, mut at, mut to) = (vec![], vec![0u32], vec![]);
    for (k, v) in case_folding_simple::CASE_FOLDING_SIMPLE {
        keys.push(*k as u32);
        to.extend(v.iter().map(|&c| c as u32));
        at.push(to.len() as u32);
    }
    nums(&mut o, "FOLD_KEYS", "Characters with other characters in their simple case fold, sorted.", &keys);
    nums(&mut o, "FOLD_AT", "`FOLD_TO[FOLD_AT[i]..FOLD_AT[i + 1]]` are the ones `FOLD_KEYS[i]` folds with.", &at);
    nums(&mut o, "FOLD_TO", "See `FOLD_AT`.", &to);
    named(&mut o, "GENERAL_CATEGORY", "General categories.", general_category::BY_NAME);
    named(&mut o, "SCRIPT", "Scripts.", script::BY_NAME);
    named(&mut o, "SCRIPT_EXTENSION", "Script extensions.", script_extension::BY_NAME);
    named(&mut o, "AGE", "Ages: characters first assigned in each version.", age::BY_NAME);
    named(&mut o, "GRAPHEME_CLUSTER_BREAK", "Grapheme cluster breaks.", grapheme_cluster_break::BY_NAME);
    named(&mut o, "SENTENCE_BREAK", "Sentence breaks.", sentence_break::BY_NAME);
    named(&mut o, "WORD_BREAK", "Word breaks.", word_break::BY_NAME);
    named(&mut o, "PROPERTY_BOOL", "Binary properties.", property_bool::BY_NAME);
    let pairs = |t: &[(&str, &str)]| t.iter().flat_map(|e| [e.0.to_string(), e.1.to_string()]).collect::<Vec<_>>();
    strs(&mut o, "PROPERTY_NAMES", "(normalized name, canonical name) pairs.", &pairs(property_names::PROPERTY_NAMES));
    for (prop, vals) in property_values::PROPERTY_VALUES {
        strs(&mut o, &format!("VALUES_{}", prop.to_uppercase()), &format!("(normalized value, canonical value) pairs of `{prop}`."), &pairs(vals));
    }
    std::fs::write(path, o).unwrap();
}
