# Parity of omb_ca_commit

Port of `commit/selective/attribution.ts` and `patch.ts` in `packages/coding-agent`.

## Differs

Nothing that is known. Lines are numbers here and strings in omp.

## Missing

- `draft.ts`, `apply.ts`, `preview.ts` and the helper `commit` itself.

## Tests

`attribution_tests.blood` compares 1200 made-up histories with `fixtures/attribution.json`: the steps, the author of each line and what it replaced, the hunks, the status with its reason, and the content of two choices. It does the same with 192 patches. `commit-selective-attribution.test.ts` is not ported by itself.
