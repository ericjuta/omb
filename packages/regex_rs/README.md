# omb_regex_rs

Rust's `regex` crate in Blood: the same syntax, the same matches and the same error text. Use it wherever upstream Rust uses `regex`, `regex::bytes`, `regex_syntax` or `regex_automata`.

Searches take time in proportion to the haystack, whatever the pattern. There are no backreferences and no look-around; for those use `omb_pcre2`.

```blood
let re: omb_regex_rs.Regex = omb_regex_rs.Regex.new("(\\w+)@(\\w+)\\.com")?
let c: omb_regex_rs.Cache = omb_regex_rs.Cache.new()
if re.find(mut c, text) is .Some(m) { use(text[m.start..m.end]) }
```

## Regex

| Rust | Here |
|---|---|
| `Regex::new(p)` | `Regex.new(p)` |
| `bytes::Regex::new(p)` | `Regex.bytes(p)` |
| `LazyLock<Regex>`, `Regex::new(..).unwrap()` | `Regex.known(p, Options {})`, in a `const` or not |
| `RegexBuilder` | `Regex.build(p, Options { case_insensitive: true })` |
| `is_match`, `is_match_at` | the same, with `mut cache` first |
| `find`, `find_at`, `shortest_match` | the same; offsets come back as `Match { start, end }` |
| `find_iter` | `MatchIter.new()`, then `it.next(re, mut c, hay)`; or `find_all` |
| `captures`, `captures_at` | the same, giving `Captures` |
| `captures_iter` | `it.next_captures(re, mut c, hay, mut caps)` |
| `captures_read`, `CaptureLocations` | `captures_read(mut c, hay, mut caps)` |
| `split`, `splitn` | the same, giving `Vec<Match>` of the pieces |
| `replace`, `replacen`, `replace_all` | `replacen(mut c, hay, limit, template)`, `replace_all` |
| `NoExpand` | `replacen_literal` |
| replacing with a closure | `replacen_with(mut c, hay, limit) { (caps, mut out) => .. }` |
| `Captures::expand` | `caps.expand(re, hay, template, mut out)` |
| `capture_names`, `captures_len`, `static_captures_len` | the same |
| `RegexSet` | `RegexSet`; `matches` gives a `Vec<bool>`, `matching` the indexes |
| `regex::escape` | `omb_regex_rs.syntax.escape` |

- A `Regex` never changes and can be shared. What a search writes is in a `Cache`; give each thread its own.
- A cache may serve several regexes, but starts over each time the regex changes. Keep one for each regex you use a lot.
- A constant is compiled at build time, and a bad pattern in one stops the build:

  ```blood
  priv const DATE: omb_regex_rs.Regex = omb_regex_rs.Regex.known("(\\d{4})-(\\d{2})", omb_regex_rs.Options {})
  ```

  Blood gives a constant 64 MiB to build in. Two Unicode `\w` fit and three do not (`VM byte cap spent`). Write `(?-u:\w)` if ASCII is enough, or compile the pattern at run time.
- `Regex.new` is for valid UTF-8 and never splits a character. For bytes that may not be UTF-8, use `Regex.bytes`.
- Haystacks are `[u8]`; a `str` works as it is. In a Blood string, write `$$` for the `$` of a template.
- `Error.message()` is the text Rust prints.

## Lower levels

- `Regex.search(mut c, Input { .. })` searches a span, anchored or not, and still sees the bytes around it.
- `omb_regex_rs.syntax`: `parse_ast`, `parse` (to `Hir`), `Class`, `Extractor` for literals. `parse_hir` and `Regex.from_hir` let you change a pattern between parsing and compiling.
- `omb_regex_rs.automata`: the state graph and the engines.
