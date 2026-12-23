# omb_tree_sitter and omp's tree-sitter

omp uses the crate `tree-sitter` 0.26.13 with the feature `wasm`. This package compiles the same C.

## Missing

Nothing that omp uses. Not here because it does not: queries, included ranges, input in pieces, UTF-16.

## Differs

- A tree is copied once into plain memory. That costs about a twentieth of the time of the parse and 56 bytes for each visible node, on top of tree-sitter's own tree.
- `Tree.sexp` gives nothing for a tree more than 2000 nodes deep. tree-sitter prints by recursion and crashes on such a tree.
- `parse` gives nothing for 4 GiB and more, since tree-sitter counts bytes in 32 bits.

WebAssembly grammars run in an interpreter, not in wasmtime:

- WAMR 2.4.1, an interpreter with a C interface, was tried first and does not fit. Grammars share a memory and a table that the host makes, and its `wasm_instance_new` says "doesn't support import memories and tables for now, ignore them". Supporting that means changing the loader and the runtime, 22,000 lines.
- All 39 published grammars use 72 integer instructions together. `wasm.c` has all integer instructions, and refuses modules with floats, SIMD, or a memory or table of their own.
- Parsing takes about twice as long as in wasmtime, and loading a grammar 35 ms at most, as nothing is compiled to machine code.
- One token may take 200 million loop turns, about a second. After that, or after any other trap, there is no tree. In wasmtime a grammar that does not end hangs.
- omp keeps one store for each thread and drops it after 4 MiB of source, because wasmtime's grows. Here a store holds one language, its memory does not grow with what is parsed, and up to 8 that no one uses are kept.
- Code that can never run is not checked for types.

Blood's own `tree_sitter` package was no choice: it has no minimum-cost error recovery, on which the trees of broken sources depend, and no external scanners apart from JavaScript's.
