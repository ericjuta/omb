# omb_ast and omp's crates/ast

Compared with omp 19.8.11 (`6259f67`).

## Missing

- The 39 languages that omp downloads as WebAssembly grammars: all but Bash, C, C++, CSS, Diff, Go, HTML, Java, JavaScript, JSON, Markdown, Python, Regex, Rust, TOML, TSX, TypeScript and YAML. They are recognized, and answer as if their grammar was not installed. The upstream tests with Ruby, Swift, Emacs Lisp and Fortran wait for them.
- Search and rewriting (`search`, `ops`), outlines (`outline`) and `debug::dump_pattern`.

## Differs

- The parse cache finds a source by comparing texts and not by a hash first, so there is no colliding hash to test.
- A tree holds more memory than the cache counts for it: about 56 bytes more for each node. The budget and what it evicts are omp's.
- Trees are walked without recursion. omp's `summarize_code` and `enclosing_block_boundaries` use stack for every level of nesting.

## Tests

`pruned_walk_matches_unpruned_on_repo_corpus_sample` and its ignored version for the full repository walk omp's own checkout. Here `window deep inside nesting ..` and `.. error and degenerate inputs` make the same comparison, and the oracle compares boundaries on files.
