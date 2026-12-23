//! Oracle for `packages/regex_rs`: writes its Unicode tables and fixtures from the real crates.
mod bench;
mod gen;
mod matching;
mod syntax;
mod tables;
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let a: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    match a[..] {
        ["tables", out] => tables::write(out),
        ["syntax", seed, count, out] => syntax::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["bench", source] => bench::run(source),
        ["matching", seed, count, out] => matching::write(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["sets", seed, count, out] => matching::sets(seed.parse().unwrap(), count.parse().unwrap(), out),
        ["sizes", seed, count, out] => matching::sizes(seed.parse().unwrap(), count.parse().unwrap(), out),
        _ => {
            eprintln!("usage: rx-oracle tables OUT.blood | syntax|matching|sets|sizes SEED COUNT OUT | bench BENCH.blood");
            std::process::exit(2);
        }
    }
}
