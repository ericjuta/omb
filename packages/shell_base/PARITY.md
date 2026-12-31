# omb_shell_base parity

Upstream: `crates/shell/src/ascii.rs`, `crates/shell/src/bash/{cow_map,diag,error,event,fd,fs,host,ids,image,indexed_array,mem,mem_store,packed_names,pvec,signal,snapshot,socket,store,term,text,zshopt}.rs`, `syntax/span.rs`, `vm/{arith,control}.rs`, and the quoting in `vm/quote.rs`. Linux only.

## Written independently

- **Arithmetic** (`arith*.blood`). Upstream's `vm/arith.rs` follows bash's `expr.c`, which is GPL. Its code was not read. The port is written from the bash manual, upstream's test module, comments and format strings seen in searches (the pseudocode's names, two limits), and the output of bash 5.3.15. `fixtures/arith.txt` holds 1,113 answers of that bash; a run over 8,929 random expressions differed in one, where bash's expansion leaves backslashes in the text of a message.
- **Quoting** (`quote.blood`). From the bash manual, upstream's tests and the output of bash 5.3.15.
- **Messages** (`diag.blood`). Upstream's catalog was read. Its bash texts were checked against bash 5.3.15 by causing them; the zsh texts are upstream's.

zsh's option table and its bucket hash come from zsh: `LICENSE-ZSH`.

## Other shapes

| Upstream | Here |
|---|---|
| `Arc<dyn Host>`, `Box<dyn Task>`, … | services with ids; one host per `provide` scope |
| `Context`, `Waker` | `Waker` names a bell of `Bells`, which also watches descriptors and an alarm |
| `FdRef` (`Arc`) | a copied name with counts in `Fds`. `vfs_read_dir_apart` asks the file owner for a guarded directory listing without exporting a raw handle. |
| `CowMap`, `PVec` | layers in an arena, `CowMaps`; released by hand |
| `StateStore` trait | the one implementation, a struct |
| visitor closures (`scan`, `diff`) | lists |
| `ControlHandle`, `Ctl` | `Control`, shared and released |
| `arith::Env` callbacks | `Math`, a machine that asks its caller |
| `RedirInfo`, `Event` with lazy lookups | plain fields; the engine fills them for enabled kinds |
| errors inside `Poll` and `IoPoll` | a typed failure of the call |

## Differences

- A fork of a map with a chain of eight layers copies the upper part of the chain. Upstream copies one node of a tree per write.
- Changing an array another image shares copies the array once. Upstream shares its chunks.
- Default variables that a store computes on first use (`defer_scalar`) are not there: the caller writes them.
- `StateStore.to_bytes` is not upstream's format. Keys, records and everything below are (`fixtures/upstream.txt`), except `ZshScope.traps`, which holds a trap's mode and action instead of a record.
- Reading refuses varints with needless zero bytes. postcard accepts them and never writes them.
- `is_printable` uses Unicode 16 categories; bash asks the C library.
- The levels an expression may nest count parentheses, unary operators, `?:`, `**`, assignments and variables whose values are expressions, 256 together. A variable's level counts before its text is read, so a message for too much nesting can come before another one.
- In pseudocode, comparisons read `(a < b)`; upstream's tests do not cover them. [inferred]
- `Recent`, upstream's memo of the last expressions, is not there: the cache serves them.
- A pipe in memory remembers whether anybody tried to read it (`Fds.ended_unread`), also in a snapshot. That is from 19.9 (`ddb8b7ec60`); the rest is 19.8.11.

## Tests

Upstream has 50 tests for these files and 2 for the quoting.

- 42 are ported, some joined or turned into fixtures.
- Dropped: `pvec` 4 (no such type; `image_tests` covers the sharing), `mem_store` 2 (deferred defaults), `packed_names` 1 (padding with Rust's formatter), `fs` 1 (Windows paths), `zshopt` 1 (counts the variants, which `upstream_tests` compares by name), `cow_map` 1 (counts clones, which Blood cannot). Of one `arith` test, the depth limit of the shortcut for plain numbers is left out.

The package has 64 tests. The rest cover the bells, descriptors, control, the host seam with an external process, and fixtures of upstream's bytes, JSON, names and messages.

## Missing

Nothing of this slice. `glob_escape` of `vm/quote.rs` belongs to patterns.
