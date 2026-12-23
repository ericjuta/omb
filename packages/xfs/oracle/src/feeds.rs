use crate::{esc, rng::Rng};
use grep_matcher::LineTerminator;
use grep_regex::RegexMatcherBuilder;
use grep_searcher::{BinaryDetection, Encoding, Searcher, SearcherBuilder, Sink, SinkContext, SinkContextKind, SinkFinish, SinkMatch};
use std::{fmt::Write, io};

/// Writes down every call, and says stop at the `stop`th match.
struct Recorder { out: String, matches: usize, stop: usize }

fn num(n: Option<u64>) -> String { n.map_or("-".into(), |n| n.to_string()) }

impl Sink for Recorder {
    type Error = io::Error;
    fn matched(&mut self, _: &Searcher, m: &SinkMatch<'_>) -> Result<bool, io::Error> {
        let r = m.bytes_range_in_buffer();
        assert_eq!(&m.buffer()[r], m.bytes());
        write!(self.out, " M{}@{}:{}", num(m.line_number()), m.absolute_byte_offset(), esc(m.bytes()).replace(' ', "\\x20")).unwrap();
        self.matches += 1;
        Ok(self.matches != self.stop)
    }
    fn context(&mut self, _: &Searcher, c: &SinkContext<'_>) -> Result<bool, io::Error> {
        let kind = match c.kind() { SinkContextKind::Before => 'b', SinkContextKind::After => 'a', SinkContextKind::Other => 'o' };
        write!(self.out, " {kind}{}@{}:{}", num(c.line_number()), c.absolute_byte_offset(), esc(c.bytes()).replace(' ', "\\x20")).unwrap();
        Ok(true)
    }
    fn context_break(&mut self, _: &Searcher) -> Result<bool, io::Error> { self.out.push_str(" --"); Ok(true) }
    fn binary_data(&mut self, _: &Searcher, at: u64) -> Result<bool, io::Error> { write!(self.out, " B{at}").unwrap(); Ok(true) }
    fn begin(&mut self, _: &Searcher) -> Result<bool, io::Error> { self.out.push_str("begin"); Ok(true) }
    fn finish(&mut self, _: &Searcher, f: &SinkFinish) -> Result<(), io::Error> { write!(self.out, " end{},{}", f.byte_count(), num(f.binary_byte_offset())).unwrap(); Ok(()) }
}

const PATTERNS: &[&str] = &["foo", "foo|baz", "foo\\nbar|baz", "^", "$", "^$", "\\bfoo\\b", "x*", "o\\s", "\\s", "[^x]", "\\Afoo", "foo\\z", "\\w+\\n\\w", "a.*o", "é", "\\d", "(?s)f.*r", "\\r", "foo\\r?$", "\\x00", "zzz", "\\n\\n", "\\n"];
const WORDS: &[&str] = &["foo", "bar", "baz", "foo", "x", "é", " ", "1", "o", "fo", "\r", "\u{1F600}"];

fn text(r: &mut Rng, end: &str) -> Vec<u8> {
    let mut out = String::new();
    for _ in 0..r.below(14) {
        for _ in 0..r.below(4) { out.push_str(r.pick(WORDS)); }
        if r.below(25) == 0 { out.push('\0'); }
        if r.below(8) == 0 { out.push('\r'); }
        out.push_str(if r.below(15) == 0 { "\n" } else { end });
    }
    if r.below(3) == 0 { out.pop(); }
    let utf16 = |big: bool| out.encode_utf16().flat_map(|u| if big { u.to_be_bytes() } else { u.to_le_bytes() }).collect::<Vec<u8>>();
    let mut bytes = match r.below(16) { 0 => [&b"\xFF\xFE"[..], &utf16(false)].concat(), 1 => [&b"\xFE\xFF"[..], &utf16(true)].concat(), 2 => [&b"\xEF\xBB\xBF"[..], out.as_bytes()].concat(), 3 => utf16(false), 4 => utf16(true), _ => out.into_bytes() };
    for _ in 0..(if r.below(6) == 0 { 1 + r.below(3) } else { 0 }) { let at = r.below(bytes.len() + 1); bytes.insert(at, r.pick(&[0xFF, 0xD8, 0xE2, 0x80, 0xDC, 0x00])); }
    if r.below(12) == 0 && !bytes.is_empty() { bytes.pop(); }
    bytes
}

/// `FEED` lines: pattern, how the matcher is built, the searcher's options, the size of the pieces, the input, and what the sink was told.
pub fn write(seed: u64, count: usize, path: &str) {
    let mut r = Rng::new(seed);
    let mut out = String::new();
    for _ in 0..count {
        let pattern = r.pick(PATTERNS);
        let multi_line = r.below(4) == 0;
        // Which line end the matcher and the searcher have: \n, \r\n or NUL.
        let end = r.pick(&['n', 'n', 'n', 'n', 'c', '0']);
        let (bound, anchors) = (!multi_line && r.below(2) == 0, r.below(5) != 0);
        let term = match end { 'n' => LineTerminator::byte(b'\n'), 'c' => LineTerminator::crlf(), _ => LineTerminator::byte(0) };
        let mut m = RegexMatcherBuilder::new();
        m.multi_line(anchors);
        if end == 'c' { m.crlf(true); }
        m.line_terminator(None);
        let odd = bound && r.below(40) == 0;
        if bound && !odd { if end == 'c' { m.crlf(true); } else { m.line_terminator(Some(term.as_byte())); } }
        if odd { m.line_terminator(Some(b'q')); }
        let Ok(matcher) = m.build(pattern) else { continue };
        let bits = [r.below(4) == 0, r.below(8) == 0, r.below(5) != 0, r.below(10) == 0, r.below(6) != 0];
        let (before, after) = (if r.below(2) == 0 { r.below(4) } else { 0 }, if r.below(2) == 0 { r.below(4) } else { 0 });
        let max = if r.below(6) == 0 { Some(r.below(4) as u64) } else { None };
        let binary = r.pick(&['t', 't', 'q', 'c']);
        let encoding = r.pick(&['-', '-', '-', '-', '-', '-', '-', '8', 'l', 'b']);
        let heap = match r.below(12) { 0 => Some(r.below(80)), 1 => Some(200), _ => None };
        let stop = if r.below(8) == 0 { 1 + r.below(3) } else { 0 };
        let mut b = SearcherBuilder::new();
        b.line_terminator(term).multi_line(multi_line).invert_match(bits[0]).passthru(bits[1]).line_number(bits[2]).stop_on_nonmatch(bits[3]).bom_sniffing(bits[4])
            .before_context(before).after_context(after).max_matches(max).heap_limit(heap)
            .binary_detection(match binary { 't' => BinaryDetection::none(), 'q' => BinaryDetection::quit(0), _ => BinaryDetection::convert(0) })
            .encoding(match encoding { '8' => Some(Encoding::new("utf-8").unwrap()), 'l' => Some(Encoding::new("utf-16le").unwrap()), 'b' => Some(Encoding::new("utf-16be").unwrap()), _ => None });
        let input = text(&mut r, match end { 'n' => "\n", 'c' => "\r\n", _ => "\0" });
        let size = r.pick(&[1, 2, 3, 5, 16, 1000]);
        let mut rec = Recorder { out: String::new(), matches: 0, stop };
        let mut searcher = b.build();
        // Some searches panic upstream. They are told on stderr and left out.
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut s = searcher.search_push(&matcher, &mut rec);
            let mut result = Ok(());
            for piece in input.chunks(size) {
                match s.push(piece) { Ok(true) => {} Ok(false) => break, Err(e) => { result = Err(e); break } }
            }
            match result { Ok(()) => s.finish(), e => e }
        }));
        let Ok(result) = result else {
            eprintln!("panic: {pattern:?} end {end} matcher {bound} {anchors} multi_line {multi_line} {bits:?} context {before} {after} max {max:?} binary {binary} encoding {encoding} heap {heap:?} size {size} stop {stop} input {}", esc(&input));
            continue;
        };
        if let Err(e) = result { write!(rec.out, " !{}", e.to_string().replace(' ', "_")).unwrap(); }
        writeln!(out, "FEED\t{}\t{end}{}{}\t{} {before} {after} {} {binary} {encoding} {} {}\t{size} {stop}\t{}\t{}", esc(pattern.as_bytes()), if odd { 'q' } else if bound { 'b' } else { '-' }, anchors as u8,
            [&[multi_line], &bits[..]].concat().iter().map(|&b| if b { '1' } else { '0' }).collect::<String>(), num(max), num(heap.map(|h| h as u64)), "-", esc(&input), rec.out).unwrap();
    }
    std::fs::write(path, out).unwrap();
}
