use crate::{Out, Rng, field};
use bigdecimal::BigDecimal;
use uucore::{
    extendedbigdecimal::ExtendedBigDecimal,
    format::{
        Format, human,
        num_format::Float,
    },
    parser::{
        num_parser::{ExtendedParser, ExtendedParserError},
        parse_signed_num::{SignPrefix, parse_signed_num_max},
        parse_size::{ParseSizeError, Parser, allow_list_with_all_suffixes, parse_size_non_zero_u64},
        parse_time,
    },
};

/// A number with its scale, which decides how it prints.
fn show(x: &ExtendedBigDecimal) -> String {
    match x {
        ExtendedBigDecimal::BigDecimal(n) => {
            let (digits, scale) = n.as_bigint_and_scale();
            format!("{digits}:{scale}")
        }
        ExtendedBigDecimal::Infinity => "inf".into(),
        ExtendedBigDecimal::MinusInfinity => "-inf".into(),
        ExtendedBigDecimal::MinusZero => "-0".into(),
        ExtendedBigDecimal::Nan => "nan".into(),
        ExtendedBigDecimal::MinusNan => "-nan".into(),
    }
}

fn digits(rng: &mut Rng, max: usize, set: &[u8]) -> String {
    (0..rng.below(max + 1)).map(|_| rng.pick(set) as char).collect()
}

fn number(rng: &mut Rng) -> String {
    let hex = rng.below(4) == 0;
    let set: &[u8] = if hex { b"0123456789abcdefABCDEF" } else { b"0123456789" };
    let long = if rng.below(8) == 0 { 60 } else { 8 };
    let mut s = String::from(rng.pick(&["", "", "", "-", "+"]));
    if hex {
        s.push_str(rng.pick(&["0x", "0X"]));
    }
    s.push_str(&digits(rng, long, set));
    if rng.below(2) == 0 {
        s.push('.');
        s.push_str(&digits(rng, long, set));
    }
    if rng.below(3) == 0 {
        s.push(if hex { 'p' } else { rng.pick(&['e', 'E']) });
        s.push_str(rng.pick(&["", "-", "+"]));
        s.push_str(&digits(rng, 3, b"0123456789"));
    }
    s
}

const ODD_NUMBERS: &[&str] = &[
    "", " ", "-", "+", ".", "-.", "0", "-0", "+0", "0.0", "-0.000", "0e5", "0x", "0X.", "-0x", "0x.p1", "0xp", "0b1",
    " \t\n12", "\u{b}1", "\u{a0}1", "--1", "+-1", "1 ", "1e", "1e+", "1e-", "1e1e1", "1.2.3", "1,5", "inf", "-INF",
    "+Infinity", "infinit", "infs", "nan", "-NaN", "nan(1)", "nano", "in", "0x1p", "0x1p+", "0x1.8p-1", "0x1p-4x",
    "1e9223372036854775807", "1e9223372036854775808", "1e-9223372036854775808", "0.1e-9223372036854775807",
    "-1e99999999999999999999", "1e-99999999999999999999", "0e99999999999999999999", "0x1p99999999999999999999",
    "-0x1p-99999999999999999999", "0x10p-9223372036854775808", "0x1p9223372036854775807", "0x1.0p0", "0x10.00",
    "0x0.1", "0x.8", "100e-2", "1.0e0", "9e-10", "1e-10", "1e-9", "1.9e-9", "99999999999999999999", "18446744073709551615.9999999999",
    "18446744073709551616", "1e20", "1e19", "1e400", "12e400",
];

fn all_numbers(rng: &mut Rng, count: usize) -> Vec<String> {
    let mut out: Vec<String> = ODD_NUMBERS.iter().map(|s| s.to_string()).collect();
    for base in ["0x1p", "0x3p", "-0x1.8p"] {
        for e in [1, 2, 3, 4, 5, 50, 109, 110, 111, 112, 165, 166, 167, 168, 200, 331, 332, 333, 334, 340, 500, 1023, 1024, 4000, 16383, 100_000, 30_000_000, 3_000_000_000i64, 1 << 40, 1 << 62] {
            out.push(format!("{base}{e}"));
            out.push(format!("{base}-{e}"));
        }
    }
    for _ in 0..200 {
        let e = rng.next() >> (rng.below(50) + 2);
        out.push(format!("0x1p{}{e}", rng.pick(&["", "-"])));
    }
    for _ in 0..count {
        let mut s = number(rng);
        if rng.below(8) == 0 {
            s.push_str(rng.pick(&["x", " ", "e", "p", ".", "K", "\u{e9}"]));
        }
        out.push(s);
    }
    out
}

pub fn parse(rng: &mut Rng, out: &mut Out) {
    for s in all_numbers(rng, 2500) {
        let (kind, value, rest) = match ExtendedBigDecimal::extended_parse(&s) {
            Ok(v) => ("ok", show(&v), String::new()),
            Err(ExtendedParserError::NotNumeric) => ("not", String::new(), String::new()),
            Err(ExtendedParserError::PartialMatch(v, rest)) => ("part", show(&v), rest),
            Err(ExtendedParserError::Overflow(v)) => ("over", show(&v), String::new()),
            Err(ExtendedParserError::Underflow(v)) => ("under", show(&v), String::new()),
        };
        out.row(&[&field(&s), kind, &value, &field(&rest)]);
    }
}

fn format_string(rng: &mut Rng) -> String {
    let mut s = String::from(rng.pick(&["", "", "a", "%%", "a%%b"]));
    s.push('%');
    for _ in 0..rng.below(3) {
        s.push(rng.pick(&['-', '+', ' ', '#', '0', '\'']));
    }
    s.push_str(rng.pick(&["", "", "", "1", "9", "12", "30", "1$", "0$", "*", "1000002", "99999999999999999999"]));
    s.push_str(rng.pick(&["", "", ".", ".0", ".1", ".2", ".3", ".10", ".17", ".25", ".*", ".-1"]));
    s.push_str(rng.pick(&["", "", "", "l", "ll", "L", "hh", "zjt"]));
    s.push(rng.pick(&['f', 'f', 'e', 'g', 'g', 'a', 'F', 'E', 'G', 'A', 'f', 'e', 'g', 'a', 'd', 's', 'c', 'x', 'u', 'b', 'q', 'n', '%', 'é']));
    s.push_str(rng.pick(&["", "", "", "", "", "%%", "z", "%", "%f", "%d", "%y"]));
    s
}

pub fn float_format(rng: &mut Rng, out: &mut Out) {
    let mut row = |f: &str, x: &ExtendedBigDecimal| {
        let result = match Format::<Float, &ExtendedBigDecimal>::parse(f) {
            Err(e) => format!("!{e}"),
            Ok(format) => {
                let mut text = Vec::new();
                match format.fmt(&mut text, x) {
                    Ok(()) => format!("={}", String::from_utf8(text).unwrap()),
                    Err(e) => format!("!{e}"),
                }
            }
        };
        out.row(&[&field(f), &show(x), &field(&result)]);
    };
    for f in ["", "%", "abc", "%%", "a%", "%f%", "%5", "%.", "%.3", "%l", "%-", "%1$", "%1$f", "%0$f", "%*0$f", "%.*0$f", "%*1$f"] {
        row(f, &ExtendedBigDecimal::one());
    }
    let value = |rng: &mut Rng| loop {
        let x = match rng.below(12) {
            0 => rng.pick(&[f64::INFINITY, f64::NEG_INFINITY, f64::NAN, -f64::NAN, 0.0, -0.0]).into(),
            1 => f64::from_bits(rng.next()).into(),
            2 => ((rng.next() % 2_000_001) as f64 / 1000.0).into(),
            // Halfway cases, near powers of ten.
            3 => format!("{}{}5e-{}", rng.pick(&["9", "99", "1", "124", "0.0"]), rng.pick(&["9", "99", "0", "4"]), rng.below(8)).parse().map(ExtendedBigDecimal::BigDecimal).unwrap(),
            _ => match ExtendedBigDecimal::extended_parse(&number(rng)) {
                Ok(v) => v,
                Err(_) => continue,
            },
        };
        break x;
    };
    for _ in 0..3000 {
        let f = format_string(rng);
        row(&f, &value(rng));
    }
    // Every plain format, without the errors above.
    for _ in 0..2500 {
        let f = format!(
            "%{}{}{}{}",
            rng.pick(&["", "#", "+", "-", "0", " "]),
            rng.pick(&["", "", "14"]),
            rng.pick(&["", "", ".0", ".1", ".2", ".5", ".20"]),
            rng.pick(&["f", "e", "g", "a", "G", "A"])
        );
        row(&f, &value(rng));
    }
    for (s, scale) in [("0", 10), ("0", -10), ("5", -999), ("5", -1000), ("5", -1001), ("5", -998), ("123", 2000)] {
        let x = ExtendedBigDecimal::BigDecimal(BigDecimal::new(s.parse().unwrap(), scale));
        for f in ["%f", "%.0f", "%#.0f", "%.1f", "%.990f", "%.999f", "%.1000f", "%.2000f", "%g", "%e", "%a"] {
            row(f, &x);
        }
    }
}

pub fn human(rng: &mut Rng, out: &mut Out) {
    let mut sizes = vec![0, 1, 9, 10, 999, 1000, 1001, 1023, 1024, 1025, 9999, 10_000, 10_137, 10_138, 10_239, 10_240, 999_999, 1_000_000, u64::MAX, u64::MAX / 2];
    for _ in 0..1500 {
        let shift = rng.below(64);
        sizes.push(rng.next() >> shift);
    }
    for n in sizes {
        out.row(&[&n.to_string(), &human::human_readable(n, human::SizeFormat::Binary), &human::human_readable(n, human::SizeFormat::Decimal)]);
    }
}

/// The parsers of the utilities, by number.
fn size_parsers() -> Vec<Parser<'static>> {
    let list = |units: &str| -> &'static [&'static str] {
        let owned: Vec<&'static str> = allow_list_with_all_suffixes(units).into_iter().map(|s| &*s.leak()).collect();
        owned.leak()
    };
    vec![
        Parser::default(),
        Parser { default_unit: Some("K"), allow_list: Some(&["k", "K", "G", "MB", "M"]), ..Default::default() },
        Parser { b_byte_count: true, allow_list: Some(&["b", "K", "MB", "M"]), default_unit: Some("K"), ..Default::default() },
        Parser { capital_b_bytes: true, no_empty_numeric: true, ..Default::default() },
        Parser { allow_list: Some(list("KMGé")), b_byte_count: true, ..Default::default() },
        Parser { allow_list: Some(&["%", "b", "k", "K"]), default_unit: Some("K"), ..Default::default() },
    ]
}

fn size_error(e: &ParseSizeError) -> String {
    let kind = match e {
        ParseSizeError::InvalidSuffix(_) => "suffix",
        ParseSizeError::ParseFailure(_) => "failure",
        ParseSizeError::SizeTooBig(_) => "big",
        ParseSizeError::PhysicalMem(_) => "memory",
    };
    format!("{kind} {e}")
}

pub fn sizes(rng: &mut Rng, out: &mut Out) {
    let parsers = size_parsers();
    let mut inputs: Vec<String> = ["", "0", "00", "0b", "0x", "0xx1", "0b1", "0b2", "0b0b1", "0x0x1", "010", "08", "0K", "00K", "007b", "b", "B", "%", "0%", "99%", "0x1%", "010%", "-1", "+1", " 1", "1 ", "1.5K", "1KK", "1Kib", "1kiB", "340282366920938463463374607431768211455", "340282366920938463463374607431768211456", "0340282366920938463463374607431768211456", "99999999999999999999999Q", "1é", "éK", "é", "bB", "1bb", "0xb", "0x1b", "18446744073709551615", "18446744073709551616", "16E", "15E", "it's"].iter().map(|s| s.to_string()).collect();
    for unit in "KMGTPEZYRQkmgtpezyrqbBD".chars() {
        for end in ["", "B", "iB", "D", "b", "ib"] {
            inputs.push(format!("3{unit}{end}"));
        }
    }
    for _ in 0..1500 {
        let prefix = rng.pick(&["", "", "", "0", "0x", "0b", "+", "-"]);
        let set: &[u8] = match prefix {
            "0" => b"01234567",
            "0x" => b"0123456789abcdefAF",
            "0b" => b"01",
            _ => b"0123456789",
        };
        let long = if rng.below(6) == 0 { 40 } else { 5 };
        let unit = rng.pick(&["", "", "K", "k", "kB", "MiB", "GD", "T", "P", "E", "Z", "Y", "R", "Q", "QB", "b", "B", "x", "Kb"]);
        inputs.push(format!("{prefix}{}{unit}", digits(rng, long, set)));
    }
    for s in inputs {
        let mut row = vec![field(&s)];
        for p in &parsers {
            row.push(field(match p.parse(&s) {
                Ok(n) => n.to_string(),
                Err(e) => size_error(&e),
            }));
        }
        row.push(field(match parsers[0].parse_u64(&s) {
            Ok(n) => n.to_string(),
            Err(e) => size_error(&e),
        }));
        row.push(match parsers[0].parse_u64_max(&s) {
            Ok(n) => n.to_string(),
            Err(_) => "!".into(),
        });
        row.push(match parsers[0].parse_u128_max(&s) {
            Ok(n) => n.to_string(),
            Err(_) => "!".into(),
        });
        row.push(field(match parse_size_non_zero_u64(&s) {
            Ok(n) => n.to_string(),
            Err(e) => size_error(&e),
        }));
        row.push(field(match parse_signed_num_max(&s) {
            Ok(n) => {
                let sign = match n.sign {
                    None => ' ',
                    Some(SignPrefix::Plus) => '+',
                    Some(SignPrefix::Minus) => '-',
                };
                format!("{sign}{}", n.value)
            }
            Err(e) => size_error(&e),
        }));
        out.row(&row.iter().map(String::as_str).collect::<Vec<_>>());
    }
}

pub fn times(rng: &mut Rng, out: &mut Out) {
    let mut inputs = all_numbers(rng, 1200);
    inputs.retain(|s| !s.contains("p-1") || s.len() < 12);
    for i in 0..inputs.len() {
        let unit = rng.pick(&["", "s", "m", "h", "d", "D", "ms"]);
        inputs[i].push_str(unit);
    }
    for s in inputs {
        let show = |suffixes| match parse_time::from_str(&s, suffixes) {
            Ok(d) => format!("{}.{:09}", d.as_secs(), d.subsec_nanos()),
            Err(e) => format!("!{e}"),
        };
        out.row(&[&field(&s), &field(show(true)), &field(show(false))]);
    }
}
