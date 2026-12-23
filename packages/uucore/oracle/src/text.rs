use crate::{Out, Rng, field};
use os_display::Quoted;
use std::{cmp::Ordering, ffi::OsStr, os::unix::ffi::OsStrExt};
use uucore::{
    i18n::UEncoding,
    parser::parse_glob,
    quoting_style::{QuotingStyle, Quotes, escape_dir_name, escape_name},
    version_cmp,
};
use unicode_width::UnicodeWidthChar;

const NAME_PARTS: &[&[u8]] = &[
    b"a", b"b1", b"Zz", b"0", b"f", b" ", b"  ", b"'", b"''", b"\"", b"\\", b"$", b"`", b"~", b"#", b"!", b"?", b"*",
    b"[", b"]", b"{", b"}", b"(", b")", b"|", b"&", b";", b"<", b">", b"=", b"^", b":", b"-", b"/", b".", b",", b"%",
    b"@", b"+", b"\n", b"\t", b"\r", b"\x07", b"\x08", b"\x0b", b"\x0c", b"\x1b", b"\x01", b"\x7f", b"\xc2\x85",
    b"\xc2\x9f", b"\xc2\xa0", b"\xc3\xa9", b"\xe2\x82\xac", b"\xf0\x9f\x98\x80", b"\xe2\x80\x8b", b"\xe2\x80\xa8",
    b"\xe3\x80\x80", b"\xe2\xa0\x80", b"\xcc\x81", b"\xe2\x80\xaa", b"\xe2\x80\xac", b"\xe2\x80\xae",
    b"\xe2\x81\xa6", b"\xe2\x81\xa9", b"\xff", b"\xc2", b"\xe2\x82", b"\xf0\x9f\x98", b"\xed\xa0\x80", b"\xc0\xaf",
    b"\xf5",
];

fn names(rng: &mut Rng, count: usize) -> Vec<Vec<u8>> {
    let mut out: Vec<Vec<u8>> = vec![vec![]];
    out.extend(NAME_PARTS.iter().map(|p| p.to_vec()));
    out.extend((0..=255u8).map(|b| vec![b]));
    out.extend((0..count).map(|_| {
        // Half the names have few kinds of characters, so that every way to quote comes up.
        if rng.below(2) == 0 {
            let few: Vec<&[u8]> = (0..3).map(|_| rng.pick(NAME_PARTS)).collect();
            rng.join(&few, 6)
        } else {
            rng.join(NAME_PARTS, 8)
        }
    }));
    out
}

pub fn quote(rng: &mut Rng, out: &mut Out) {
    for name in names(rng, 2000) {
        let show = |force| field(Quoted::native_raw(OsStr::from_bytes(&name)).force(force).to_string());
        out.row(&[&field(&name), &show(true), &show(false)]);
    }
}

/// The ranges of characters that `os_display` takes for zero-width, past ASCII controls.
pub fn zero_width(_: &mut Rng, out: &mut Out) {
    let mut from = None;
    for c in 0x20..=0x110000u32 {
        let zero = char::from_u32(c).is_some_and(|c| c.width().unwrap_or(0) == 0);
        match (from, zero) {
            (None, true) => from = Some(c),
            (Some(first), false) => {
                out.row(&[&format!("{first:X}"), &format!("{:X}", c - 1)]);
                from = None;
            }
            _ => {}
        }
    }
}

pub fn quoting_style(rng: &mut Rng, out: &mut Out) {
    let shell = |escape, always_quote, show_control| QuotingStyle::Shell { escape, always_quote, show_control };
    let mut styles = vec![
        QuotingStyle::Literal { show_control: false },
        QuotingStyle::Literal { show_control: true },
        QuotingStyle::C { quotes: Quotes::None },
        QuotingStyle::C { quotes: Quotes::Single },
        QuotingStyle::C { quotes: Quotes::Double },
    ];
    for i in 0..8 {
        styles.push(shell(i & 4 != 0, i & 2 != 0, i & 1 != 0));
    }
    for name in names(rng, 200) {
        let os = uucore::os_str_from_bytes(&name).unwrap();
        let mut row = vec![field(&name)];
        for encoding in [UEncoding::Utf8, UEncoding::Ascii] {
            for &style in &styles {
                row.push(field(escape_name(&os, style, encoding).as_encoded_bytes()));
                row.push(field(escape_dir_name(&os, style, encoding).as_encoded_bytes()));
            }
        }
        // A result that is the name itself is left empty with a mark.
        let name = row[0].clone();
        let row: Vec<&str> =
            row.iter().enumerate().map(|(i, f)| if i > 0 && *f == name { "=" } else { f.as_str() }).collect();
        out.row(&row);
    }
}

pub fn version_cmp(rng: &mut Rng, out: &mut Out) {
    let parts: &[&[u8]] = &[
        b"a", b"b", b"Z", b"~", b".", b"..", b"0", b"00", b"1", b"9", b"10", b"123", b"-", b"_", b"+", b" ", b".tar",
        b".gz", b".c~", b"99999999999999999999999", b"\xff", b"\x00", b"foo", b"foo-1.2",
    ];
    for i in 0..3000 {
        let a = rng.join(parts, 5);
        let b = if i % 3 == 0 {
            // A small change, so that long equal starts come up.
            let mut b = a.clone();
            let at = rng.below(b.len() + 1);
            b.splice(at..at, rng.pick(parts).iter().copied());
            b
        } else {
            rng.join(parts, 5)
        };
        let order = match version_cmp::version_cmp(&a, &b) {
            Ordering::Less => "<",
            Ordering::Equal => "=",
            Ordering::Greater => ">",
        };
        out.row(&[&field(&a), &field(&b), order]);
    }
}

pub fn glob(rng: &mut Rng, out: &mut Out) {
    let parts: &[&[u8]] = &[
        b"a", b"b", b"c", b".", b"/", b"-", b"*", b"?", b"**", b"**/", b"/**/", b"[", b"]", b"!", b"^", b"[^", b"[!",
        b"[a-c]", b"[^ab]", b"[!a-b]", b"[]a]", b"[^]]", b"[*]", b"\xc3\xa9", b"\\",
    ];
    let texts: &[&[u8]] = &[b"a", b"b", b"c", b".", b"/", b"-", b"]", b"^", b"!", b"\xc3\xa9", b"*", b"\\"];
    let options = glob::MatchOptions { require_literal_leading_dot: true, ..glob::MatchOptions::new() };
    for _ in 0..3000 {
        let pattern = String::from_utf8(rng.join(parts, 6)).unwrap();
        match parse_glob::from_str(&pattern) {
            Err(e) => out.row(&[&field(&pattern), "!", &field(e.to_string())]),
            Ok(p) => {
                let mut row = vec![field(&pattern)];
                for _ in 0..8 {
                    let text = String::from_utf8(rng.join(texts, 5)).unwrap();
                    let (m, dot) = (p.matches(&text), p.matches_with(&text, options));
                    row.push(format!("{}{}{}", u8::from(m), u8::from(dot), field(&text)));
                }
                out.row(&row.iter().map(String::as_str).collect::<Vec<_>>());
            }
        }
    }
}
