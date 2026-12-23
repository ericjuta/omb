# omb_ts_grammars

The tree-sitter grammars that omp links into its binary, built from their generated C. `omb_ast` asks for them through the service `omb_tree_sitter.Grammars`; `LinkedGrammars` is the layer with these.

```blood
ffi: Ffi {}
deps: [
    Dep { name: "omb_ast", allow_ffi: true }
    Dep { name: "omb_tree_sitter", allow_ffi: true }
    Dep { name: "omb_ts_grammars", allow_ffi: true }
]
```

`omb_ast`'s README shows what to provide. `language(.Rust)` gives one grammar directly.

## Downloaded grammars

omp does not link in the grammars of 39 more languages. They are WebAssembly modules, published at `https://github.com/stencil-hq/wasm-grammars/releases/tag/v1`, and `Download.of(language)` tells the file, size and SHA-256 of each. The layer `InstalledGrammars(dir)` has the linked ones and those whose modules are in `dir`, also when they come later:

```blood
let .Some(download) = omb_ts_grammars.Download.of("lua") else { return }
if !omb_tree_sitter.Grammars.is_installed("lua") {
    let asset = fetch(download.url(omb_ts_grammars.DEFAULT_URL))
    if download.install(dir, asset) is .Err(why) { warn(why) }
}
```

`install` checks size and SHA-256 and puts the file in place in one step; `load` checks them again. Fetching, one download at a time and the pause after a failure are up to the caller, as they are in omp's `packages/coding-agent/src/utils/grammars.ts`. `omb_utils.get_native_grammars_dir()` is the directory that omp uses. The files are the same, so omp can use what omb puts there, and while it is written it has another name.

`fixtures/` has five of the modules for tests, with their licences in `NOTICES.txt`.

## Sources

Every directory has the C of one crate, as published on crates.io and not changed, with its licence. Only the files that the crate's build script compiles are here, and the headers those include. The versions are those of omp's `Cargo.lock`.

| Crate | Version | SHA-256 of the `.crate` | |
|---|---|---|---|
| `tree-sitter-bash` | 0.25.1 | `9e5ec769279cc91b561d3df0d8a5deb26b0ad40d183127f409494d6d8fc53062` |  |
| `tree-sitter-c` | 0.24.2 | `a9b2eb57a55fed6b00812912e730b7a275cf4fe98bfd6a5d76263d4438371728` |  |
| `tree-sitter-cpp` | 0.23.4 | `df2196ea9d47b4ab4a31b9297eaa5a5d19a0b121dceb9f118f6790ad0ab94743` |  |
| `tree-sitter-css` | 0.25.0 | `a5cbc5e18f29a2c6d6435891f42569525cf95435a3e01c2f1947abcde178686f` |  |
| `tree-sitter-diff` | 0.1.0 | `dfe1e5ca280a65dfe5ba4205c1bcc84edf486464fed315db53dee6da9a335889` |  |
| `tree-sitter-go` | 0.25.0 | none | omp's patched copy, `crates/vendor/tree-sitter-go`: also reads `new(expr)` of Go 1.26 |
| `tree-sitter-html` | 0.23.2 | `261b708e5d92061ede329babaaa427b819329a9d427a1d710abb0f67bbef63ee` |  |
| `tree-sitter-java` | 0.23.5 | `0aa6cbcdc8c679b214e616fd3300da67da0e492e066df01bcf5a5921a71e90d6` |  |
| `tree-sitter-javascript` | 0.25.0 | `68204f2abc0627a90bdf06e605f5c470aa26fdcb2081ea553a04bdad756693f5` |  |
| `tree-sitter-json` | 0.24.8 | `4d727acca406c0020cffc6cf35516764f36c8e3dc4408e5ebe2cb35a947ec471` |  |
| `tree-sitter-md` | 0.5.4 | `8ed661bfe3c264961425f77cd89ad2998bf5d629e71ce8bab1e5d7e940d6246e` | the block grammar only |
| `tree-sitter-python` | 0.25.0 | `6bf85fd39652e740bf60f46f4cda9492c3a9ad75880575bf14960f775cb74a1c` |  |
| `tree-sitter-regex` | 0.25.0 | `bd8a59be9f0ac131fd8f062eaaba14882b2fa5a6a7882a20134cb1d60df2e625` |  |
| `tree-sitter-rust` | 0.24.2 | `439e577dbe07423ec2582ac62c7531120dbfccfa6e5f92406f93dd271a120e45` |  |
| `tree-sitter-toml-ng` | 0.7.0 | `e9adc2c898ae49730e857d75be403da3f92bb81d8e37a2f918a08dd10de5ebb1` |  |
| `tree-sitter-typescript` | 0.23.2 | `6c5f76ed8d947a75cc446d5fccd8b602ebf0cde64ccf2ffa434d873d7a575eff` | `typescript` and `tsx` |
| `tree-sitter-yaml` | 0.7.2 | `53c223db85f05e34794f065454843b0668ebc15d240ada63e2b5939f43ce7c97` |  |

The crates of `cpp`, `diff`, `html`, `java`, `json`, `md`, `toml-ng` and `typescript` come without the text of their licence, which is MIT. The `LICENSE` in those directories is that of the repository, at the tag of the version. `tree-sitter-diff` has no such tag, so its text is that of the main branch.

The C is 62 MB, but 3.3 MB compressed. Compiling it takes about 40 seconds of one core the first time; Blood keeps the objects, so it is once for each machine and not for each package.

## Updating

Replace the directory, put its files in `package.blood`, and run the comparison that `packages/ast/README.md` describes.
