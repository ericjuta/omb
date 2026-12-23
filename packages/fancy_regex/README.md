# omb_fancy_regex

The `fancy-regex` crate in Blood: look-around, backreferences, atomic groups, conditions and
subroutine calls. Patterns that need none of these run on `omb_regex_rs`, so use that package when
the pattern is known not to need them.

```blood
let re: omb_fancy_regex.Regex = omb_fancy_regex.Regex.new("(\\w)\\1")?
let c: omb_fancy_regex.Cache = omb_fancy_regex.Cache.new()
if re.find(mut c, text)? is .Some(m) { use(text[m.start..m.end]) }
```

- Keep one `Cache` for each thread. A `Regex` can be shared.
- A search can fail: `RuntimeError` says that the backtrack limit (`Options.backtrack_limit`) or the
  stack limit is reached.
- The text must be valid UTF-8. The package does not check it.
- `MatchIter` walks over matches without allocating; `find_all` returns them in a list.
- `replace_all` and `replacen` take a template with `$1` and `${name}`; `Expander` offers the Python
  style too.
- `Options` sets flags, limits, `find_not_empty` and the Oniguruma syntax.

`PARITY.md` says what differs from the crate and how that was checked.
