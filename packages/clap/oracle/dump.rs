
//! Test oracle: dumps.
#![allow(missing_docs, unreachable_pub, unused_qualifications, dead_code)]
use crate::builder::{Arg, ArgPredicate, Command, app_settings::AppSettings};
use std::fmt::Write as _;
thread_local! { pub static LOG: std::cell::RefCell<Vec<(String, String, Option<String>)>> = const { std::cell::RefCell::new(Vec::new()) }; }
pub fn take_log() -> String { let v = LOG.with(|l| std::mem::take(&mut *l.borrow_mut())); list(v, |(n, x, e)| format!("[{},{},{}]", q(&n), q(&x), opt(e, |e| q(&e)))) }
pub fn q(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), '\n' => o.push_str("\\n"),
            c if (c as u32) < 32 || c as u32 == 127 => { let _ = write!(o, "\\u{:04x}", c as u32); }
            c => o.push(c),
        }
    }
    o.push('"'); o
}
/// bytes as latin1 json string
pub fn qb(s: &std::ffi::OsStr) -> String { let t: String = s.as_encoded_bytes().iter().map(|b| *b as char).collect(); q(&t) }
fn list<T>(v: impl IntoIterator<Item = T>, f: impl Fn(T) -> String) -> String { format!("[{}]", v.into_iter().map(f).collect::<Vec<_>>().join(",")) }
fn opt<T>(v: Option<T>, f: impl Fn(T) -> String) -> String { v.map(f).unwrap_or_else(|| "null".into()) }
fn pred(p: &ArgPredicate) -> String { match p { ArgPredicate::IsPresent => "null".into(), ArgPredicate::Equals(v) => qb(v.as_os_str()) } }
fn arg(a: &Arg) -> String {
    let (vp, vt, vb) = a.value_parser.as_ref().map(|v| v.oracle_desc()).unwrap_or_default();
    let pvs = a.value_parser.as_ref().and_then(|v| v.possible_values().map(|i| i.collect::<Vec<_>>()));
    let mut fl = Vec::new();
    if a.is_required_set() { fl.push("required") }
    if a.is_allow_hyphen_values_set() { fl.push("allow_hyphen_values") }
    if a.is_allow_negative_numbers_set() { fl.push("allow_negative_numbers") }
    if a.is_global_set() { fl.push("global") }
    if a.is_next_line_help_set() { fl.push("next_line_help") }
    if a.is_hide_set() { fl.push("hide") }
    if a.is_hide_default_value_set() { fl.push("hide_default_value") }
    if a.is_hide_possible_values_set() { fl.push("hide_possible_values") }
    if a.is_hide_env_set() { fl.push("hide_env") }
    if a.is_hide_env_values_set() { fl.push("hide_env_values") }
    if a.is_hide_short_help_set() { fl.push("hide_short_help") }
    if a.is_hide_long_help_set() { fl.push("hide_long_help") }
    if a.is_require_equals_set() { fl.push("require_equals") }
    if a.is_exclusive_set() { fl.push("exclusive") }
    if a.is_trailing_var_arg_set() { fl.push("trailing_var_arg") }
    if a.is_last_set() { fl.push("last") }
    if a.is_ignore_case_set() { fl.push("ignore_case") }
    let mut o = String::from("{");
    let _ = write!(o, "\"id\":{}", q(a.id.as_str()));
    let _ = write!(o, ",\"help\":{}", opt(a.help.as_ref(), |h| q(&h.ansi().to_string())));
    let _ = write!(o, ",\"long_help\":{}", opt(a.long_help.as_ref(), |h| q(&h.ansi().to_string())));
    let _ = write!(o, ",\"action\":{}", opt(a.action.as_ref(), |h| q(&format!("{h:?}"))));
    let _ = write!(o, ",\"parser\":[{},{},{}]", q(&vp), q(&vt), q(&vb));
    let _ = write!(o, ",\"possible\":{}", opt(pvs, |v| list(v.iter(), |p| {
        let names: Vec<_> = p.get_name_and_aliases().collect();
        format!("{{\"names\":{},\"help\":{},\"hide\":{}}}", list(names, q), opt(p.get_help(), |h| q(&h.ansi().to_string())), p.is_hide_set())
    })));
    let _ = write!(o, ",\"conflicts\":{}", list(&a.conflicts, |i| q(i.as_str())));
    let _ = write!(o, ",\"flags\":{}", list(fl, q));
    let _ = write!(o, ",\"overrides\":{}", list(&a.overrides, |i| q(i.as_str())));
    let _ = write!(o, ",\"groups\":{}", list(&a.groups, |i| q(i.as_str())));
    let _ = write!(o, ",\"requires\":{}", list(&a.requires, |(p, i)| format!("[{},{}]", pred(p), q(i.as_str()))));
    let _ = write!(o, ",\"r_ifs\":{}", list(&a.r_ifs, |(i, v)| format!("[{},{}]", q(i.as_str()), qb(v.as_os_str()))));
    let _ = write!(o, ",\"r_ifs_all\":{}", list(&a.r_ifs_all, |(i, v)| format!("[{},{}]", q(i.as_str()), qb(v.as_os_str()))));
    let _ = write!(o, ",\"r_unless\":{}", list(&a.r_unless, |i| q(i.as_str())));
    let _ = write!(o, ",\"r_unless_all\":{}", list(&a.r_unless_all, |i| q(i.as_str())));
    let _ = write!(o, ",\"short\":{}", opt(a.short, |c| q(&c.to_string())));
    let _ = write!(o, ",\"long\":{}", opt(a.long.as_ref(), |c| q(c.as_str())));
    let _ = write!(o, ",\"aliases\":{}", list(&a.aliases, |(n, v)| format!("[{},{}]", q(n.as_str()), v)));
    let _ = write!(o, ",\"short_aliases\":{}", list(&a.short_aliases, |(n, v)| format!("[{},{}]", q(&n.to_string()), v)));
    let _ = write!(o, ",\"disp_ord\":{}", opt(a.disp_ord, |c| c.to_string()));
    let _ = write!(o, ",\"val_names\":{}", list(&a.val_names, |i| q(i.as_str())));
    let _ = write!(o, ",\"num_vals\":{}", opt(a.num_vals, |r| format!("[{},{}]", r.min_values(), if r.max_values() == usize::MAX { "null".into() } else { r.max_values().to_string() })));
    let _ = write!(o, ",\"delim\":{}", opt(a.val_delim, |c| q(&c.to_string())));
    let _ = write!(o, ",\"defaults\":{}", list(&a.default_vals, |i| qb(i.as_os_str())));
    let _ = write!(o, ",\"default_ifs\":{}", list(&a.default_vals_ifs, |(i, p, d)| format!("[{},{},{}]", q(i.as_str()), pred(p), opt(d.as_ref(), |d| list(d, |x| qb(x.as_os_str()))))));
    let _ = write!(o, ",\"missing\":{}", list(&a.default_missing_vals, |i| qb(i.as_os_str())));
    let _ = write!(o, ",\"env\":{}", opt(a.env.as_ref(), |e| qb(e.0.as_os_str())));
    let _ = write!(o, ",\"terminator\":{}", opt(a.terminator.as_ref(), |c| q(c.as_str())));
    let _ = write!(o, ",\"index\":{}", opt(a.index, |c| c.to_string()));
    let _ = write!(o, ",\"heading\":{}", opt(a.help_heading.as_ref().and_then(|h| h.as_ref()), |c| q(c.as_str())));
    o.push('}'); o
}
impl Command {
    pub fn oracle_dump(&self) -> String {
        use AppSettings::*;
        let all = [(IgnoreErrors,"ignore_errors"),(AllowHyphenValues,"allow_hyphen_values"),(AllowNegativeNumbers,"allow_negative_numbers"),(AllArgsOverrideSelf,"args_override_self"),(AllowMissingPositional,"allow_missing_positional"),(TrailingVarArg,"trailing_var_arg"),(DontDelimitTrailingValues,"dont_delimit_trailing_values"),(InferLongArgs,"infer_long_args"),(InferSubcommands,"infer_subcommands"),(SubcommandRequired,"subcommand_required"),(AllowExternalSubcommands,"allow_external_subcommands"),(Multicall,"multicall"),(SubcommandsNegateReqs,"subcommand_negates_reqs"),(ArgsNegateSubcommands,"args_conflicts_with_subcommands"),(SubcommandPrecedenceOverArg,"subcommand_precedence_over_arg"),(FlattenHelp,"flatten_help"),(ArgRequiredElseHelp,"arg_required_else_help"),(NextLineHelp,"next_line_help"),(DisableColoredHelp,"disable_colored_help"),(DisableHelpFlag,"disable_help_flag"),(DisableHelpSubcommand,"disable_help_subcommand"),(DisableVersionFlag,"disable_version_flag"),(PropagateVersion,"propagate_version"),(Hidden,"hide"),(HidePossibleValues,"hide_possible_values"),(HelpExpected,"help_expected"),(NoBinaryName,"no_binary_name"),(Built,"built")];
        let st = |s: Option<&crate::builder::StyledStr>| opt(s, |h| q(&h.ansi().to_string()));
        let mut o = String::from("{");
        let _ = write!(o, "\"name\":{}", q(self.get_name()));
        let _ = write!(o, ",\"bin_name\":{}", opt(self.get_bin_name(), q));
        let _ = write!(o, ",\"display_name\":{}", opt(self.get_display_name(), q));
        let _ = write!(o, ",\"version\":{}", opt(self.get_version(), q));
        let _ = write!(o, ",\"long_version\":{}", opt(self.get_long_version(), q));
        let _ = write!(o, ",\"author\":{}", opt(self.get_author(), q));
        let _ = write!(o, ",\"about\":{}", st(self.get_about()));
        let _ = write!(o, ",\"long_about\":{}", st(self.get_long_about()));
        let _ = write!(o, ",\"before_help\":{}", st(self.get_before_help()));
        let _ = write!(o, ",\"before_long_help\":{}", st(self.get_before_long_help()));
        let _ = write!(o, ",\"after_help\":{}", st(self.get_after_help()));
        let _ = write!(o, ",\"after_long_help\":{}", st(self.get_after_long_help()));
        let _ = write!(o, ",\"usage\":{}", st(self.get_overridden_usage()));
        let _ = write!(o, ",\"help\":{}", st(self.get_override_help()));
        let _ = write!(o, ",\"template\":{}", st(self.get_help_template()));
        let _ = write!(o, ",\"term_width\":{}", opt(self.get_term_width(), |w| w.to_string()));
        let _ = write!(o, ",\"max_term_width\":{}", opt(self.get_max_term_width(), |w| w.to_string()));
        let _ = write!(o, ",\"aliases\":{}", list(self.get_all_aliases(), |n| format!("[{},{}]", q(n), self.get_visible_aliases().any(|v| v == n))));
        let _ = write!(o, ",\"short_flag\":{}", opt(self.get_short_flag(), |c| q(&c.to_string())));
        let _ = write!(o, ",\"long_flag\":{}", opt(self.get_long_flag(), q));
        let _ = write!(o, ",\"disp_ord\":{}", self.get_display_order());
        let _ = write!(o, ",\"value_name\":{}", opt(self.get_subcommand_value_name(), q));
        let _ = write!(o, ",\"sub_heading\":{}", opt(self.get_subcommand_help_heading(), q));
        let _ = write!(o, ",\"settings\":{}", list(all.iter().filter(|(s, _)| self.is_set(*s)), |(_, n)| q(n)));
        let _ = write!(o, ",\"groups\":{}", list(self.get_groups(), |g| format!("{{\"id\":{},\"args\":{},\"required\":{},\"requires\":{},\"conflicts\":{},\"multiple\":{}}}", q(g.id.as_str()), list(&g.args, |i| q(i.as_str())), g.required, list(&g.requires, |i| q(i.as_str())), list(&g.conflicts, |i| q(i.as_str())), g.multiple)));
        let _ = write!(o, ",\"args\":{}", list(self.get_arguments(), arg));
        let _ = write!(o, ",\"subcommands\":{}", list(self.get_subcommands(), |s| s.oracle_dump()));
        o.push('}'); o
    }
}
impl crate::ArgMatches {
    pub fn oracle_dump(&self) -> String {
        let mut o = String::from("{\"args\":[");
        for (n, (id, m)) in self.args.iter().enumerate() {
            if n > 0 { o.push(',') }
            let src = match m.source() { None => 0, Some(crate::parser::ValueSource::DefaultValue) => 1, Some(crate::parser::ValueSource::EnvVariable) => 2, Some(crate::parser::ValueSource::CommandLine) => 3 };
            let _ = write!(o, "[{},{},{},{}]", q(id.as_str()), src, list(m.indices(), |i| i.to_string()), list(m.raw_vals(), |g| list(g, |v| qb(v))));
        }
        o.push_str("],\"sub\":");
        match &self.subcommand { None => o.push_str("null"), Some(s) => { let _ = write!(o, "[{},{}]", q(&s.name), s.matches.oracle_dump()); } }
        o.push('}'); o
    }
}
