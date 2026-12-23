//! `jaq-oracle` reads jobs from stdin, one JSON array `[program, input]` a line, and writes for each
//! a JSON string with the results as `run_text` of the tests writes them.
//! `jaq-oracle bench program file` times parsing a file, running a program and printing.
use jaq_core::{Ctx, DataT, Error as CoreError, Exn, RunPtr, Vars, box_iter::box_once, compile, data, load, native};
use jaq_json::Val;
use jaq_std::{ValT as _, input::{self, Inputs, RcIter}};
use std::{io::{BufRead, Write}, time::Instant};

struct Kind;

impl DataT for Kind {
    type Data<'a> = &'a Data<'a>;
    type V<'a> = Val;
}

struct Data<'a> {
    lut: &'a jaq_core::Lut<Kind>,
    inputs: Inputs<'a, Val>,
}

impl<'a> data::HasLut<'a, Kind> for &'a Data<'a> {
    fn lut(&self) -> &'a jaq_core::Lut<Kind> { self.lut }
}

impl<'a> input::HasInputs<'a, Val> for &'a Data<'a> {
    fn inputs(&self) -> Inputs<'a, Val> { self.inputs }
}

// The functions below are those of upstream's crates/builtins/src/jq.rs.
fn json(v: &Val) -> Vec<u8> {
    let mut out = Vec::new();
    jaq_json::write::write(&mut out, &Default::default(), 0, v).unwrap();
    out
}

fn message(v: &Val) -> Result<Vec<u8>, CoreError<Val>> { Ok(json(&v)) }

fn tonumber(v: Val) -> Result<Val, CoreError<Val>> {
    let num = match &v {
        Val::Num(_) => return Ok(v),
        Val::TStr(s) | Val::BStr(s) if !s.contains(&0) => jaq_json::read::number(s),
        _ => None,
    };
    num.map(Val::Num).ok_or_else(|| jaq_json::msg::type_error(&v, "cannot be parsed as a number"))
}

fn table_row<'a>(v: &Val, csv: bool) -> jaq_core::ValX<'a, Val> {
    use jaq_json::msg::type_error;
    let Val::Arr(row) = v else {
        let msg = if csv { "cannot be csv-formatted, only array" } else { "cannot be tsv-formatted, only array" };
        return Err(type_error(v, msg).into());
    };
    let mut buf = Vec::new();
    for (i, field) in row.iter().enumerate() {
        if i != 0 { buf.push(if csv { b',' } else { b'\t' }); }
        match field {
            Val::Null => {}
            Val::Num(_) if field.as_f64().is_some_and(f64::is_nan) => {}
            Val::TStr(s) | Val::BStr(s) => {
                if csv { buf.push(b'"'); }
                for byte in s.iter() {
                    match byte {
                        0 => buf.extend_from_slice(b"\\0"),
                        b'"' if csv => buf.extend_from_slice(b"\"\""),
                        b'\t' if !csv => buf.extend_from_slice(b"\\t"),
                        b'\n' if !csv => buf.extend_from_slice(b"\\n"),
                        b'\r' if !csv => buf.extend_from_slice(b"\\r"),
                        b'\\' if !csv => buf.extend_from_slice(b"\\\\"),
                        byte => buf.push(*byte),
                    }
                }
                if csv { buf.push(b'"'); }
            }
            Val::Bool(_) | Val::Num(_) => buf.extend(message(field)?),
            Val::Arr(_) | Val::Obj(_) => return Err(type_error(field, "is not valid in a csv row").into()),
        }
    }
    Ok(Val::utf8_str(buf))
}

/// The filters of the `jq` command; those that need its session give their input.
fn natives() -> Vec<native::Filter<RunPtr<Kind>>> {
    let mut all: Vec<native::Filter<RunPtr<Kind>>> = vec![
        ("env", native::v(0), |cv| box_once(Ok(cv.1))),
        ("debug", native::v(0), |cv| box_once(Ok(cv.1))),
        ("stderr", native::v(0), |cv| box_once(Ok(cv.1))),
        ("halt_error", native::v(1), |mut cv| {
            let code = cv.0.pop_var();
            box_once(Err(match code.as_f64() {
                Some(code) => Exn::halt(code as i32),
                None => Exn::from(jaq_json::msg::type_error(&cv.1, "halt_error/1: number required")),
            }))
        }),
        ("input_filename", native::v(0), |cv| box_once(Ok(cv.1))),
        ("input_line_number", native::v(0), |cv| box_once(Ok(cv.1))),
        ("tonumber_", native::v(0), |cv| box_once(tonumber(cv.1).map_err(Exn::from))),
        ("@csv", native::v(0), |cv| box_once(table_row(&cv.1, true))),
        ("@tsv", native::v(0), |cv| box_once(table_row(&cv.1, false))),
    ];
    for name in ["get_search_list", "get_prog_origin", "get_jq_origin", "modulemeta"] {
        all.push((name, native::v(0), |cv| box_once(Ok(cv.1))));
    }
    all
}

fn defs() -> impl Iterator<Item = load::parse::Def<&'static str>> {
    let ours = load::parse("def tonumber: tonumber_;", |p| p.defs()).unwrap();
    jaq_core::defs().chain(jaq_std::defs()).chain(jaq_json::defs()).chain(ours).filter(|d| d.name != "builtins" || !d.args.is_empty())
}

fn report(out: &mut String, message: &str, at: Option<usize>) {
    out.push_str(message);
    if let Some(at) = at { out.push_str(&format!(" at {at}")); }
    out.push('\n');
}

fn compile(code: &str) -> Result<jaq_core::Filter<Kind>, String> {
    let run = native::run::<Kind>;
    let arena = load::Arena::default();
    let main = load::File { path: (), code };
    let mut out = String::new();
    let modules = match load::Loader::new(defs()).load(&arena, main) {
        Ok(modules) => modules,
        Err(errs) => {
            for (_, e) in errs {
                match e {
                    load::Error::Io(errs) => errs.iter().for_each(|(_, m)| report(&mut out, m, None)),
                    load::Error::Parse(errs) => errs.iter().for_each(|(m, span)| report(&mut out, m, span.map(|s| s.0))),
                }
            }
            return Err(out);
        }
    };
    let inputs = input::funs::<Kind>().into_vec().into_iter().map(run);
    let builtins: native::Filter<RunPtr<Kind>> = ("builtins", native::v(0), |cv| box_once(Ok(cv.1)));
    let funs = natives().into_iter().map(run).chain(jaq_core::funs()).chain(jaq_std::funs()).chain(jaq_json::funs()).chain(inputs)
        .chain([run(builtins)]);
    compile::Compiler::default().with_funs(funs).compile(modules).map_err(|errs| {
        for (file, errs) in errs { for (at, m) in errs { report(&mut out, &m, Some(load::span(file.code, at).start)); } }
        out
    })
}

/// At most this many results of a program are written.
const RESULTS: usize = 200;

fn run_text(code: &str, input: Val) -> Vec<u8> {
    let filter = match compile(code) { Ok(f) => f, Err(e) => return [b"compile ", e.as_bytes()].concat() };
    let more = [Val::from(1isize), Val::from(String::from("two"))].map(Ok);
    let inputs = RcIter::new(more.into_iter());
    let data = Data { lut: &filter.lut, inputs: &inputs };
    let ctx = Ctx::<Kind>::new(&data, Vars::new([]));
    let mut out = Vec::new();
    for r in filter.id.run((ctx, input)).take(RESULTS) {
        match r {
            Ok(v) => out.extend(json(&v)),
            Err(e) => {
                out.extend(b"error ");
                match e.get_err() {
                    Ok(e) => out.extend(json(&e.into_val())),
                    Err(e) => match e.get_halt() {
                        Ok(code) => out.extend(format!("halt {code}").bytes()),
                        Err(_) => out.extend(b"break"),
                    },
                }
                out.push(b'\n');
                break;
            }
        }
        out.push(b'\n');
    }
    out
}

fn bench(code: &str, path: &str) {
    let text = std::fs::read(path).unwrap();
    let filter = compile(code).unwrap();
    let mut best = [f64::MAX; 3];
    let mut size = 0;
    for _ in 0..5 {
        let t = Instant::now();
        let input = jaq_json::read::parse_single(&text).unwrap();
        let read = t.elapsed().as_secs_f64();
        let inputs = RcIter::new(core::iter::empty());
        let data = Data { lut: &filter.lut, inputs: &inputs };
        let t = Instant::now();
        let results: Vec<_> = filter.id.run((Ctx::<Kind>::new(&data, Vars::new([])), input)).collect();
        let run = t.elapsed().as_secs_f64();
        let t = Instant::now();
        let mut out = Vec::new();
        for r in &results { if let Ok(v) = r { out.extend(json(&v)); out.push(b'\n'); } }
        size = out.len();
        for (b, x) in best.iter_mut().zip([read, run, t.elapsed().as_secs_f64()]) { *b = b.min(x); }
    }
    println!("read {:.1} ms, run {:.1} ms, write {:.1} ms ({size} bytes): {code}", best[0] * 1e3, best[1] * 1e3, best[2] * 1e3);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() > 3 && args[1] == "bench" { return bench(&args[2], &args[3]) }
    let mut stdout = std::io::BufWriter::new(std::io::stdout());
    for line in std::io::stdin().lock().split(b'\n') {
        let line = line.unwrap();
        let Val::Arr(job) = jaq_json::read::parse_single(&line).unwrap() else { panic!("no job") };
        let code = String::from_utf8(job[0].try_as_bytes_owned().unwrap_or_default().to_vec()).unwrap();
        let text = std::panic::catch_unwind(|| run_text(&code, job[1].clone())).unwrap_or(b"panic".to_vec());
        stdout.write_all(&json(&Val::utf8_str(text))).unwrap();
        stdout.write_all(b"\n").unwrap();
        stdout.flush().unwrap();
    }
}
