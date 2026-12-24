use std::io::{BufRead, Write};
use std::os::unix::ffi::OsStringExt;
use clap_builder::oracle::{q, take_log};
fn bytes(s: &str) -> std::ffi::OsString { std::ffi::OsString::from_vec(s.chars().map(|c| c as u32 as u8).collect()) }
fn main() {
    assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
    let table = omp_builtins::extras::oracle_commands();
    let mode = std::env::args().nth(1).unwrap();
    let mut out = std::io::BufWriter::new(std::io::stdout());
    if mode == "dump" {
        for (n, f) in &table { writeln!(out, "{{\"tool\":{},\"cmd\":{}}}", q(n), f().oracle_dump()).unwrap(); }
        return;
    }
    // one JSON line per case: [tool, width, [args as latin1]]
    std::panic::set_hook(Box::new(|_| {}));
    for line in std::io::stdin().lock().lines() {
        let v: serde_json::Value = serde_json::from_str(&line.unwrap()).unwrap();
        let (tool, width) = (v[0].as_str().unwrap(), v[1].as_u64().unwrap());
        let argv: Vec<_> = v[2].as_array().unwrap().iter().map(|a| bytes(a.as_str().unwrap())).collect();
        unsafe { if width == 0 { std::env::remove_var("COLUMNS") } else { std::env::set_var("COLUMNS", width.to_string()) } }
        let f = table.iter().find(|t| t.0 == tool).unwrap().1;
        match std::panic::catch_unwind(|| f().try_get_matches_from(argv)) {
            Ok(Ok(m)) => writeln!(out, "{{\"ok\":{},\"checks\":{}}}", m.oracle_dump(), take_log()).unwrap(),
            Ok(Err(e)) => writeln!(out, "{{\"kind\":{},\"text\":{},\"checks\":{}}}", q(&format!("{:?}", e.kind())), q(&e.to_string()), take_log()).unwrap(),
            Err(_) => writeln!(out, "{{\"panic\":true}}").unwrap(),
        }
    }
}
