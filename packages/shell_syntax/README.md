# omb_shell_syntax

The syntax of bash: its parser and printer, shell patterns, and what a command would run, for the tool that asks the user before it runs one. It stands for upstream's `crates/shell/src/bash/syntax`, `bash/pattern` and `approval.rs`.

Text is bytes everywhere. Nothing here reads a file, starts a process or needs a service.

## Parsing

```
let p = Parser.with_aliases(src, Features.EXTGLOB, aliases)
loop {
    match p.next_command() {
        .None => break,
        .Some(.Ok(c)) => run(c.list()),
        .Some(.Err(e)) => report(e.line, e.bash_msg()),
    }
}
```

`next_command` returns one top-level command at a time, so that the shell can run it before the next one is parsed. `resume` and `resume_from` go on in a new parser, also in the middle of an alias. `parse_all` takes a whole source; `parse_text` the text of a string, a here-document or an arithmetic expression.

A `CompleteCommand` owns its `Tree`. `c.list()` is a view of it, and every node is one too: `List`, `AndOr`, `Pipeline`, `Command`, `Word` and so on (`view.blood`). Node ids are dense, in preorder, and the same for the same bytes, features and aliases.

Input is nested at most `MAX_NESTING` (400) deep and has at most 16 here-documents for a command.

Substitutions that begin with a subshell, `$((a); b)` and `<((a); b)`, and those in backquotes are text for bash until it runs them. When that text does not parse, their list is empty and `text()` still has it.

## Printing

`print` and `print_list` write a command on one line (`.Compact`) or as `declare -f` does (`.DeclareF`), `print_function_as` a function under another name, `command_string` the text of a job. `to_json` and `to_shfmt_json` write the tree as JSON; the second gives nothing for a list too long for its nested form.

## Patterns

`Pattern.compile(src, PatOpts.shell(extglob, nocase, utf8))`, then `matches`, `prefix`, `suffix` and `find`. The caller gives the options bash uses in each place: `[[ ]]` always has `extglob`, and `nocasematch` does not count for `${x#p}` and `${x%p}`. A match with an empty pattern, and the replacement of an empty match, are up to the caller. `is_glob`, `last_slash` and `skips_name` are for file name expansion. For `=~` see `omb_shell_sys.ere_match`.

## Approval

`analyze_approval(command, .Bash)` says whether the command parses, whether it is one plain command or a chain of them, and which commands it would run, also in substitutions, here-documents, arithmetic and the arguments of `eval`, `trap` and `alias`. `commands` has the words of each. `valid: false` means that the user must be asked.
