# omb_js_date parity

JavaScript's `Date` for every package that ports TypeScript. It covers what upstream's `packages/*/src` uses at `6259f67` (omp 19.8.11). Bun for the recorded results: 1.5.0.

A time is an `f64` in milliseconds since 1970, and an invalid date is `NaN`. Upstream's times are JavaScript numbers that come from JSON, headers and arithmetic, and its code relies on `NaN` failing every comparison. Whole milliseconds are exact in an `f64` over the whole range of a `Date`. Call `.to_i64()` where a Blood API wants an integer, after a check for `NaN`.

| JavaScript | Here |
|---|---|
| `Date.now()` | `now()` |
| `Date.parse(text)`, `new Date(text).getTime()` | `parse(text)` |
| `new Date(ms).getTime()` | `time_clip(ms)` |
| `Date.UTC(year, month, ..)` | `utc(year, month, ..)` |
| `new Date(year, month, ..).getTime()` | `local(year, month, ..)` |
| `getUTCFullYear()`, `getUTCDay()` and the rest | `utc_fields(ms)` |
| `getFullYear()`, `getDay()` and the rest | `local_fields(ms)` |
| `setUTCMonth(n)` and the rest | change a field of `utc_fields(ms)`, then `from_utc_fields(fields)` |
| `setHours(h, m, s, ms)` and the rest | change a field of `local_fields(ms)`, then `from_local_fields(fields)` |
| `getTimezoneOffset()` | `timezone_offset(ms)` |
| a local time held as if it were UTC | `utc_of_local(ms)` |
| `toISOString()`, `toJSON()` | `iso_string(ms)`; fails with `InvalidDate` and Bun's message `Invalid Date` |
| `toUTCString()` | `utc_string(ms)` |
| `toDateString()` | `date_string(ms)` |
| `toLocaleString()`, `toLocaleDateString()`, `toLocaleTimeString()`, `Intl.DateTimeFormat.format()` | `locale_string(ms, date, time, hour12)` |
| `toTimeString().slice(0, 8)` | `locale_string(ms, time: .Some(.PaddedSeconds), hour12: false)` |
| `Intl.DateTimeFormat().resolvedOptions().timeZone` | `time_zone_name(tz)`; the caller passes `TZ`, `.None` when it is not set |

Months count from 0, as in JavaScript. The local zone is `std.sys.Clock.zone_offset`, so a test sets it with a layer.

`locale_string` has the option sets that upstream uses. Bun 1.5.0 writes them as in the US for every value of `LANG` and `LC_ALL`.

## Checks

`fixtures/record.ts` records Bun's answers in six zones: UTC, New York, Lord Howe (half-hour summer time), Dublin (winter time is the exception), Apia (skipped a day) and Monrovia (an offset with seconds). Many cases lie at clock changes and at the ends of the range. The tests replay the recorded zones, so they do not read the host's zone files.

- The committed files: 2,346 parsed texts, 1,260 times taken apart, 1,800 built, 1,113 changed by setters, and 168 written in 65 ways.
- `fixtures/record_zone_names.ts` records the zone's name, for 86 values of `TZ` and 18 kinds of `/etc/localtime`, 158 cases in all. It also writes `zone_names.blood`: the 445 zones Bun knows and 180 other names for them.
- Longer runs with other seeds: about 430,000 parsed texts, 288,000 times taken apart, 430,000 built, 250,000 changed and 28,000 written, all equal.

## Differences

- Zone rules come from the host's zone files, not from the copy in Bun. They can differ for old local times where the versions differ.
- `TZ` with a rule instead of a name, such as `XYZ-3`, works. Bun reads it as UTC.
- A local time more than 100,000,000 days from 1970, which only the first and last day of the range have, uses the zone's normal offset. V8 takes the offset of another year.
- `Intl.DateTimeFormat.format()` throws a `RangeError` for an invalid date. `locale_string` gives `Invalid Date`, as `toLocaleString()` does.
- Bun does not read `/etc/timezone`, so `time_zone_name` does not either. An empty `TZ` is UTC.
- Where `/etc/localtime` is a copy, zones with equal files cannot be told apart. Bun takes the first in the folder's order on disk, this package the first by name; 10 of 445 zones differed on the host used. A copy that equals no zone file on the host is `UTC`; Bun guesses from its abbreviation.

## Not covered

- `toString()`, `String(date)`, a `Date` in a template or joined with `+`, and the zone name in `toTimeString()`. The TypeScript compiler's types show no such use in upstream's `packages/*/src`; the one `toTimeString()` keeps only the clock.
- Other locales and option sets, `Intl.Segmenter`, `Intl.NumberFormat`, `Intl.Collator`, `Intl.ListFormat` and `Number.prototype.toLocaleString()`.

## Licence

`parse.blood` follows V8's date parser (`src/date/dateparser.*`), under the BSD 3-clause licence in `LICENSE-V8`. `time_zone.blood` follows the rules of ICU's `uprv_tzname`, and `zone_names.blood` holds ICU's zone names, both under the Unicode License v3 in `LICENSE-UNICODE`.
