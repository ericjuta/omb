# omb_tree_sitter

tree-sitter 0.26.13, built from source, with syntax trees as plain memory. It has no grammars; those are in `omb_ts_grammars`. To read source code, use `omb_ast`.

```blood
provide { omb_tree_sitter.TreeSitter, omb_ts_grammars.Linked } {
    let rust = omb_ts_grammars.language(.Rust)
    let .Some(tree) = omb_tree_sitter.parse(rust, "fn f() {}")? else { return }
    defer omb_tree_sitter.Tree.release(move tree)
    let name = tree.child_by_field(1, "name")
}
```

| | |
|---|---|
| `Language` | a grammar: ids and names of its kinds and fields |
| `parse`, `reparse` | a tree for a text, from nothing or from the tree of an earlier version |
| `Tree` | all visible nodes in one `Vec`, each before its children, so the root is node 0 and a node is named by its index. `first_child`, `next_sibling`, `next_named_sibling`, `parent`, `child_by_field`, `named_at`, `sexp` |
| `Node` | kind, range, rows and columns, `is_named`, `is_missing`, `is_error`, `has_error`, `is_extra` |
| `Grammars` | the service that finds a grammar by the name of its language |

`Language.from_wasm` loads a grammar that is a WebAssembly module. Its trees are like any other; only its lexer runs as WebAssembly. A module that fails gives no tree.

A walk over a tree is a loop over `nodes`: `at + 1` goes on into a node, `nodes[at].end` goes past it. There is no recursion, so a deeply nested source cannot use up the stack.

## Sources

`tree-sitter-0.26.13` has `src`, `include` and `LICENSE` of the crate `tree-sitter` 0.26.13 from crates.io (SHA-256 `17ebdd3a5a7e28a1890b876fdbd0c3c0fe0a6336cffaa104f11b9f720c9daa29`), not changed. It is compiled with the defines of the crate's build script. Its Unicode tables have their own licence in `src/unicode/LICENSE`.

`wasm/` is omb's own. tree-sitter runs modules through wasmtime's C interface, and `wasm.c` has the 40 or so calls of it that tree-sitter makes, on an interpreter. The comment at its start says what it can and cannot run. After a change to it, run both programs in `oracle/`:

```sh
flags="-std=gnu11 -g -O1 -fsanitize=address,undefined -fno-sanitize-recover=undefined -I../wasm"
# Random modules have to give what they give in node.
mkdir modules && python3 random_modules.py 1 1500 modules
clang $flags run.c ../wasm/wasm.c -o run
node run.js modules/*.wasm >node.txt && ./run modules/*.wasm >omb.txt && cmp node.txt omb.txt
# Damaged modules must not disturb the sanitizers.
clang $flags mutate.c -o mutate && ./mutate 40000 1 GRAMMAR.wasm..
```
