# omb_tree_sitter and omp's tree-sitter

omp uses the crate `tree-sitter` 0.26.13 with the feature `wasm`. This package compiles the same C.

## Missing

- Grammars as WebAssembly. omp downloads 39 languages as `.wasm` files and runs their lexers in wasmtime, on Linux too. Until this is here, those languages are "not installed".

## Differs

- A tree is copied once into plain memory. That costs about a twentieth of the time of the parse and 56 bytes for each visible node, on top of tree-sitter's own tree.
- `Tree.sexp` gives nothing for a tree more than 2000 nodes deep. tree-sitter prints by recursion and crashes on such a tree.
- `parse` gives nothing for 4 GiB and more, since tree-sitter counts bytes in 32 bits.
- Not here because omp does not use it: queries, included ranges, input in pieces, UTF-16.

Blood's own `tree_sitter` package was no choice: it has no minimum-cost error recovery, on which the trees of broken sources depend, and no external scanners apart from JavaScript's.
