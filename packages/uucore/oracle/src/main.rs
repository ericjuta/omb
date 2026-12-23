//! Records what the crate `uucore` 0.8.0 answers for generated input: `uucore-oracle <fixtures dir>`.
//!
//! One record is a line of fields with tabs between them. In a field `\\` is a backslash and `\xNN` a
//! byte that is not printable ASCII.

mod digests;
mod numbers;
mod system;
mod text;

use std::{fs, path::Path};

/// Marsaglia's xorshift, so that every run writes the same files.
pub struct Rng(u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() >> 11) as usize % n
    }
    pub fn pick<T: Copy>(&mut self, from: &[T]) -> T {
        from[self.below(from.len())]
    }
    /// Up to `max` pieces of `from`, joined.
    pub fn join(&mut self, from: &[&[u8]], max: usize) -> Vec<u8> {
        (0..self.below(max + 1)).flat_map(|_| self.pick(from).to_vec()).collect()
    }
}

pub fn field(bytes: impl AsRef<[u8]>) -> String {
    let mut out = String::new();
    for &b in bytes.as_ref() {
        match b {
            b'\\' => out.push_str("\\\\"),
            0x20..=0x7e => out.push(b as char),
            _ => out.push_str(&format!("\\x{b:02X}")),
        }
    }
    out
}

pub struct Out(String);

impl Out {
    pub fn row(&mut self, fields: &[&str]) {
        self.0.push_str(&fields.join("\t"));
        self.0.push('\n');
    }
}

fn main() {
    let dir = std::env::args().nth(1).expect("the fixtures directory");
    if dir == "--mb" {
        return system::print_char_lengths(&mut Rng(0x9E37_79B9_7F4A_7C15));
    }
    let files: &[(&str, fn(&mut Rng, &mut Out))] = &[
        ("quote", text::quote),
        ("zero_width", text::zero_width),
        ("quoting_style", text::quoting_style),
        ("version_cmp", text::version_cmp),
        ("glob", text::glob),
        ("numbers", numbers::parse),
        ("float_format", numbers::float_format),
        ("human", numbers::human),
        ("sizes", numbers::sizes),
        ("times", numbers::times),
        ("sums", digests::sums),
        ("encodings", digests::encodings),
        ("algorithms", digests::algorithms),
        ("modes", system::modes),
        ("permissions", system::permissions),
        ("paths", system::paths),
        ("signals", system::signal_names),
        ("locales", system::locales),
        ("char_lengths", system::char_lengths),
    ];
    for (name, write) in files {
        let mut out = Out(String::new());
        write(&mut Rng(0x9E37_79B9_7F4A_7C15), &mut out);
        fs::write(Path::new(&dir).join(format!("{name}.txt")), out.0).unwrap();
    }
}
