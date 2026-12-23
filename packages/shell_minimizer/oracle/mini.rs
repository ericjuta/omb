//! Reads `["filter", [program, sub, command, {}], input, exit]`, `["apply", command, input, exit]` or
//! `["plan", command]` from standard input, and writes what upstream returns as lines of the fixture.
use omp_shell::{minimizer::{self, MinimizerConfig, MinimizerCtx}, rec::J};
use serde_json::{Value, json};
use std::io::BufRead;
fn main() {
	std::panic::set_hook(Box::new(|_| {}));
	let config = MinimizerConfig { enabled: true, ..Default::default() };
	for line in std::io::stdin().lock().lines() {
		let v: Value = serde_json::from_str(&line.unwrap()).unwrap();
		let command = v[1].as_str().unwrap_or_else(|| v[1][2].as_str().unwrap());
		let done = std::panic::catch_unwind(|| {
			if v[0] == "plan" {
				vec![
					json!(["fuzz", "plan.analyze", [command], minimizer::plan::analyze(command).j()]),
					json!(["fuzz", "detect.detect", [command], minimizer::detect::detect(command).j()]),
				]
			} else if v[0] == "apply" {
				let input = v[2].as_str().unwrap();
				let out = minimizer::apply(command, input, v[3].as_i64().unwrap() as i32, &config);
				vec![json!(["fuzz", "engine.apply", [command, input, v[3], config.j()], out.j()])]
			} else {
				let ctx = MinimizerCtx { program: v[1][0].as_str().unwrap(), subcommand: v[1][1].as_str(), command, config: &config };
				let input = v[2].as_str().unwrap();
				let out = minimizer::filters::filter(&ctx, input, v[3].as_i64().unwrap() as i32);
				vec![json!(["fuzz", "mod.filter", [ctx.j(), input, v[3]], out.j()])]
			}
		});
		match done {
			Ok(rows) => for row in rows { println!("{row}") },
			Err(_) => eprintln!("panic: {v}"),
		}
	}
}
