use std::io;
use std::sync::{Arc, Mutex};

use bstr::{BStr, BString};
use omp_shell::bash::event::{OriginChain, RedirInfo, RedirKind, SourceOrigin, SpanOwned};
use omp_shell::bash::store::{Job, JobState, KeyBuf, MiscKey, OptId, Record, Sticky, Table, TrapKey, Var, ZshScope};
use omp_shell::bash::{
    Attrs, CallId, ChildRedir, ChildRedirs, CtlChar, CustomEvent, Diag, Event, EventData, EventKind, EventMask, EventSink,
    FileKind, IntrinsicId, JobId, Lineage, Lost, ModeId, NativeRef, OpenFlags, Origin, RestoreReport, Rlimit, RunId, SigTarget,
    Signal, TermFlag, Termios, UnitId, VarValue, Vpid, WaitKey,
};
use omp_shell::bash::zshopt::ZshOpt;
use omp_shell::testkit::fault;
use serde::Serialize;
use strum::VariantNames;

fn row(kind: &str, key: impl std::fmt::Display, value: impl std::fmt::Display) {
    println!("{kind}\t{key}\t{}", value.to_string().replace('\\', "\\\\").replace('\n', "\\n").replace('\t', "\\t"));
}

fn stored<T: Serialize>(key: &str, value: &T) {
    let bytes = postcard::to_allocvec(value).unwrap();
    row("stored", key, bytes.iter().map(|b| format!("{b:02x}")).collect::<String>());
}

fn b(text: &str) -> BString { BString::from(text) }

struct Sink(Mutex<Vec<String>>);

impl EventSink for Sink {
    fn mask(&self) -> EventMask { EventMask::ALL }
    fn event(&self, ev: &Event<'_>) { self.0.lock().unwrap().push(serde_json::to_string(ev).unwrap()) }
}

fn names() {
    macro_rules! list { ($($t:ty),*) => { $( for (i, n) in <$t as VariantNames>::VARIANTS.iter().enumerate() {
        row(concat!("name ", stringify!($t)), i, n) } )* } }
    list!(ZshOpt, IntrinsicId, OptId, Signal, EventKind, Table, Rlimit, MiscKey, ModeId, FileKind, RedirKind);
}

fn records() {
    stored("u64", &(0u64, 127u64, 128u64, 300u64, u64::MAX));
    stored("i64", &(0i64, -1i64, 1i64, 63i64, -64i64, 64i64, i64::MIN, i64::MAX));
    stored("text", &("", "é", b("a\u{0}"), Some(true), None::<bool>));
    let scope = Record::Scope { func: Some(b("f")), positional: Some(vec![b("1"), b("")]), zsh: Some(Box::new(ZshScope {
        mode: ModeId::Zsh, opts: Default::default(), sticky: Some(Sticky { mode: ModeId::Ksh, full: true, on: vec![ZshOpt::Xtrace], off: vec![ZshOpt::Aliases] }),
        restore_sticky: true, traps: vec![], lossy: 5, pat_disables: vec![b("*")], keep_underscore: true, underscore: None, specials: vec![b("SECONDS")],
    })) };
    let list: Vec<(&str, KeyBuf, Record)> = vec![
        ("scalar", KeyBuf::Var(b("PATH")), Record::Var(Var { attrs: Attrs::EXPORT.with(Attrs::ZSH_RIGHT_Z).with_width(300), value: VarValue::Str(b("/bin")) })),
        ("indexed", KeyBuf::Var(b("a")), Record::Var(Var { attrs: Attrs::INDEXED, value: VarValue::Indexed(vec![(0, b("x")), (300, b("y"))].into()) })),
        ("assoc", KeyBuf::Var(b("h")), Record::Var(Var { attrs: Attrs::ASSOC, value: VarValue::Assoc(vec![(b("k"), b("v"))].into()) })),
        ("scope", KeyBuf::Scope(3), scope),
        ("local", KeyBuf::Local { depth: 1, name: b("x") }, Record::Unset),
        ("alias", KeyBuf::Alias(b("ll")), Record::Alias(b("ls -l"))),
        ("zsh alias", KeyBuf::ZshAlias { suffix: true, name: b("txt") }, Record::Alias(b("cat"))),
        ("opt", KeyBuf::Opt(OptId::Errexit), Record::Opt(true)),
        ("zsh opt", KeyBuf::ZshOpt(ZshOpt::Xtrace), Record::Opt(false)),
        ("trap", KeyBuf::Trap(TrapKey::Signal(Signal::Int)), Record::Trap { mode: ModeId::Bash, action: b("x") }),
        ("exit trap", KeyBuf::Trap(TrapKey::Exit), Record::Trap { mode: ModeId::ZshCsh, action: b("") }),
        ("proc", KeyBuf::Proc(Vpid(200)), Record::Proc { parent: Some(Vpid(1)), status: Some(-1) }),
        ("dirs", KeyBuf::DirStack, Record::DirStack(vec![b("/"), b("/tmp")])),
        ("hash", KeyBuf::CmdHash(b("ls")), Record::CmdHash { path: b("/bin/ls"), hits: 2 }),
        ("misc", KeyBuf::Misc(MiscKey::Umask), Record::Misc(b("022"))),
        ("job", KeyBuf::Job(JobId(3)), Record::Job(Job { id: JobId(3), number: 1, vpid: Vpid(9), text: b("sleep 1"),
            state: JobState::Stopped(Signal::Tstp), control: true, notified: false, nohup: true, inherited: false, wd: b("/"), os_pid: Some(77) })),
        ("done", KeyBuf::Job(JobId(4)), Record::Job(Job { id: JobId(4), number: 2, vpid: Vpid(9), text: b(""),
            state: JobState::Done(130), control: false, notified: true, nohup: false, inherited: true, wd: b(""), os_pid: None })),
    ];
    for (name, key, record) in &list {
        stored(&format!("key {name}"), key);
        stored(&format!("record {name}"), record);
    }
    let mut t = Termios::default();
    t.set(TermFlag::Echo, true);
    t.set_char(CtlChar::Eof, Some(4));
    t.ispeed = 9600;
    t.os = vec![1, 2];
    stored("termios", &t);
    stored("lineage", &Lineage { label: 500, detached: true, unit: None });
    stored("redirs", &ChildRedirs { list: vec![
        ChildRedir::Open { fds: vec![1, 2], path: b("/f"), flags: OpenFlags::WRITE.with(OpenFlags::NONBLOCK), mode: 0o644, diag: b("d") },
        ChildRedir::Dup { fd: 1, src: -1, diag: b("") }, ChildRedir::Close { fd: 9 }], exec_diag: b("e") });
    stored("report", &report());
    stored("unit", &unit());
}

fn unit() -> UnitId { serde_json::from_str(&format!("\"{}\"", "0123456789abcdef".repeat(4))).unwrap() }

fn report() -> RestoreReport {
    RestoreReport { vprocs: 1, runs: 2, reissued_fs: 3, tasks_resumed: 4, abandoned: vec![RunId(5), RunId(6)], lost: vec![
        Lost::Ext { vpid: Vpid(1), pid: 2 }, Lost::Task { vpid: Vpid(1), native: NativeRef(2) },
        Lost::Pending { vpid: Vpid(1), kind: FileKind::Pipe }, Lost::Vproc { vpid: Vpid(1) },
        Lost::Fd { vpid: Vpid(1), fd: 3, kind: FileKind::Tty }] }
}

fn payloads() {
    use omp_shell::bash::event::{AssignScope, Construct, ResolvedKind};
    use omp_shell::bash::fs::FsOp;
    use omp_shell::bash::event::NodeKind;
    let argv = vec![b("a\"b"), BString::from(vec![0xffu8, 1])];
    let assigns = vec![(b("x"), b("1"))];
    let redirs = vec![RedirInfo { fd: 2, op: RedirKind::DupOut, target: b("1") }];
    let span = SpanOwned { unit: unit(), lo: 1, hi: 2, line: 3, col: 4 };
    let report = report();
    let origins = [Origin::Command, Origin::File(b("/f")), Origin::Stdin, Origin::Eval, Origin::Trap, Origin::Function(b("f")),
        Origin::PromptCommand, Origin::Prompt, Origin::NestedShell { parent: span }];
    let keys = [WaitKey::Read { fd: 0 }, WaitKey::Write { fd: 1 }, WaitKey::Proc(Vpid(2)), WaitKey::Ext { pid: 3 }, WaitKey::Spawn { path: b("/p") },
        WaitKey::Call(CallId(4)), WaitKey::Task(NativeRef(5)), WaitKey::Fs { op: FsOp::ReadDir, path: b("/d") }, WaitKey::Job(JobId(6)), WaitKey::Signal];
    let custom = CustomEvent { name: b("n"), payload: b("{}") };
    let mut list: Vec<EventData<'_>> = origins.iter().map(|origin| EventData::RunStart { tag: 1, origin }).collect();
    list.extend(keys.iter().map(|key| EventData::Blocked { key }));
    list.extend([
        EventData::RunEnd { status: -1 }, EventData::CmdStart { node_kind: NodeKind::ArithFor },
        EventData::CmdExpanded { argv: &argv, assigns: &assigns, redirs: &redirs, resolved: ResolvedKind::SelfShell },
        EventData::CmdEnd { status: 1, dur_ns: 5, pipestatus: &[0, 1] },
        EventData::Assign { name: BStr::new("n"), value: BStr::new("\u{1}\t"), full_len: 9, scope: AssignScope::Local },
        EventData::Branch { construct: Construct::CaseArm, taken: true, status: 0 },
        EventData::IterStart { n: 1, var: BStr::new("i"), value: BStr::new("v") }, EventData::LoopEnd { iterations: 3 },
        EventData::FuncEnter { name: BStr::new("f"), args: &argv, depth: 1 }, EventData::FuncExit { name: BStr::new("f"), status: 0 },
        EventData::SourceEnter { path: BStr::new("/s") }, EventData::EvalEnter, EventData::Exit { status: 3 },
        EventData::Subshell { child: Vpid(2), script_file: false }, EventData::Pipeline { stages: &[Vpid(1), Vpid(2)] },
        EventData::Background { job: JobId(1), pid: Vpid(2) }, EventData::Spawn { pid: 1, argv: &argv }, EventData::Call { id: CallId(1), argv: &argv },
        EventData::TaskStart { native: NativeRef(1), argv: &argv }, EventData::Redirect { redir: &redirs[0] },
        EventData::Trap { trap: TrapKey::Signal(Signal::Rtmax14) }, EventData::Trap { trap: TrapKey::Debug },
        EventData::Signal { sig: Signal::Rtmin1, target: SigTarget::Label(2) }, EventData::Signal { sig: Signal::Int, target: SigTarget::All },
        EventData::Signal { sig: Signal::Hup, target: SigTarget::Tree(Vpid(3)) }, EventData::Signal { sig: Signal::Hup, target: SigTarget::Job(JobId(3)) },
        EventData::Stopped { job: Some(JobId(1)) }, EventData::Continued { job: None }, EventData::ErrExit { status: 1 },
        EventData::Diag { code: "Readonly", message: BStr::new("m") }, EventData::Suspended, EventData::Restored { report: &report },
        EventData::Lost { lost: &report.lost[1] }, EventData::Custom(&custom),
    ]);
    for (i, data) in list.iter().enumerate() { row("payload", i, serde_json::to_string(data).unwrap()) }
    let _ = (OriginChain::default(), None::<SourceOrigin>);
}

fn events() {
    let sink = Arc::new(Sink(Mutex::new(Vec::new())));
    let host = omp_shell::testkit::FakeHost::new().with_event_sink(sink.clone());
    let mut rig = fault::Rig::new(host, fault::skeleton_init(&[]));
    rig.run(omp_shell::bash::Script::command(b"x=1; eval ': a'\n".to_vec()), fault::Fault::None);
    for (i, line) in sink.0.lock().unwrap().iter().enumerate() { row("event", i, line) }
}

fn diags() {
    use omp_shell::bash::diag::{render, render_zsh, DiagSite, ZshSite};
    let e = || io::Error::from_raw_os_error(2);
    let n = || b("n\u{e9}");
    let list = vec![
        Diag::CommandNotFound { name: BString::from(b"a\xff\x01".to_vec()) }, Diag::CommandNotFound { name: n() }, Diag::NoSuchFile { name: n() }, Diag::PermissionDenied { name: n() },
        Diag::IsADirectory { name: n() }, Diag::CannotExecute { name: n(), err: e() }, Diag::SignalSetup { sig: Signal::Int, err: e() },
        Diag::BinaryFile { name: n() }, Diag::StartFailed { name: n(), err: io::Error::other("own text") }, Diag::Syntax { msg: b("m") },
        Diag::SyntaxContext { text: b("fi") }, Diag::Unsupported { what: "x".into() }, Diag::InvalidIdent { name: n() }, Diag::Readonly { name: n() },
        Diag::Unbound { name: BString::from(b"a\xff\n".to_vec()) }, Diag::NoMatch { pattern: n() }, Diag::BadSubst { text: n() }, Diag::ParamUnset { name: n(), msg: b("m") },
        Diag::Arith { expr: b("1/0"), msg: "division by 0".into(), token: b("0") }, Diag::CircularNameref { name: n() }, Diag::NamerefDepth { name: n() },
        Diag::Several { diags: vec![Diag::Readonly { name: n() }, Diag::BadFd { fd: 3 }] },
        Diag::NumericArg { cmd: "c".into(), arg: n() }, Diag::TooManyArgs { cmd: "c".into() }, Diag::InvalidOption { cmd: "c".into(), opt: n() },
        Diag::InvalidSignal { cmd: "c".into(), spec: n() }, Diag::NoSuchJob { cmd: "c".into(), spec: n() }, Diag::WriteError { cmd: "c".into(), err: io::ErrorKind::BrokenPipe.into() },
        Diag::Io { path: n(), err: e() }, Diag::AmbiguousRedirect { word: n() }, Diag::NoClobber { path: n() }, Diag::BadFd { fd: 9 }, Diag::FuncNest { name: n(), max: 3 },
        Diag::NotABuiltin { name: n() }, Diag::Tool { tool: n(), msg: b("m") }, Diag::LocaleApprox { name: n() }, Diag::ModeLossy { what: "x".into() },
        Diag::BadPattern { pattern: n() }, Diag::NoSuchOption { name: n() }, Diag::ModuleUnavailable { name: n() }, Diag::BadMathExpr { msg: b("m") },
        Diag::BadAssign { name: n(), what: "w".into() }, Diag::ZshSubscript { msg: b("m") }, Diag::ZshSubst { msg: b("m") }, Diag::ZshFileExp { msg: b("m") },
        Diag::Lost { name: n() }, Diag::StoreFailed, Diag::CannotAssign { text: n() }, Diag::SubstrNegative { expr: n() }, Diag::InvalidIndirect { name: n() },
        Diag::InvalidVarName { name: n() }, Diag::NotFound { name: n() }, Diag::InvalidAlias { name: n() }, Diag::Usage { msg: "u".into() },
        Diag::Readonly { name: n() }.by("c"), Diag::BadSubscript { shown: n() }.by("c"), Diag::ZshAtLine { line: 7, msg: b("m") }, Diag::Warning { msg: b("m") },
        Diag::Eval { diag: Box::new(Diag::Syntax { msg: b("m") }) }, Diag::ComsubSyntax { line: 4, msg: b("m") },
        Diag::ArithSubscript { expr: b("1+"), msg: "x".into(), token: b("+") }, Diag::Refused { name: n(), err: e() },
        Diag::BadInterpreter { name: n(), interp: b("/i"), err: e() }, Diag::RequiredFileMissing { name: n() },
    ];
    for (i, d) in list.iter().enumerate() {
        row("diag code", i, d.code());
        let text = |v: Vec<u8>| BString::from(v).escape_ascii().to_string();
        for (name, origin, utf8) in [("command", Origin::Command, true), ("file", Origin::File(b("f")), false)] {
            row(&format!("diag {name}"), i, text(render(d, DiagSite { shell_name: b"sh", origin: &origin, line: 5, utf8 })));
        }
        row("diag zsh", i, text(render_zsh(d, ZshSite { prefix: b"f", line: 5, utf8: true })));
        row("diag zsh bare", i, text(render_zsh(d, ZshSite { prefix: b"", line: 0, utf8: false })));
    }
}

fn main() {
    assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
    names();
    records();
    payloads();
    diags();
    events();
}
