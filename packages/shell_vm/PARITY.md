# Parity with upstream

Upstream: `crates/shell/src/bash/{engine,invocation}.rs`, `ir/**`, `trace/{nodes,syntax}.rs` and `vm/{api,callstack,expand,fdprobe,fsprobe,glob,locale,mode,pattern,probe,proc,quote,state}.rs`. Linux only.

## Written independently

Parts of upstream follow the sources of GNU bash or glibc. Those were not opened, but for what the next paragraph says, and their behaviour was written from the bash manual, POSIX, upstream's test modules and the output of bash 5.3.15:

- expansion (`expand`, `param`, `arith`, `fields`, `transform`, `assign`, `ansi`, the tilde), file names (`glob`), brace expansion (`brace`), which words of a command are assignments (`ir_words`);
- `FUNCNAME` and its like (`callstack`), computed variables (`specials`), the generator of `RANDOM` (`random`), the order of associative arrays (`assoc_order`);
- the command line (`invocation`), the job table (`jobs`), what a process holds (`proc`).

By mistake one session read upstream's `vm/proc.rs`, and the first 300 lines of `invocation.rs`, before it was known that they are on the list. Two other sessions, which saw neither these files nor what the first session had declared after them, wrote what they cover:

- one `invocation` and `jobs`, from upstream's test module, the manuals and the output of bash and zsh;
- one `proc`, and in `kernel` and `probe` the types of questions, answers and failures, from how the other files of this package use them and from the output of bash 5.3. What the first session had written in their place was withdrawn before it was ever committed. The second one knew its names from their uses in the other files, chose others for most, and changed the uses.

Read and ported: upstream's own `ir/{mod,asm}.rs`, `ir/lower.rs` but for its ANSI-C strings and word classes, `trace/**`, `vm/{locale,mode,pattern,probe,quote,api}.rs`, `vm/state.rs` from line 200 on but for lines 1836 to 1960, `vm/{fsprobe,fdprobe}.rs`. The zsh emulation in `mode` follows zsh (`LICENSE-zsh`).

## Checked against bash 5.3

- `fixtures/expand.txt`: 3,594 scripts, 3,000 of them generated, with expansions of every operator over strings, arrays and parameters, under 8 values of `IFS` and 5 options.
- `fixtures/invocation.txt` and `fixtures/jobs.txt`: command lines, and job numbers and marks after random events.

## Differences from bash

- In the word of `${x-word}` a list without quotes, such as `$@`, is joined with spaces and then split. bash does so too, but with an `IFS` that has a blank and another character, or with an operator (`${x-${@#a}}`) and an `IFS` without a space, it splits at other places than this does.
- `case` and `[[ ]]` join `${@#p}` with spaces. A here-string joins every changed list like an assignment does; bash joins those of `${a[@]^}` and `${a[@]:0}` with spaces.
- `${x:=word}` of a readonly variable leaves `$?` at 1; bash sets 2.
- With an empty `IFS`, bash 5.3 leaves a byte 1 before the spaces inside of the elements of `${a[*]#p}`. This does not.
- Results of file name expansion are sorted by bytes. bash sorts by `LC_COLLATE`, which is the same in `C` and `C.UTF-8`.
- `%?b` finds a job by a later command of its pipeline; bash finds none there.
- `$'\u..'` in Big5, GBK, GB18030, Shift JIS and EUC locales gives the escape and not the character. Upstream encodes it; bash asks `iconv`.
- Lists of options printed for `+o`, and with `POSIXLY_CORRECT` in the environment, were not compared.
- Not covered by a comparison: a bash on a network connection, which reads `~/.bashrc`; the text of version banners; the file of `--debugger`.

## Other shapes

| Upstream | Here |
|---|---|
| `Arc<Unit>` in caches, weak references | `UnitRef` into `Units`; the owner marks and sweeps |
| `Cx` with store, host and engine | `Kernel` and `Root`, and services |
| state that notices a changed store by its epoch | `Root.reload` |
| scopes read on demand, masks of what a scope binds, `Seen` | the store answers directly |
| zsh fields of `Vproc` and `Scratch` | kept by the layer of `Dialect` under the `vpid` |
| the syntax kept on a unit for traces (`trace_syntax`) | `unit_syntax` makes it again |
| `FuncText`, printed on first use | `definition_text` |
| probe results cached in `Scratch` | the log of `Expansion`, or the caller |
| a static list of `zsystem flock` locks | the service `FileLocks`: shells see each other's locks when they run under one layer |
| `PATHEXT`, drives and console line ends | not there: Windows |

`ParamIr.beside_list` is new: whether `$*` stands beside a list such as `"$@"`, where bash splits `"$@${a[*]#p}"`.

## Refused until later slices

- `${x@P}`: prompts come with the builtins. `Diag.Unsupported` names it.
- zsh code: `Dialect.None` refuses it. The zsh parser is not in `omb_shell_syntax` yet either.

## Not here yet

- `vm/orphans.rs`, which ends jobs of a shell that is gone, needs the scheduler (E6).
- The probes of the history, of zsh's completion dump and of `zftp`: with those builtins.
- `exported_funcs` gives the records; the text for `BASH_FUNC_name%%` comes from the function's unit when E6 defines functions.
- Restricted shells, history and prompts: E6 and E7.

## Tests

The slice has 91 tests upstream. 85 are ported, some joined or as rows of a table.

- In `omb_shell_base`, with the code: `quote` 2.
- Dropped: `probe` 3 and `fsprobe` 1, for Windows (`PATHEXT`, drives, `\r\n` of a console, Win32 errors).
- Changed: `autoload_defers_nested_functions` uses bash grammar instead of zsh's; `paths_join_like_bash` tests inner helpers that do not exist here, only its unescaping is left; `code_points_encode_like_u32cconv` lacks two Big5 characters; `edit_var_in_the_store` lacks `Seen`; whether text was printed yet, and whether a unit has `trace_syntax`, cannot be asked.
- `vm/arith.rs`'s tests are in `omb_shell_base`.

New are `expand_tests` with its fixture, the fixtures of `invocation` and `jobs`, and the tests of `fsreq` and `fdreq`; upstream tests the last two only through zsh's builtins.
