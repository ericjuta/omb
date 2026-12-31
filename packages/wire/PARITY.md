# omb_wire parity

Ports upstream `packages/wire` (`@oh-my-pi/pi-wire`) at 19.8.11. Every export has a counterpart; the ones that changed shape are below.

## Exports with another shape

| pi-wire | omb_wire |
|---|---|
| camelCase functions | snake_case: `parseCollabLink` is `parse_collab_link` |
| `{ error }` results, `throw` | `fails { WireError }`; `.Link { message }` holds upstream's text |
| `STREAM_CHANNEL_NAME_RE`, `SKILL_SCOPE_RE`, `SKILL_NAME_RE` | `is_stream_channel_name`, `is_skill_scope`, `is_skill_name` |
| `SKILL_SPEC_RE` | `parse_skill_spec`, returning `SkillSpec` |
| `STREAM_ROUTES`, `SKILLS_ROUTES` | functions `StreamRoutes.*`, `SkillsRoutes.*`; `pages.user` is `user_page` |
| `SKILL_HEADERS`, `TSP_REGION_IDS` | constants `SKILL_HEADER_*`, `TSP_REGION_*` |
| `StreamRow`, `SkillDownloadSeries`, `CollabUiResponseValue` | `str`, `Vec<(str, f64)>`, `Option<str>` |
| `TspProps<K>`, `TspPropsByKind` | `TspElement`, one variant per kind; each kind's props have a `common` field |
| `TspInputProps` | `TspEditorProps`; leave `max_lines` unset |
| `extends` (`SkillVersionManifest`, `SkillTokenCreated`) | a flattened `base` field |
| `RelayRetry` | no stored callback: `schedule` returns the wait, `fire` says whether to retry |
| `takeAutoRejoin(history, now = Date.now())` | `now` is required |

The envelope and link functions are in `link.blood`; upstream has them in `index.ts`.

## JSON

`codec.blood` describes the rules. Decoding and encoding gives upstream's bytes back, including unknown keys, key order, absent versus `null`, JavaScript number text and index-key order.

- Numbers are `f64`.
- A required field upstream types as `unknown` is an `Option`, because `JSON.stringify` leaves out `undefined`.
- TypeScript does not check JSON at run time; `decode` does. A tagged union reads an object it can't type as `Unknown` and writes it back unchanged. Anything else that doesn't fit fails with the path to it.
- `CustomEntry` and `CustomMessageEntry` declare their fields in the order `session-manager.ts` writes them, with `id`, `parentId` and `timestamp` last.

Differences from `JSON.parse`:

- `md` has the prop `run`, which upstream's types lack. Tern's documentation has it.
- `change` with a number, `TspEventChangeNumber`, is from a later version of upstream (19.9.1). A slider sends it.
- A lone surrogate escape (`"\ud800"`) becomes U+FFFD, because `str` is UTF-8.
- Documents nested deeper than 256 levels are refused.

## Tests

Upstream has no tests in `packages/wire`. These consumer tests cover it and are ported:

- `collab-web/test/link.test.ts`: all 4 tests.
- `coding-agent/test/collab/crypto.test.ts`: link formats, parsing, rejection, write token and envelope. Sealing and `formatCollabWebLink` belong to `coding-agent`.
- `coding-agent/test/atoms-rich-text.test.ts`: "joins adjacent strings without expanding attached content", as a case of `helpers.txt`. The rest belongs to `coding-agent`.

Fixtures are the output of upstream's code under Bun 1.5.0 (first recorded under 1.4.5, identical):

- `fixtures/wire.txt` (1,201 cases): samples of every type, checked by `tsc` against upstream's declarations and printed by `JSON.stringify`. The samples with reversed and unknown keys are not type-checked.
- `fixtures/helpers.txt` (350 cases): every function's and constant's result. The 125 `tracepath` rows each give `isShellTrace` for one trace with one field removed or set to 8 wrong values.

The generators are outside the repository, in `~/.cache/omb/wire-gen`:

```sh
cd ~/.cache/omb/wire-gen && python3 samples.py && cd fx && tsc -p .
bun samples.ts > <repo>/packages/wire/fixtures/wire.txt
bun helpers.ts <repo>/packages/wire/fixtures/helpers.txt
```

`tsc` reports one error, the missing Node types for `process`.
