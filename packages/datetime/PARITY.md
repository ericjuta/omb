# Parity with jiff 0.2.46 and parse_datetime 0.17.0

From `jiff`, this package has what omp calls. From `parse_datetime`, it has everything.

## Proof

The oracle in `oracle/` runs the real crates. The tests compare every line.

| Fixture | What it holds | Lines |
|---|---|---|
| `zones.txt` | offset, summer time and abbreviation of 22 zones and rules, and what local times mean | 1,100 |
| `civil.txt` | week dates, days of the year, `nth_weekday_of_month`, spans added to zoned times, error texts | 1,000 |
| `format.txt` | patterns printed, strict and lenient, in both locales, with error texts | 2,117 |
| `parse.txt` | patterns read: every field, the bytes used, the date, the timestamp, all error texts | 2,204 |
| `iso.txt` | RFC 3339 texts, whole and damaged | 1,305 |
| `rules.txt` | POSIX rules: accepted or not | 159 |
| `human.txt` | texts for `parse_human_date`, relative to a moment in a zone | 2,880 |

`oracle/jiff_suite.txt` holds the patterns and texts of jiff's own tests, and
`oracle/human_suite.txt` those of `parse_datetime`'s tests. The other lines are random, seed 1.

Two long runs compared 20 times as many random lines (seeds 99 and 7). The first one found three
differences, which are fixed; the second one found none. All 597 zones of the system database also
gave the same offset and abbreviation as Python's `zoneinfo` at 40 random moments each.

The files in `fixtures/zones` are from the public domain tz database, 2026f. To make the other
fixtures again, run this in `oracle/`:

    cargo run --release -- 1 1000 human_suite.txt jiff_suite.txt ../fixtures

## Differences

| Subject | Rust | Blood |
|---|---|---|
| `Zoned` | holds its zone | a plain value; functions take the zone |
| System zone | reads `TZ`, keeps the answer for 5 minutes | takes the value of `TZ`, keeps nothing |
| Zone database | `TZDIR`, or three folders; keeps zones | the three folders; keeps nothing |
| Error texts | one for each cause | the same for patterns, spans and dates; one general text for RFC 3339 texts, rules and zone files, whose texts omp never prints |
| Patterns to print | bytes | `str` |
| Fraction of a negative timestamp | negative | always counts forward; `as_second` cuts off as jiff does |
| Last nanosecond of a year, for a rule that ends then | not summer time | summer time |

These upstream oddities are kept:

- `%I` names `%H` in its error, and `%h` names `%b`.
- With `lenient`, what a failed `%D` or `%c` had printed stays.
- A `TZ="..` without its closing quote is skipped.
- `TZ="EST5EDT"` is refused by `parse_datetime`, and an unknown name counts as UTC.

## Missing

omp does not use these outside of tests:

- `Zoned` to and from text (`2024-01-01T00:00:00+01:00[Europe/Paris]`)
- `BrokenDownTime::to_zoned`, rounding, `until` and `since`, `SignedDuration`, RFC 2822 and the
  "friendly" format
- the bundled time zone database. omp's Linux build leaves it empty, so the table of abbreviations
  that `date` builds from it is empty too.

## Speed

Microseconds for one call, on a busy host.

| Call | Rust | Blood |
|---|---|---|
| print `%Y-%m-%d %H:%M` | 0.16 | 0.32 |
| print `%a %b %e %H:%M:%S %Z %Y` | 0.18 | 0.56 |
| read `%Y-%m-%d %H:%M:%S` | 0.04 | 0.34 |
