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

A walk over a tree is a loop over `nodes`: `at + 1` goes on into a node, `nodes[at].end` goes past it. There is no recursion, so a deeply nested source cannot use up the stack.

## Sources

`tree-sitter-0.26.13` has `src`, `include` and `LICENSE` of the crate `tree-sitter` 0.26.13 from crates.io (SHA-256 `17ebdd3a5a7e28a1890b876fdbd0c3c0fe0a6336cffaa104f11b9f720c9daa29`), not changed. It is compiled with the defines of the crate's build script. Its Unicode tables have their own licence in `src/unicode/LICENSE`.
