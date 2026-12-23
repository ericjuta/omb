# omb_ast and omp's crates/ast

Compared with omp 19.8.11 (`6259f67`).

## Missing

Nothing of the crate. ast-grep's rules in YAML are not here because `crates/ast` has none; they belong to the `ast-grep` command in `crates/builtins`.

## Compared

The report of `oracle/` was the same for every file: trees, blocks, chains, boundaries, summaries and outlines, and for up to 24 patterns made from each file, in all six kinds of strictness, the matches, captures, warnings, dumps and rewritten contents.

- 1065 files of omp's own repository in 15 of the linked languages.
- 22 samples of Java, C++ and C.
- 136 samples of 37 downloaded languages. Fortran only has the upstream test, and Solidity was only loaded.

## Differs

- The parse cache finds a source by comparing texts and not by a hash first, so there is no colliding hash to test.
- A tree holds more memory than the cache counts for it: about 56 bytes more for each node. The budget and what it evicts are omp's.
- Trees are walked without recursion. omp's `summarize_code` and `enclosing_block_boundaries` use stack for every level of nesting.
- A pattern nested more than 1000 nodes deep is refused. omp's matcher recurses without a limit.
- `Finder`, a stream in omp, is `find` with a closure that gets each file.
- Searches run at most 8 workers, as those of `omb_xfs`.
- A grammar that fails on a file gives a warning. In omp that is a panic.

## Tests

Of the 157 tests of the crate, 153 are here. The other four:

- `pruned_walk_matches_unpruned_on_repo_corpus_sample` and its ignored version for the full repository walk omp's own checkout. Here `window deep inside nesting ..` and `.. error and degenerate inputs` make the same comparison, and the oracle compares boundaries on files.
- `verified_equality_rejects_a_colliding_slot`: there is no hash.
- `every_alias_fits_the_from_alias_buffer`: there is no buffer. `every alias in any case` tries all aliases.

Upstream runs the tests with Ruby, Swift, Emacs Lisp and Fortran on native grammars. Here they run on the published WebAssembly modules, which is what omp itself uses.
