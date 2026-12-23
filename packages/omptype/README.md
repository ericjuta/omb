# omb_omptype

Schema validation with ArkType's definition syntax: a port of omp's `packages/omptype`. A schema checks a value, reports every error with its path, fills defaults, runs morphs, and converts to and from JSON Schema.

## Use it

```blood
// package.blood
deps: [Dep { name: "omb_omptype" }]
```

```blood
fn port_of(text: str) -> f64 fails { omb_omptype.Error, std.json.Bad } {
    let config = omb_omptype.Type.json_def("{\"name\": \"string > 0\", \"port\": \"number.integer = 8080\"}")?
    let input = std.json.Value.parse(text)?
    let out = config.check<std.json.Value>(input)?
    if out is .Object { fields } { for f in fields { if f.key.to_text() == "port" { return f.value.number_value() } } }
    0.0
}
```

Values are `std.json.Value` or `Data`. `Data` adds what JSON lacks: `undefined`, big integers, dates, symbols and class instances. Parsed JSON is checked in place and copied only when a default or morph changes it.

| Call | Result |
|---|---|
| `t.check(v)` | the output, or `Error.Invalid { errors }` |
| `t.run(v)` | `Visit.Same`, `Visit.New { value }` or `Visit.Bad { errors }` |
| `t.allows(v)` | a bool, without building output or errors |
| `errors.summary()`, `errors.by_path("a.b")` | ArkType's text |

## Definitions

| TypeScript | Blood |
|---|---|
| `type({ a: "string", "b?": "number[]" })` | `Type.json_def("{\"a\": \"string\", \"b?\": \"number[]\"}")` |
| `type("string \| number")` | `Type.of("string \| number")` |
| `/^a+$/` | `Regex.new("^a+$$", "")` |
| `type({ a: T })` with a schema `T` | `Type.of(Def.object().prop("a", t))` |
| `["string", "=>", fn]`, `T.pipe(fn)` | `Def.morph("string", rule)`, `t.pipe(rule)` |
| `[T, "=", () => []]` | `Def.with_fresh(t, value)` |
| `scope({ ... }).export()` | `Scope.of(def)?.export()?`, then `module.schema("name")` |
| `match({ ... })`, `type.fn(...)` | `MatchParser`, `TypedFunction` |
| `fromJsonSchema(json)`, `T.toJsonSchema()` | `Type.from_json_schema(json)`, `t.to_json_schema()` |
| TypeBox's `Type.Object(...)`, Zod's `z.object(...)` | `TBox.object(...)`, `Zod.object(...)` |

Fluent methods keep their names in snake_case (`atLeastLength` is `at_least_length`), except `array` (`list`), `default` (`with_default`, `with_fresh`, `with_factory`), `in` and `out` (`input`, `output`), and `pipe` of a schema (`pipe_type`).

## Callbacks

A schema holds no code. A predicate, morph, default factory, error writer or format check is a `Rule`: an id, a display name and arguments. The caller gives the code when it validates:

```blood
struct Checks {}

impl omb_omptype.Rules for Checks {
    fn narrow(_c: Checks, rule: omb_omptype.Rule, value: omb_omptype.Data, mut ctx: omb_omptype.Context) -> bool fails { omb_omptype.Error } {
        if rule.id == "even" { return value.number_value() % 2.0 == 0.0 || ctx.must_be("even") }
        fail omb_omptype.Error.Unbound { rule: rule.id.clone() }
    }
}

let even = omb_omptype.Type.of("number")?.narrow(omb_omptype.Rule.named("even"))?
let out = even.run_with<std.json.Value, Checks>(input, Checks {})?
```

`Rules` has five operations, each with a default: `narrow`, `morph`, `make` (default factories), `write` (error text) and `fallback` (JSON Schema of what JSON Schema cannot express).

## Dates

Validation is pure, so it does not know the host's time zone. Only a schema that reads a date without a zone needs it:

| Case | Call | Needs |
|---|---|---|
| `string.date.parse` | `run_local`, `run_local_with`, `check_local`, `allows_local_with` | `std.sys.Clock` |
| `d'2020-01-01T10:00'` in a definition | `Type.of(Def.text("...").local_dates())` | `std.sys.Clock` |

The plain calls fail with `Error.NeedsZone { text }` instead of guessing. `string.date`, which only checks the text, and dates with a zone work everywhere. The `_local` calls validate again after they look a date up, so rules may run more than once.

## Limits

- Validation, schema building and JSON Schema output keep count of the stack they use, and fail with `Error.Thrown { name: "RangeError" }` before 8 MiB run out. Main and pool threads have that much. A call that starts deep in the stack, or on a smaller one, can still overflow.
- A value may nest 512 levels, or about 200 when the schema is recursive with unions at every level. `std.json` reads at most 128.
- A definition may nest about 200 levels, and a JSON Schema about 270, counting chains of `$ref`.
- `Data.stringify`, `Data.to_json`, `Data.same` and `Data.from_json` have no limit of their own. Validated values are safe to pass.
- A schema is a plain value: copying it copies its nodes. Build schemas once and pass them by reference.

## Tests

`upstream_tests.blood` replays omp's own tests. `fixtures/oracle` holds the scripts that record them and JavaScript's text, number, date and Unicode results. `stack_tests.blood` runs hostile nesting on a pool thread.

`LICENSES.md` has the notices of the projects this package copies from.
