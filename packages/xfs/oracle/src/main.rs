//! `xfs-oracle pattern|ignore|search|select|feed SEED COUNT OUT`, `xfs-oracle grep ROOT FLAGS PATTERN RUNS OUT` or `xfs-oracle walk|tree ROOT FLAGS RUNS OUT`: what omp's own `crates/xfs` answers. `upstream` must be a link
//! to a checkout of omp.
mod feeds;
mod ignores;
mod patterns;
mod rng;
mod searches;
mod walks;

/// Printable ASCII as it is, everything else as `\xNN`.
pub fn esc(b: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::new();
    for &c in b {
        match c { b' '..=b'~' if c != b'\\' => out.push(c as char), _ => write!(out, "\\x{c:02X}").unwrap() }
    }
    out
}

fn main() {
    assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["pattern", seed, count, out] => patterns::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["ignore", seed, count, out] => ignores::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["search", seed, count, out] => searches::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["feed", seed, count, out] => feeds::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["select", seed, count, out] => searches::write_selectors(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["grep", root, flags, pattern, runs, out] => searches::write_grep(root, flags, pattern, runs.parse().unwrap(), out),
        ["walk", root, flags, runs, out] => walks::write(root, flags, runs.parse().unwrap(), out),
        ["tree", root, flags, runs, out] => walks::write_tree(root, flags, runs.parse().unwrap(), out),
        _ => { eprintln!("usage: xfs-oracle pattern|ignore|search|select|feed SEED COUNT OUT"); std::process::exit(2); }
    }
}
