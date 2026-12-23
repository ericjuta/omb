# omb_builtins_text

The text utilities and checksums that omb's shell runs in its own process: `b2sum`, `base32`, `base64`, `cksum`, `cmp`, `comm`, `cut`, `diff`, `fold`, `head`, `md5`, `md5sum`, `nl`, `od`, `paste`, `seq`, `sha1sum`, `sha224sum`, `sha256sum`, `sha384sum`, `sha512sum`, `shasum`, `tac`, `tail`, `tr`, `uniq` and `wc`. `PARITY.md` says what differs from omp.

A utility is a file with its name: `<name>_utility()` gives its name and options, and `run_<name>` does the work. `omb_builtins` has the table that joins them; nobody else calls them.

```blood
omb_builtins_host.run_utility(omb_builtins_text.wc_utility(), move inv) { move m, mut host => omb_builtins_text.run_wc(m, mut host) }
```

Some change their arguments first, because they know spellings that the option parser does not (`head -5`, `diff -u3`). Run them with `run_rewritten` and `rewrite_cut`, `rewrite_diff`, `rewrite_fold`, `rewrite_head`, `rewrite_seq`, `rewrite_tail` or `rewrite_uniq`; the last one also wants the value of `_POSIX2_VERSION`.

`run_tail` needs `omb_xfs.watch.Watching`, because `tail -f` watches directories, and `run_diff` needs `std.sys.Fs` for the time zones.

| File | What is in it |
|---|---|
| `common.blood` | operands, names in messages, opening an operand |
| `checksum.blood` | what `cksum` and the `*sum` utilities share: printing, reading and checking lists |
| `follow.blood` | `tail -f` |
| `table_tests.blood`, `scratch_tests.blood` | a table for the tests, and how they call a utility |
| `replay_tests.blood`, `fixtures/` | calls that omp's code answered |
| `oracle/` | how the fixtures are made; `prepare.py` says how to run it |

## Good to know

- Input is streamed, also for `wc`, `tr`, `head` and `tail -n 5` of a file. What has to hold everything: `tail -n 5` and `tac` of a pipe, `tac -r`, `diff`.
- A trap would end omb, so positions and sums that depend on input are checked or stop at the largest number. A new option gets its place in the test "no utility falls over input nobody would write".
