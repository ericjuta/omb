# omb_ast

What omb knows about the structure of source code, by tree-sitter: the port of omp's `crates/ast`.

| Namespace | What it has |
|---|---|
| `omb_ast` | `SupportLang`: the 57 languages, `from_path`, `from_alias` |
| `omb_ast.block` | `block_range_at`, `standalone_block_at`, `node_chain_at`, `enclosing_block_boundaries`, `warm_parse` |
| `omb_ast.summary` | `summarize_code`, and `parse_code_status` to see whether a source has syntax errors |
| `omb_ast.parse_cache` | `parse_cached`: the tree of a source, kept for the next question |
| `omb_ast.search` | matches of patterns such as `foo($A, $$$REST)`, and rewriting with templates. In a text: `find_source`, `rewrite_source`. In files: `discover`, `find`, `find_page`, `rewrite` |
| `omb_ast.ops`, `omb_ast.matcher` | a pattern by itself: `compile_pattern`, `find_all`; and `apply_edits` |
| `omb_ast.outline` | the definitions in a source, with their members |
| `omb_ast.debug` | trees and patterns as text, as `ast-grep --debug-query` prints them |

## Use

In `package.blood`:

```blood
ffi: Ffi {}
deps: [
    Dep { name: "omb_ast", allow_ffi: true }
    Dep { name: "omb_tree_sitter", allow_ffi: true }
]
test_deps: [Dep { name: "omb_ts_grammars", allow_ffi: true }]
```

Functions ask for `needs { omb_ast.Parsing }`. Provide this once, in `main` or in a test. `ParseCache.Live` has to be in a `provide` of its own, because it frees its trees when it ends:

```blood
provide { omb_tree_sitter.TreeSitter, omb_ts_grammars.Linked, omb_ts_grammars.LinkedGrammars } {
    provide { omb_ast.parse_cache.ParseCache.Live } {
        let block = omb_ast.block.block_range_at(omb_ast.block.BlockRangeOptions { code, path: .Some("a.ts"), line: 3 })?
    }
}
```

A test can have a layer of its own for `omb_tree_sitter.Grammars`, to add a language or to take one away.

39 of the languages have grammars that are downloaded when they are needed. `omb_ts_grammars.InstalledGrammars(dir)` instead of `LinkedGrammars` finds those in `dir` too; its README says how they get there. A language whose grammar is not installed is treated like an unknown one: the questions answer `.None`, and a search of files names it in `missing_grammars`.

### Search

Searches in files also need `omb_xfs.Io` and `omb_xfs.Context`, see `packages/xfs/README.md`; `omb_ast.search.Io` has all of it.

```blood
let candidates = omb_ast.search.discover(vfs, root, omb_ast.search.Discover { gitignore: true, hidden: true })?
let spec = omb_ast.search.Rewrite { rules: [("($$X) => $$X", "identity")], mode: .Write }
let edited = omb_ast.search.rewrite(vfs, move candidates, spec)?
for file in edited.files { print("${file.display}: ${file.changes.len()}") }
```

Nothing is written unless all files could be changed. A search ends early when the task scope around it is cancelled, and `find` also when its closure gives false.

### Trees

```blood
let .Some(parsed) = omb_ast.parse_cache.parse_cached(code, .TypeScript, .Some(path))? else { return }
defer omb_ast.parse_cache.release(move parsed)
let errors = parsed.with { p => p.tree.has_error() }
```

`p.tree` is an `omb_tree_sitter.Tree`; its README says how to walk it. The path is only a hint that lets a changed file be parsed from its last version.

## Compared with omp

`oracle/` is a Rust program that asks omp's own code about each file of a list, and `oracle_tests.blood` prints the same report from this package. With a link `upstream` in `oracle/` to a checkout of omp:

```sh
cargo build --release && ../../../scripts/offline target/release/ast-oracle files LIST omp.txt
OMB_AST_FILES=LIST OMB_AST_REPORT=omb.txt scripts/pkg test ast -k "report on"
diff omp.txt omb.txt
```

For the languages that are downloaded, both take a directory with the modules: as the last argument, and as `OMB_AST_GRAMMARS`.
