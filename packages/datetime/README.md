# omb_datetime

Dates, times and time zones as omp gets them from `jiff`, and dates in the words of people as
`parse_datetime` (GNU `date -d`) reads them.

```blood
let tz: omb_datetime.TimeZone = omb_datetime.TimeZone.system(tz_variable)
let z: omb_datetime.Zoned = omb_datetime.Timestamp.new(1700000000)?.in_zone(tz)
let text: str = z.format(tz, "%Y-%m-%d %H:%M:%S %Z")?
```

| Type or function | For |
|---|---|
| `Timestamp` | a moment; `parse` reads RFC 3339, `text` writes it |
| `Date`, `Time`, `DateTime`, `IsoWeekDate`, `Weekday` | the calendar, without a zone |
| `TimeZone` | `get("Europe/Paris")`, `posix("EST5EDT,...")`, `fixed(3600)`, `system(..)` |
| `Zoned` | a moment and what the clocks of a zone show then |
| `Span`, `Unit` | `z.add(tz, Span.of(-1, .Month)?)` |
| `BrokenDownTime` | the fields that a pattern reads |
| `parse_human_date` | `next friday 10:00`, `2 days ago`, `@1700000000` |

- A `Zoned` does not hold its zone. Pass the same `TimeZone` that made it.
- `TimeZone.get` and `TimeZone.system` read files on every call. Keep the result.
- `TimeZone.system` takes the value of the variable `TZ`; it does not read the environment.
- Offsets are seconds east of UTC. All fields are `i64`.
- For BSD or GNU `date` output, set `FormatOptions { lenient: true, locale: .Posix }`.

`PARITY.md` says what differs from the crates and how that was checked.
