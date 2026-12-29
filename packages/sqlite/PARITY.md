# omb_sqlite parity

Replaces Bun's `bun:sqlite` for omb, and `installSqliteLockShim` and `heldFileKind` of `packages/natives`. Compared with Bun 1.5.0 (`9749a871a`), which has SQLite 3.54.1, the same source as here.

## Build options

`PRAGMA compile_options` matches Bun's list (FTS3/4/5, JSON, RTREE, GEOPOLY, math and percentile functions, DBSTAT, sessions, `THREADSAFE=1`, `MAX_VARIABLE_NUMBER=250000`), except:

| Option | Here | Why |
|---|---|---|
| `ENABLE_LOCKING_STYLE` | `0` on macOS | The Unix VFS must use record locks. A private descriptor that cannot be reopened on the original inode fails the lock. |
| `COMPILER` | the host's clang | names the compiler only |
| `ENABLE_UPDATE_DELETE_LIMIT` | missing | `DELETE` and `UPDATE` with `ORDER BY` or `LIMIT` are a syntax error. SQLite's published `sqlite3.c` lacks that grammar, and the file stays unmodified. No omp statement uses it; SQL that a user writes could. |

As in Bun, for every connection:

- Extensions load through `load_extension` only; the SQL function is refused.
- The connection is in SQLite's defensive mode, and extended result codes are on.
- The journal mode is what the file says, `delete` for a new one. Nothing turns WAL on by itself, and the last close removes the `-wal` and `-shm` files.
- The busy timeout is 0 until `PRAGMA busy_timeout` sets one.

## Calls with another shape

| bun:sqlite | omb_sqlite |
|---|---|
| `new Database(path, { readonly, create, readwrite })` | `open`, `open_with(path, OpenOptions { access, strict })` |
| `db.query(sql).all()`, `.get()`, `.values()` | `db.all`, `db.get` with a function that reads the row, `db.rows` |
| `db.query`, `db.prepare` | `db.prepare`, which keeps statements for reuse as `query` does |
| `stmt.iterate()` | `stmt.step()` and `stmt.row()` |
| `$name` objects | `stmt.bind_named` |
| `db.transaction(fn).immediate()` | `db.transaction(.Immediate) { .. }` |
| `db.close(true)` | `db.close()`; an open statement is a compile error |
| `new Database(bytes)`, `Database.deserialize` | `deserialize` |
| `SQLiteError` | `Error { message, code, errno, byte_offset }` |

## Behaviour that differs

- Integers are always 64-bit. Bun rounds those beyond 2^53 unless `safeIntegers` is on. A caller that shows such a value as a JavaScript number must round it.
- A parameter is an integer or a real because the caller says so. Bun decides by value: `1.0` is stored as an integer there.
- A nested transaction's savepoint has another name than Bun's. Only SQL that names it could tell.
- Preparing "" answers "Invalid SQL statement", as `db.prepare` does; `db.query("")` says "SQL query cannot be empty."
- Locks are open-file-description locks from the first connection on. Upstream patches Bun's SQLite at startup to get this, and keeps POSIX locks for connections opened before.

Not here, because omp does not use them: user functions and aggregates, update hooks, `fileControl`, `setCustomSQLite`, `declaredTypes`, `stmt.as`.

## Tests

- `locks_tests.blood` has both tests of upstream's `sqlite-ofd-locks.test.ts`. The first reads the files with Blood's file calls instead of Bun's, native `grep` and the bash tool, which belong to other packages. The Rust unit tests of `ofd_locks.rs` cover finding Bun's system call table and locks taken before the patch, which do not exist here.
- `database_tests.blood` checks results and error text recorded from Bun 1.5.0.
- `compat_tests.blood` runs `bun` from `PATH`: each reads what the other wrote, in both journal modes, and both write one store at the same time.
