//! Writes what jiff and parse_datetime answer, for `../fixture_tests.blood`.
//! `cargo run --release -- <seed> <count> human_suite.txt jiff_suite.txt ../fixtures`
use jiff::{
    civil::{self, Date, DateTime},
    fmt::strtime::{BrokenDownTime, Config, PosixCustom},
    tz::{AmbiguousOffset, TimeZone},
    Span, Timestamp, Zoned,
};
use std::fmt::Write as _;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn range(&mut self, lo: i64, hi: i64) -> i64 {
        lo + self.below((hi - lo + 1) as u64) as i64
    }
    fn pick<'a, T>(&mut self, v: &'a [T]) -> &'a T {
        &v[self.below(v.len() as u64) as usize]
    }
    fn one_in(&mut self, n: u64) -> bool {
        self.below(n) == 0
    }
}

const ZONES: &[&str] = &[
    "UTC", "America/New_York", "Europe/London", "Europe/Dublin", "Europe/Paris", "Australia/Lord_Howe",
    "America/Sao_Paulo", "Asia/Kolkata", "Asia/Tokyo", "Africa/Casablanca", "Pacific/Apia",
    "America/St_Johns", "Antarctica/Troll", "America/Caracas",
    "=EST5EDT,M3.2.0,M11.1.0", "=IST-1GMT0,M10.5.0,M3.5.0/1", "=<+03>-3", "=AAA3BBB,J60/0,J300/25:30:15",
    "=XXX-10:30:15YYY-11,59/-2,365/167", "=EST5EDT,0/0,J365/25", "=ABC+24DEF,M12.5.6/-167,M1.1.0/167",
    "=NZST-12NZDT,M9.5.0,M4.1.0/3",
];

fn zone(name: &str) -> TimeZone {
    match name.strip_prefix('=') {
        Some(rule) => TimeZone::posix(rule).unwrap(),
        None => TimeZone::get(name).unwrap(),
    }
}

fn esc(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 32 || c as u32 == 127 => write!(out, "\\x{:02x}", c as u32).unwrap(),
            c => out.push(c),
        }
    }
    out
}

fn floor(t: Timestamp) -> (i64, i64) {
    let n = t.as_nanosecond();
    (n.div_euclid(1_000_000_000) as i64, n.rem_euclid(1_000_000_000) as i64)
}

fn second(r: &mut Rng) -> i64 {
    match r.below(12) {
        0 => r.range(Timestamp::MIN.as_second(), Timestamp::MAX.as_second()),
        1 => *r.pick(&[Timestamp::MIN.as_second(), Timestamp::MAX.as_second(), 0, -1, 951782400, 253370764799]),
        2..=4 => r.range(-3_000_000_000, 5_000_000_000),
        _ => r.range(0, 2_100_000_000),
    }
}

/// A moment near a clock change of the zone.
fn near_change(r: &mut Rng, tz: &TimeZone) -> i64 {
    let t = Timestamp::from_second(second(r)).unwrap();
    match tz.following(t).next() {
        Some(c) => (c.timestamp().as_second() + r.range(-7300, 7300)).min(Timestamp::MAX.as_second()),
        None => t.as_second(),
    }
}

fn zones(r: &mut Rng, n: u64) -> String {
    let mut out = String::new();
    for name in ZONES {
        let tz = zone(name);
        for i in 0..n / 20 {
            let s = match i % 3 { 0 => second(r), 1 => near_change(r, &tz), _ => {
                let t = Timestamp::from_second(second(r)).unwrap();
                let c = tz.following(t).next().map_or(t, |c| c.timestamp());
                (c.as_second() - r.below(2) as i64).max(Timestamp::MIN.as_second())
            } };
            let t = Timestamp::from_second(s).unwrap();
            let info = tz.to_offset_info(t);
            write!(out, "{name}\t{s}\t{},{},{}", info.offset().seconds(), info.dst().is_dst(), info.abbreviation()).unwrap();
            let shown = tz.to_datetime(t);
            // Also a clock time that need not exist.
            let dt = shown.saturating_add(Span::new().seconds(if r.one_in(2) { 0 } else { r.range(-7300, 7300) }));
            let kind = match tz.to_ambiguous_timestamp(dt).offset() {
                AmbiguousOffset::Unambiguous { offset } => format!("one,{}", offset.seconds()),
                AmbiguousOffset::Gap { before, after } => format!("gap,{},{}", before.seconds(), after.seconds()),
                AmbiguousOffset::Fold { before, after } => format!("fold,{},{}", before.seconds(), after.seconds()),
            };
            writeln!(out, "\t{dt}\t{kind}").unwrap();
        }
    }
    out
}

fn date(r: &mut Rng) -> Date {
    let y = match r.below(6) { 0 => r.range(-9999, 9999), 1 => *r.pick(&[-9999, 9999, 0, -1, 1, 2000, 1900]), _ => r.range(1970, 2060) } as i16;
    let first = civil::date(y, r.range(1, 12) as i8, 1);
    let d = if r.one_in(3) { first.days_in_month() } else { r.range(1, first.days_in_month() as i64) as i8 };
    civil::date(y, first.month(), d)
}

fn civil_part(r: &mut Rng, n: u64) -> String {
    let mut out = String::new();
    for _ in 0..n {
        let d = date(r);
        let w = d.iso_week_date();
        write!(out, "{d}\t{},{},{},{}", w.year(), w.week(), d.weekday().to_monday_one_offset(), d.day_of_year()).unwrap();
        let nth = *r.pick(&[-5, -2, -1, 1, 2, 4, 5]);
        match d.nth_weekday_of_month(nth, d.weekday()) {
            Ok(x) => write!(out, "\t{nth},{x}").unwrap(),
            Err(_) => write!(out, "\t{nth},!").unwrap(),
        }
        let unit = r.below(7);
        let size = *r.pick(&[1i64, 1, 3, 40, 400, 9000, 20000, 200000, 8000000]);
        let size = match unit { 0 => size.min(20000), 1 => size.min(240000), 4 => size, _ => size };
        let k = r.range(-size, size);
        let name = *r.pick(ZONES);
        let tz = zone(name);
        let t = Timestamp::from_second(near_change(r, &tz)).unwrap();
        let z = t.to_zoned(tz);
        let s = Span::new();
        let span = match unit {
            0 => s.try_years(k), 1 => s.try_months(k), 2 => s.try_weeks(k), 3 => s.try_days(k),
            4 => s.try_hours(k), 5 => s.try_minutes(k), _ => s.try_seconds(k),
        };
        let got = span.and_then(|s| z.checked_add(s));
        let got = match got { Ok(z) => format!("{} {}", z.datetime(), z.offset().seconds()), Err(e) => format!("!{e}") };
        writeln!(out, "\t{name}\t{}\t{unit},{k}\t{got}", t.as_second()).unwrap();
    }
    out
}

const LETTERS: &[u8] = b"%AaBbCcDdeFfGgHhIjklMmNnPpQqRrSsTtUuVWwXxYyZz";

fn directive(r: &mut Rng, known: &[u8], wild: bool) -> String {
    let mut s = String::from("%");
    let plain = r.one_in(2);
    if !plain && r.one_in(2) { s.push(*r.pick(b"_0-^#") as char) }
    if !plain && r.one_in(3) { write!(s, "{}", r.pick(&[0, 1, 2, 3, 4, 5, 9, 10, 19, 25])).unwrap() }
    let c = *r.pick(known) as char;
    if (c == 'z' || c == 'Q') && r.one_in(2) { for _ in 0..r.range(1, 3) { s.push(':') } }
    if c == 'f' && r.one_in(2) { s.push('.'); if r.one_in(2) { write!(s, "{}", r.below(12)).unwrap() } }
    if wild && r.one_in(60) { s.push_str(r.pick(&["E", "?", ".", ".Y", ":", "300", "99999999999999999999", "\u{e9}", ""])) } else { s.push(c) }
    s
}

fn pattern(r: &mut Rng, known: &[u8], wild: bool) -> String {
    let mut s = String::new();
    for _ in 0..r.range(1, 5) {
        s.push_str(&directive(r, known, wild));
        s.push_str(r.pick(&["", " ", "-", ":", "/", " at ", "T", "\u{e9}"]));
    }
    if wild && r.one_in(80) { s.push('%') }
    s
}

fn format_part(r: &mut Rng, n: u64) -> String {
    let mut out = String::new();
    for _ in 0..n {
        let name = *r.pick(ZONES);
        let s = if r.one_in(3) { near_change(r, &zone(name)) } else { second(r) };
        let nanos = match r.below(4) { 0 | 1 => 0, 2 => r.range(0, 999_999_999), _ => r.range(0, 999) * 1_000_000 };
        let t = Timestamp::from_nanosecond((s as i128 * 1_000_000_000 + nanos as i128).min(Timestamp::MAX.as_nanosecond())).unwrap();
        let (s, nanos) = floor(t);
        let z = t.to_zoned(zone(name));
        let kind = *r.pick(&["zoned", "zoned", "zoned", "utc", "clock"]);
        let tm = match kind { "zoned" => BrokenDownTime::from(&z), "utc" => BrokenDownTime::from(t), _ => BrokenDownTime::from(z.datetime()) };
        let (lenient, posix) = (r.one_in(3), r.one_in(2));
        let p = pattern(r, LETTERS, true);
        let mut got = String::new();
        let res = if posix { tm.format_with_config(&Config::new().custom(PosixCustom::new()).lenient(lenient), &p, &mut got) }
            else { tm.format_with_config(&Config::new().lenient(lenient), &p, &mut got) };
        let got = match res { Ok(()) => esc(&got), Err(e) => format!("!{}", esc(&e.to_string())) };
        writeln!(out, "{kind}\t{name}\t{s}\t{nanos}\t{}{}\t{}\t{got}", if lenient { "l" } else { "-" }, if posix { "p" } else { "-" }, esc(&p)).unwrap();
    }
    out
}

fn show<T: std::fmt::Display>(v: Option<T>) -> String { v.map_or("-".into(), |v| v.to_string()) }
fn answer<T: std::fmt::Display>(v: Result<T, jiff::Error>) -> String { match v { Ok(v) => v.to_string(), Err(e) => format!("!{}", esc(&e.to_string())) } }

fn parse_part(r: &mut Rng, n: u64) -> String {
    let known: Vec<u8> = LETTERS.iter().copied().filter(|c| !b"cqrXxZ".contains(c)).collect();
    let mut out = String::new();
    for _ in 0..n {
        let z = Timestamp::from_second(second(r)).unwrap().to_zoned(zone(r.pick(&ZONES[..14])));
        let z = z.checked_add(Span::new().nanoseconds(if r.one_in(3) { r.range(0, 999_999_999) } else { 0 })).unwrap_or(z);
        let wild = r.one_in(8);
        let p = match r.below(10) {
            0 => "%Y-%m-%dT%H:%M:%S%z".into(),
            1 => "%a %b %e %H:%M:%S %Y".into(),
            2 => r.pick(&["%Y %U %a", "%Y %W %w", "%Y %j", "%G-W%V-%u", "%C%y-%m-%d %I:%M %p", "%p %I %d/%m/%y", "%s", "%F %T%.f %:z", "%D %R"]).to_string(),
            _ => pattern(r, if wild { LETTERS } else { &known }, wild),
        };
        let mut text = z.strftime(&p).to_string();
        for _ in 0..(if r.one_in(2) { 0 } else { r.range(1, 2) }) {
            let at = r.below(text.chars().count() as u64 + 1) as usize;
            let mut chars: Vec<char> = text.chars().collect();
            match r.below(4) {
                0 if at < chars.len() => { chars.remove(at); }
                1 if at < chars.len() => chars[at] = *r.pick(&['0', '9', '-', '+', ' ', 'x', ':', 'M', '\'', '\u{e9}', '\u{1}']),
                2 => chars.truncate(at),
                _ => chars.insert(at, *r.pick(&['0', '1', '6', '9', '-', '+', ' ', 'a', ':', '\n', '"'])),
            }
            text = chars.into_iter().collect();
        }
        parse_line(&mut out, &p, &text);
    }
    out
}

fn parse_line(out: &mut String, p: &str, text: &str) {
        write!(out, "{}\t{}\t", esc(p), esc(text)).unwrap();
        match BrokenDownTime::parse_prefix(p, text) {
            Err(e) => writeln!(out, "!{}", esc(&e.to_string())).unwrap(),
            Ok((tm, used)) => {
                let whole = match BrokenDownTime::parse(p, text) { Ok(_) => "all".into(), Err(e) => esc(&e.to_string()) };
                writeln!(out, "{used}\t{whole}\t{},{},{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}\t{}\t{}",
                    show(tm.year()), show(tm.month()), show(tm.day()), show(tm.day_of_year()), show(tm.iso_week_year()), show(tm.iso_week()),
                    show(tm.sunday_based_week()), show(tm.monday_based_week()), show(tm.hour()), show(tm.minute()), show(tm.second()),
                    show(tm.subsec_nanosecond()), show(tm.offset().map(|o| o.seconds())), show(tm.weekday().map(|w| w.to_monday_one_offset())),
                    show(tm.meridiem().map(|m| m == jiff::fmt::strtime::Meridiem::PM)), show(tm.timestamp().map(|t| t.as_second())), show(tm.iana_time_zone()),
                    answer(tm.to_datetime()), answer(tm.to_timestamp())).unwrap();
            }
        }
}

fn iso_part(r: &mut Rng, n: u64) -> String {
    let mut out = String::new();
    for i in 0..n {
        let z = Timestamp::from_second(second(r)).unwrap().to_zoned(zone(r.pick(&ZONES[..14])));
        let p = *r.pick(&["%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S%:z", "%Y%m%dT%H%M%S%z", "%Y-%m-%dt%H:%Mz", "%Y-%m-%dT%H:%M:%S.%3f%:z", "%Y-%m-%d", "%Y-%m-%dT%H",
            "%Y-%m-%dT%H:%M:%S,%f%::z[%Q]", "%Y-%m-%dT%H:%M:%S.%9f%:z[%:Q][u-ca=gregory]", "%Y-%m-%dT%H:%M:%S%:z[!%Q][_a=b-9]", "+00%Y-%m-%dT%H%:::z", "%Y-%m-%dT%H:%M:60Z"]);
        let mut chars: Vec<char> = z.strftime(p).to_string().chars().collect();
        if i % 2 == 1 {
            let at = r.below(chars.len() as u64) as usize;
            match r.below(4) {
                0 => { chars.remove(at); }
                1 => chars[at] = *r.pick(&['0', '9', '-', '+', ' ', 'Z', ':', '[', ']', '.', '!']),
                2 => chars.truncate(at),
                _ => chars.insert(at, *r.pick(&['0', '1', '-', '+', ' ', '[', ']', ':', '.', ',', '!', '/', '='])),
            }
        }
        let text: String = chars.into_iter().collect();
        iso_line(&mut out, &text);
    }
    out
}

fn iso_line(out: &mut String, text: &str) {
        let t = text.parse::<Timestamp>().map_or("!".into(), |t| t.to_string());
        let d = text.parse::<DateTime>().map_or("!".into(), |t| t.to_string());
        writeln!(out, "{}\t{t}\t{d}", esc(text)).unwrap();
}

fn human_line(out: &mut String, name: &str, base: &Zoned, text: &str) {
    let got = match parse_datetime::parse_datetime_at_date(base.clone(), text) {
        Err(_) => "!".to_string(),
        Ok(parse_datetime::ParsedDateTime::Extended(x)) => format!("far {}-{}-{} {}:{}:{}.{} {}", x.year, x.month, x.day, x.hour, x.minute, x.second, x.nanosecond, x.offset_seconds),
        Ok(parse_datetime::ParsedDateTime::InRange(z)) => format!("{} {} {}", z.datetime(), z.offset().seconds(), z.time_zone().to_offset_info(z.timestamp()).abbreviation()),
    };
    let (s, n) = floor(base.timestamp());
    writeln!(out, "{name}\t{s}\t{n}\t{}\t{got}", esc(text)).unwrap();
}

const HUMAN: &[&str] = &[
    "2024-02-29", "2023-02-29", "20240131", "99-1-2", "68-12-31", "1/31", "2/29", "1/31/2024", "2024/1/31", "31 jan 2024", "31-Jan-2024", "14nov2022", "Nov 14, 2022",
    "November 14", "Nov-14-2022", "sept 9", "10:00", "10:00:05.25", "10:00:05,123456789123", "10pm", "12 a.m.", "0am", "13pm", "22:10+01:00", "22+1", "22:00 -0330",
    "T10:00", "10:00Z", "utc", "UTC+3", "EST", "est5", "gmt-24", "utc+24:00", "edt+20:30", "PST-20", "z", "J", "nst", "tomorrow", "yesterday", "today", "now", "2 days ago", "+3 days", "- 4 days", "-1 month",
    "1 month", "next month", "last year", "3 years", "1 fortnight ago", "2 weeks hence", "1 hour", "90 minutes", "100 sec", "1.5 seconds", "-0.25 sec ago", "next friday",
    "last monday", "monday", "third tues,", "sun.", "this wed", "-2 thu", "1400", "7", "930", "2025", "(comment (nested)) ", "(open", "-", "+", "@0", "@-1.5", "@1700000000,75",
    "+99", "9999-12-31", "10000-01-01", "2147485547-1-1", "9999-12-31 23:59:59", "123456-7-8", "1 day", "24:00", "23:60", "0:0", "am", "x", "week", "days", "year ago",
    "2147483647 days", "99999999999 seconds", "2024-01-01t05", "2024-01-01 5 am", "2024-03-10 02:30", "2024-11-03 01:30", "\t", "\u{b}", "zulu", "jan", "a", "twelfth month",
];
const RULES: &[&str] = &["TZ=\"UTC\" ", "TZ=\"Asia/Tokyo\" ", "TZ=\":Europe/Paris\"", "TZ=\"EST5\"", "TZ=\"XYZ-5:30\" ", "TZ=\"none/such\" ", "TZ=\"a\\\"b\" ", "TZ=\"EST5EDT\" ", "TZ=\"UTC ", "tz=\"UTC\" ", "TZ=\"UTC-30:99:5\""];

fn human_part(r: &mut Rng, n: u64, suite: &str) -> String {
    let mut out = String::new();
    let name = "America/New_York";
    for text in suite.lines().chain(HUMAN.iter().copied()) {
        let base = Timestamp::from_second(1710000000 + 86400 * 21).unwrap().to_zoned(zone(name));
        human_line(&mut out, name, &base, text);
    }
    for _ in 0..n {
        let name = *r.pick(ZONES);
        let tz = zone(name);
        let s = if r.one_in(40) { second(r) } else if r.one_in(3) { near_change(r, &tz) } else { r.range(0, 2_100_000_000) };
        let base = Timestamp::new(s.min(253402207199), r.range(0, 1) as i32 * 500_000_000).unwrap().to_zoned(tz);
        let mut text = String::new();
        if r.one_in(8) { text.push_str(r.pick(RULES)) }
        for i in 0..r.range(1, 4) {
            if i > 0 { text.push_str(r.pick(&[" ", " ", " ", "", "  ", " (x) ", ", ", " -", "T"])) }
            text.push_str(r.pick(HUMAN));
        }
        if r.one_in(6) {
            let mut c: Vec<char> = text.chars().collect();
            let at = r.below(c.len() as u64) as usize;
            if r.one_in(2) { c.remove(at); } else { c.insert(at, *r.pick(&['0', '1', ' ', '-', ':', '+', '(', ')', '.', 's'])) }
            text = c.into_iter().collect();
        }
        human_line(&mut out, name, &base, &text);
    }
    out
}

fn unesc(s: &str) -> String {
    let mut out = String::new();
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c != '\\' { out.push(c); continue }
        match it.next().unwrap() {
            't' => out.push('\t'),
            'n' => out.push('\n'),
            'x' => { let h: String = it.by_ref().take(2).collect(); out.push(u8::from_str_radix(&h, 16).unwrap() as char) }
            c => out.push(c),
        }
    }
    out
}

/// The patterns and texts of jiff's own tests.
fn suite_part(parts: &mut [String; 4], suite: &str) {
    let z = civil::date(2024, 7, 9).at(5, 6, 7, 123_456_789).to_zoned(zone("America/New_York")).unwrap();
    for line in suite.lines() {
        let f: Vec<String> = line.split('\t').map(unesc).collect();
        match f[0].as_str() {
            "P" => parse_line(&mut parts[0], &f[1], &f[2]),
            "I" => iso_line(&mut parts[1], &f[1]),
            "R" => writeln!(parts[2], "{}\t{}", esc(&f[1]), TimeZone::posix(&f[1]).is_ok()).unwrap(),
            _ => {
                let mut got = String::new();
                let res = BrokenDownTime::from(&z).format(&f[1], &mut got);
                let got = match res { Ok(()) => esc(&got), Err(e) => format!("!{}", esc(&e.to_string())) };
                let (s, n) = floor(z.timestamp());
                writeln!(parts[3], "zoned\tAmerica/New_York\t{s}\t{n}\t--\t{}\t{got}", esc(&f[1])).unwrap();
            }
        }
    }
}

fn bench() {
    let tz = zone("=EST5EDT,M3.2.0,M11.1.0");
    let timed = |name: &str, f: &dyn Fn(i64) -> usize| {
        let best = (0..200).map(|_| {
            let at = std::time::Instant::now();
            for i in 0..1000 { std::hint::black_box(f(i)); }
            at.elapsed()
        }).min().unwrap();
        println!("{name}: {best:?}");
    };
    for (name, p) in [("format_iso", "%Y-%m-%d %H:%M"), ("format_long", "%a %b %e %H:%M:%S %Z %Y")] {
        timed(name, &|i| Timestamp::from_second(1700000000 + i * 86399).unwrap().to_zoned(tz.clone()).strftime(p).to_string().len());
    }
    timed("parse", &|_| BrokenDownTime::parse("%Y-%m-%d %H:%M:%S", "2024-07-15 16:30:59").unwrap().hour().unwrap() as usize);
    let now = Timestamp::from_second(1700000000).unwrap().to_zoned(tz.clone());
    timed("human", &|_| parse_datetime::parse_datetime_at_date(now.clone(), "next friday 10:00 +2 weeks").is_ok() as usize);
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a[1] == "bench" { return bench() }
    let seed: u64 = a[1].parse().unwrap();
    let n: u64 = a[2].parse().unwrap();
    let suite = std::fs::read_to_string(&a[3]).unwrap();
    let mut r = Rng(seed);
    let mut own: [String; 4] = Default::default();
    suite_part(&mut own, &std::fs::read_to_string(&a[4]).unwrap());
    for (name, text) in [
        ("zones", zones(&mut r, n)), ("civil", civil_part(&mut r, n)), ("format", own[3].clone() + &format_part(&mut r, n * 2)),
        ("parse", own[0].clone() + &parse_part(&mut r, n * 2)), ("iso", own[1].clone() + &iso_part(&mut r, n)), ("rules", own[2].clone()), ("human", human_part(&mut r, n * 2, &suite)),
    ] {
        println!("{name}: {}", text.lines().count());
        std::fs::write(format!("{}/{name}.txt", a[5]), text).unwrap();
    }
}
