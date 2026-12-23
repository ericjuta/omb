# omb_omptype parity

Ports upstream `packages/omptype` at 19.8.11. Fixtures were recorded with Bun 1.5.0 (Unicode 18.0). Recordings made with 1.4.5 differed only in the clock values some tests read. Nothing here depends on the platform.

## Missing

- Callback bodies for generics: `type.generic("t")(args => ...)`. A body names its parameters instead: `Generic.of("<t>", Def.json("{\"box\": \"t\"}")?)`.
- A module alias made by a thunk that imports from the scope it is in. Build the inner scope from `Scope.import` first, then add it with `define_module`.
- The `clone` option of `scope` and `configure`. Input is never changed, so `clone: false` has no effect to offer, and a custom clone runs before the call.
- `jitless`, and the code generators (`compile.ts`, `jsonschema/codegen.ts`, `jsonschema/pattern.ts`). Blood has no `eval`; the interpreters give the same results.
- Static type inference (`infer`, `declare`, `brand`, `as`). Output is `Data`.

## Exports with another shape

| omptype | omb_omptype |
|---|---|
| a callback | a `Rule`, run by the caller's `Rules` |
| `T(value)` | `T.run(value)`, `T.check(value)` |
| thrown `OmpTypeError`, `TraversalError`, other exceptions | `Error.Definition`, `Error.Invalid`, `Error.Thrown` |
| `T.map(fn)` | `T.props()`, a loop, `T.with_props(props)` |
| `T.distribute(fn)` | `T.branches()`, a loop, `Type.from_branches(types)` |
| `T["~standard"]` | `T.run` and `T.to_json_schema_with`; `check_json_target` checks a target name |
| `type.fn(...)(impl)` | `TypedFunction.call(args, rule, rules)`, or `arguments` before and `result` after the code |
| extra arguments of a matcher | fields of the `Rules` value |
| `T.select(kind)` | the kind, literal and expression of each node, not the node itself |
| TypeBox `safeParse`, `__validator`; Zod `safeParse` | `schema.run_with`, `errors.summary()`, `zod_issues(errors)` |
| Zod `catch`, `array`, `enum`, `any` | `or_fallback`, `list`, `enumeration`, `unknown` |

## Behaviour that differs

- Values have no identity. `["===", object]` never matches, equal but distinct callbacks count as the same morph, symbols compare by description, and a value cannot contain itself.
- Object keys keep their written order. JavaScript moves integer-like keys to the front.
- `Type.of` resolves every alias a schema can reach, so a bad alias fails when the schema is built, not when it is first used.
- Every method keeps the schema's scope. Upstream drops it after `describe`, `atLeast` and other methods that take no definition, and later definitions cannot name aliases.
- A default from a `Rule` is validated when it is used. `with_fresh` values are validated when the schema is built, as upstream does for every factory.
- `ctx.reject` returns false. The rule of `Zod.super_refine` returns true after reporting issues.
- A date literal's error always reads `the date ...`, as upstream's compiled code says. Its interpreter, which serves the first two calls, says `reference equal to ...`.
- `T.json` gives a bigint default as a JSON number.
- A date without a zone, such as `2020-01-01T10:00`, is in the host's zone, as in JavaScript, but only the `_local` functions know that zone. The others fail with `Error.NeedsZone`. They also fail for a default with such a date, when it is used.
- `Matcher` and `TypedFunction` have no `_local` form, so a local date in their schemas always fails with `Error.NeedsZone`.
- Text is UTF-8, so it cannot hold a lone surrogate.
- Nesting limits are lower and fixed. Values stop at 512 levels, and at fewer with some schemas; Bun managed 5000 and failed at 20,000. Definitions and JSON Schemas stop at a few hundred. The error is JavaScript's `RangeError`.
- Nothing catches that `RangeError`. In upstream a predicate that runs out of stack counts as failed, so `{"$ref": "#"}` reports an invalid value; here it fails.
- A schema whose aliases refer to each other in a group of more than 450 nodes is refused with the same `RangeError`.
- `string.json.parse` refuses JSON nested more than 128 levels, the limit of `std.json`.

## Tests

Upstream has 492 `it` and `test` statements in 86 files, many run once per table row.

- 83 files are replayed. `fixtures/oracle/replay` ran them in Bun and logged each call with its result; `upstream_tests.blood` repeats the calls and compares outputs, error text, paths, codes, expressions, JSON Schemas and definition errors. That is 1007 test runs. 10 are dropped and 5 leave out some calls, as listed below.
- `json-schema-suite.test.ts` is ported as `json_suite_tests.blood`: 725 groups and 2489 cases of JSON-Schema-Test-Suite, each checked by the validator and, when invalid, by its explanation. Like upstream it leaves out `format-assertion.json` and draft 7's `content.json`.
- `infer.test.ts` is dropped: it checks TypeScript types.
- `json-schema-pattern.test.ts` is dropped: it checks which patterns the code generator can compile.

Dropped or shortened in replay:

| File | Test | Reason |
|---|---|---|
| `scope` | the 6 `cyclic >` tests | values that contain themselves |
| `this` | calls with cyclic values in `at nested path` and `this preserved when referencing at path` | same |
| `generic` | `hkt schema callback`, `builds callback generics with constrained parameters` | callback bodies |
| `submodule` | `thunk submodule importing from parent` | thunked module |
| `objects/defaults` | `calls function and union factories for each missing field` | the factories count their calls and return functions |
| `objects/defaults` | the class factory in `requires callable, argless factories` | classes are not callable values here |
| `objects/defaults` | `json` in `parses primitive string defaults ...` | bigint in JSON |
| `literal` | matching calls in `tuple and root === branches compare by identity` | object identity |
| `clone` | the call that shows the custom clone | `clone` option |

24 more tests cover the regular expressions, all case mappings and normalization forms of every code point, `String(number)`, `Date.parse`, dates without a zone in UTC and New York, the Blood API, and hostile nesting on a pool thread.

Regular expressions come from `omb_js_regex` and normalization from `omb_idna`, dates from `omb_js_date`; their `PARITY.md` files apply too.

`fixtures/json-schema-test-suite` and `fixtures/meta-schemas` are copied from upstream. `LICENSES.md` has their notices.
