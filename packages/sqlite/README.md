# omb_sqlite

SQLite for omb, with the behaviour of Bun's `bun:sqlite`: the same version, build options, defaults, results and error text. `PARITY.md` lists what differs.

```blood
fn count(path: str) -> i64 needs { omb_sqlite.Sqlite } fails { omb_sqlite.Error } {
    let db = omb_sqlite.open(path)?
    defer db.close()
    let _ = db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS t(name TEXT, n INTEGER)")?
    db.transaction(.Immediate) {
        let _ = db.run("INSERT INTO t VALUES(?, ?)", [.Text("a"), .Int(1)])?
    }?
    (db.get("SELECT count(*) AS n FROM t WHERE name = ?", [.Text("a")]) { row => row.int("n") }?) ?? 0
}
```

- `exec` and `run` execute; `all` and `get` turn rows into values; `rows` returns rows whose columns are not known beforehand.
- `prepare` gives a `Statement`, for reading one row at a time or binding by name. It borrows the connection and must be closed first; the compiler checks both.
- These calls keep the 20 last used statements prepared, so there is no need to hold one for speed.
- Tasks may share a connection, but they share its transaction too. Guard a transaction with a mutex when another task can write through the same connection.
- `held_file_kind` tells whether this process has a file open as a live database.

Use it from another package:

```blood
deps: [Dep { name: "omb_sqlite", allow_ffi: true }]
ffi: Ffi {}
```

`ffi` is only needed where the package itself writes `provide { omb_sqlite.Sqlite }`, as its tests do.

## The SQLite source

`sqlite3.c` and `sqlite3.h` are unmodified:

| | |
|---|---|
| Version | 3.54.1, `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76` |
| Downloaded | <https://sqlite.org/2026/sqlite-amalgamation-3540100.zip>, SHA3-256 `92281c86e2957f9b9305890f9ac04204caa7b677cc868dc326d942689df28e30` |
| `sqlite3.c` SHA3-256 | `e2b869d3003b33c942b7dd7063604fbc53553e1b66609570df39b9b7b558ee81`, as published on <https://sqlite.org/releaselog/3_54_1.html> |
| `sqlite3.h` SHA3-256 | `15ef3f5dbc4a7a980f828fa0d1e473cee5a124e7bb77e9bc70fc0bfa3f9a2af8` (from the same archive; no published hash) |

SQLite is in the public domain. To update, follow the version in the Bun release omb is pinned to, check the hash again, and compare `PRAGMA compile_options` with Bun's.

Set `SOURCE_DATE_EPOCH` to any number when building. Without it Blood compiles `sqlite3.c` again on every run (about 50 seconds here), because its scan for `__DATE__` cannot rule the file out; with it, once per workspace.
