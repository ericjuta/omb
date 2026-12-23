use std::{cell::Cell, io::Write, sync::Mutex};
use serde_json::{Value, json};
use crate::minimizer::{MinimizerConfig, MinimizerCtx, MinimizerOutput};
thread_local!(static DEPTH: Cell<u32> = const { Cell::new(0) });
static LOCK: Mutex<()> = Mutex::new(());
pub trait J { fn j(&self) -> Value; }
impl J for str { fn j(&self) -> Value { Value::String(self.to_owned()) } }
impl J for String { fn j(&self) -> Value { Value::String(self.clone()) } }
impl J for bool { fn j(&self) -> Value { json!(self) } }
impl J for i32 { fn j(&self) -> Value { json!(self) } }
impl J for u32 { fn j(&self) -> Value { json!(self) } }
impl J for u8 { fn j(&self) -> Value { json!(self) } }
impl J for usize { fn j(&self) -> Value { json!(self) } }
impl<T: J + ?Sized> J for &T { fn j(&self) -> Value { (**self).j() } }
impl<T: J> J for Option<T> { fn j(&self) -> Value { self.as_ref().map_or(Value::Null, J::j) } }
impl<T: J> J for Vec<T> { fn j(&self) -> Value { Value::Array(self.iter().map(J::j).collect()) } }
impl<T: J> J for [T] { fn j(&self) -> Value { Value::Array(self.iter().map(J::j).collect()) } }
impl<A: J, B: J> J for (A, B) { fn j(&self) -> Value { json!([self.0.j(), self.1.j()]) } }
impl<A: J, B: J, C: J> J for (A, B, C) { fn j(&self) -> Value { json!([self.0.j(), self.1.j(), self.2.j()]) } }
impl<T: J + ToOwned + ?Sized> J for std::borrow::Cow<'_, T> { fn j(&self) -> Value { (**self).j() } }
impl J for MinimizerConfig {
	fn j(&self) -> Value {
		let mut only: Vec<_> = self.only.iter().cloned().collect(); only.sort();
		let mut except: Vec<_> = self.except.iter().cloned().collect(); except.sort();
		let mut o = serde_json::Map::new();
		if self.enabled { o.insert("enabled".into(), json!(true)); }
		if !only.is_empty() { o.insert("only".into(), json!(only)); }
		if !except.is_empty() { o.insert("except".into(), json!(except)); }
		if self.max_capture_bytes != 4 * 1024 * 1024 { o.insert("max".into(), json!(self.max_capture_bytes)); }
		if self.legacy_filters_active { o.insert("legacy".into(), json!(true)); }
		if self.source_outline_level != crate::minimizer::config::OutlineLevel::Default { o.insert("aggressive".into(), json!(true)); }
		if let Some(s) = &self.raw_settings { o.insert("settings".into(), json!(s)); }
		Value::Object(o)
	}
}
impl J for MinimizerCtx<'_> {
	fn j(&self) -> Value { json!([self.program, self.subcommand, self.command, self.config.j()]) }
}
impl J for MinimizerOutput {
	fn j(&self) -> Value { json!([self.text, self.changed, self.input_bytes, self.output_bytes, self.filter, self.original_text.is_some()]) }
}
impl J for crate::minimizer::engine::MinimizerMode { fn j(&self) -> Value { json!(format!("{self:?}")) } }
impl J for crate::minimizer::filters::jvm::MvnPhase { fn j(&self) -> Value { json!(format!("{self:?}")) } }
impl J for crate::minimizer::filters::jvm::GradleTask { fn j(&self) -> Value { json!(format!("{self:?}")) } }
impl J for crate::minimizer::detect::CommandIdentity { fn j(&self) -> Value { json!([self.program, self.subcommand]) } }
impl J for crate::minimizer::primitives::CapClass { fn j(&self) -> Value { json!(format!("{self:?}")) } }
impl J for crate::minimizer::plan::ChainSegment {
	fn j(&self) -> Value { json!([self.command, self.source_at, self.source_len, self.program, self.run_if_previous_succeeded, self.suppress_errexit]) }
}
impl J for crate::minimizer::plan::CommandPlan {
	fn j(&self) -> Value {
		use crate::minimizer::plan::CommandPlan as P;
		match self {
			P::Single { program } => json!(["Single", program]),
			P::Piped => json!(["Piped"]),
			P::Chain { segments } => json!(["Chain", segments.j()]),
			P::Compound => json!(["Compound"]),
			P::Unsupported => json!(["Unsupported"]),
		}
	}
}
struct Guard;
impl Drop for Guard { fn drop(&mut self) { DEPTH.set(DEPTH.get() - 1); } }
pub fn call<R: J>(name: &str, args: impl FnOnce() -> Value, run: impl FnOnce() -> R) -> R {
	let Ok(path) = std::env::var("MINI_REC") else { return run() };
	let top = DEPTH.get() == 0;
	DEPTH.set(DEPTH.get() + 1);
	let _g = Guard;
	let a = top.then(args);
	let out = run();
	if let Some(a) = a {
		let t = std::thread::current();
		let line = json!([t.name().unwrap_or("?"), name, a, out.j()]).to_string();
		let _l = LOCK.lock().unwrap();
		let mut f = std::fs::OpenOptions::new().create(true).append(true).open(path).unwrap();
		writeln!(f, "{line}").unwrap();
	}
	out
}
