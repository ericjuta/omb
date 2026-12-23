// The SQLite calls `database.blood` and `statement.blood` make. Handles and pointers cross as
// `int64_t`. A call that can fail returns SQLite's result code and leaves the error in `out`; it
// holds the connection's mutex from the failing call to the copy of its message, so two threads
// on one connection never read each other's error or change count.
#include "shim.h"
#include "sqlite3.h"
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// `out` of a failed call: the extended code, the offset in the SQL or -1, and the message, which
// `omb_sqlite_take` frees.
enum { OUT_CODE, OUT_OFFSET, OUT_TEXT, OUT_LEN };

// Idle statements kept for the next use of the same SQL, as many as bun:sqlite keeps.
#define CACHE_SIZE 20
// Longer SQL is prepared each time, as in bun:sqlite.
#define CACHE_MAX_SQL 65536

struct conn {
    sqlite3 *db;
    // Oldest first.
    sqlite3_stmt *idle[CACHE_SIZE];
    int idle_count;
};

static struct conn *conn_of(int64_t handle) { return (struct conn *)(intptr_t)handle; }
static sqlite3_stmt *stmt_of(int64_t handle) { return (sqlite3_stmt *)(intptr_t)handle; }

static int set_error(int64_t *out, int code, int offset, const char *text) {
    size_t len = strlen(text);
    char *copy = malloc(len + 1);
    if (copy) memcpy(copy, text, len + 1);
    out[OUT_CODE] = code;
    out[OUT_OFFSET] = offset;
    out[OUT_TEXT] = (intptr_t)copy;
    out[OUT_LEN] = copy ? (int64_t)len : 0;
    return code;
}

static int set_db_error(int64_t *out, sqlite3 *db) {
    return set_error(out, sqlite3_extended_errcode(db), sqlite3_error_offset(db), sqlite3_errmsg(db));
}

static char *c_string(const uint8_t *text, size_t len) {
    char *copy = malloc(len + 1);
    if (!copy) return NULL;
    memcpy(copy, text, len);
    copy[len] = 0;
    return copy;
}

static int new_conn(sqlite3 *db, int64_t *out) {
    struct conn *conn = calloc(1, sizeof *conn);
    if (!conn) {
        sqlite3_close(db);
        return set_error(out, SQLITE_NOMEM, -1, "out of memory");
    }
    conn->db = db;
    sqlite3_extended_result_codes(db, 1);
    sqlite3_db_config(db, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL);
    // The C call only: the SQL function load_extension() stays refused.
    sqlite3_db_config(db, SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION, 1, NULL);
    out[0] = (intptr_t)conn;
    return SQLITE_OK;
}

int32_t omb_sqlite_open(const uint8_t *path, size_t path_len, int32_t flags, int64_t *out) {
    omb_sqlite_use_ofd_locks();
    char *name = c_string(path, path_len);
    if (!name) return set_error(out, SQLITE_NOMEM, -1, "out of memory");
    sqlite3 *db = NULL;
    int rc = sqlite3_open_v2(name, &db, flags, NULL);
    free(name);
    if (rc != SQLITE_OK) {
        rc = set_error(out, rc, -1, db ? sqlite3_errmsg(db) : sqlite3_errstr(rc));
        sqlite3_close(db);
        return rc;
    }
    return new_conn(db, out);
}

int32_t omb_sqlite_deserialize(const uint8_t *bytes, size_t len, int32_t read_only, int64_t *out) {
    int32_t rc = omb_sqlite_open((const uint8_t *)":memory:", 8, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, out);
    if (rc != SQLITE_OK) return rc;
    struct conn *conn = conn_of(out[0]);
    unsigned char *copy = sqlite3_malloc64(len ? len : 1);
    if (!copy) {
        rc = SQLITE_NOMEM;
    } else {
        memcpy(copy, bytes, len);
        // SQLite owns `copy` from here on, also when the call fails.
        unsigned flags = SQLITE_DESERIALIZE_FREEONCLOSE | (read_only ? SQLITE_DESERIALIZE_READONLY : SQLITE_DESERIALIZE_RESIZEABLE);
        rc = sqlite3_deserialize(conn->db, "main", copy, (sqlite3_int64)len, (sqlite3_int64)len, flags);
    }
    if (rc != SQLITE_OK) {
        set_error(out, rc, -1, sqlite3_errstr(rc));
        sqlite3_close(conn->db);
        free(conn);
    }
    return rc;
}

void omb_sqlite_close(int64_t handle) {
    struct conn *conn = conn_of(handle);
    for (int i = 0; i < conn->idle_count; i++) sqlite3_finalize(conn->idle[i]);
    sqlite3_close_v2(conn->db);
    free(conn);
}

static bool is_blank(const char *text, size_t len) {
    for (size_t i = 0; i < len; i++)
        if (!strchr(" \t\r\n\f;", text[i]) || !text[i]) return false;
    return true;
}

// Whether `sql` is the statement `stmt` was made from, and nothing else.
static bool is_same_sql(sqlite3_stmt *stmt, const char *sql, size_t len) {
    const char *own = sqlite3_sql(stmt);
    size_t own_len = strlen(own);
    return own_len <= len && memcmp(own, sql, own_len) == 0 && is_blank(sql + own_len, len - own_len);
}

// Prepares the first statement of `sql`. `out[0]` is the statement, or 0 when there is none, and
// `out[1]` the offset of what follows it: `sql_len` when that is blank.
int32_t omb_sqlite_prepare(int64_t handle, const uint8_t *text, size_t len, int64_t *out) {
    struct conn *conn = conn_of(handle);
    const char *sql = (const char *)text;
    sqlite3_mutex *mutex = sqlite3_db_mutex(conn->db);
    sqlite3_mutex_enter(mutex);
    for (int i = conn->idle_count - 1; i >= 0; i--) {
        sqlite3_stmt *stmt = conn->idle[i];
        if (!is_same_sql(stmt, sql, len)) continue;
        conn->idle_count--;
        memmove(&conn->idle[i], &conn->idle[i + 1], (size_t)(conn->idle_count - i) * sizeof *conn->idle);
        sqlite3_mutex_leave(mutex);
        out[0] = (intptr_t)stmt;
        out[1] = (int64_t)len;
        return SQLITE_OK;
    }
    int rc;
    if (len > INT32_MAX) {
        rc = set_error(out, SQLITE_TOOBIG, -1, "string or blob too big");
    } else {
        sqlite3_stmt *stmt = NULL;
        const char *tail = sql;
        rc = sqlite3_prepare_v3(conn->db, sql, (int)len, SQLITE_PREPARE_PERSISTENT, &stmt, &tail);
        if (rc == SQLITE_OK) {
            size_t used = (size_t)(tail - sql);
            out[0] = (intptr_t)stmt;
            out[1] = (int64_t)(is_blank(tail, len - used) ? len : used);
        } else {
            rc = set_db_error(out, conn->db);
        }
    }
    sqlite3_mutex_leave(mutex);
    return rc;
}

// Ends the use of a statement. `keep` offers it to the next `prepare` of the same SQL.
void omb_sqlite_release(int64_t handle, int64_t stmt_handle, int32_t keep) {
    struct conn *conn = conn_of(handle);
    sqlite3_stmt *stmt = stmt_of(stmt_handle);
    sqlite3_mutex *mutex = sqlite3_db_mutex(conn->db);
    sqlite3_mutex_enter(mutex);
    if (keep && strlen(sqlite3_sql(stmt)) <= CACHE_MAX_SQL) {
        sqlite3_reset(stmt);
        sqlite3_clear_bindings(stmt);
        if (conn->idle_count == CACHE_SIZE) {
            sqlite3_finalize(conn->idle[0]);
            conn->idle_count--;
            memmove(&conn->idle[0], &conn->idle[1], (CACHE_SIZE - 1) * sizeof *conn->idle);
        }
        conn->idle[conn->idle_count++] = stmt;
    } else {
        sqlite3_finalize(stmt);
    }
    sqlite3_mutex_leave(mutex);
}

// Steps once. Returns SQLITE_ROW, SQLITE_DONE or the error; both ends reset the statement.
int32_t omb_sqlite_step(int64_t handle, int64_t *out) {
    sqlite3_stmt *stmt = stmt_of(handle);
    sqlite3 *db = sqlite3_db_handle(stmt);
    sqlite3_mutex *mutex = sqlite3_db_mutex(db);
    sqlite3_mutex_enter(mutex);
    int rc = sqlite3_step(stmt);
    if (rc != SQLITE_ROW) {
        if (rc != SQLITE_DONE) rc = set_db_error(out, db);
        sqlite3_reset(stmt);
    }
    sqlite3_mutex_leave(mutex);
    return rc;
}

// Runs the statement to its end. `out[0]` is the number of rows it changed itself, without those
// its triggers changed, and `out[1]` the connection's last inserted rowid.
int32_t omb_sqlite_run(int64_t handle, int64_t *out) {
    sqlite3_stmt *stmt = stmt_of(handle);
    sqlite3 *db = sqlite3_db_handle(stmt);
    sqlite3_mutex *mutex = sqlite3_db_mutex(db);
    sqlite3_mutex_enter(mutex);
    sqlite3_int64 before = sqlite3_total_changes64(db);
    int rc;
    do rc = sqlite3_step(stmt);
    while (rc == SQLITE_ROW);
    if (rc == SQLITE_DONE) {
        rc = SQLITE_OK;
        // `sqlite3_changes` keeps the count of an earlier statement when this one changes nothing.
        out[0] = sqlite3_total_changes64(db) == before ? 0 : sqlite3_changes64(db);
        out[1] = sqlite3_last_insert_rowid(db);
    } else {
        rc = set_db_error(out, db);
    }
    sqlite3_reset(stmt);
    sqlite3_mutex_leave(mutex);
    return rc;
}

void omb_sqlite_reset(int64_t stmt) {
    sqlite3_reset(stmt_of(stmt));
    sqlite3_clear_bindings(stmt_of(stmt));
}

int32_t omb_sqlite_param_count(int64_t stmt) { return sqlite3_bind_parameter_count(stmt_of(stmt)); }

// The name of parameter `index` (from 1) with its prefix; `out[1]` is 0 for a plain `?`.
void omb_sqlite_param_name(int64_t stmt, int32_t index, int64_t *out) {
    const char *name = sqlite3_bind_parameter_name(stmt_of(stmt), index);
    out[0] = (intptr_t)name;
    out[1] = name ? (int64_t)strlen(name) : 0;
}

static int bound(int rc, int64_t *out) { return rc == SQLITE_OK ? rc : set_error(out, rc, -1, sqlite3_errstr(rc)); }

int32_t omb_sqlite_bind_int(int64_t handle, int32_t index, int64_t value, int64_t *out) {
    return bound(sqlite3_bind_int64(stmt_of(handle), index, value), out);
}

int32_t omb_sqlite_bind_real(int64_t handle, int32_t index, double value, int64_t *out) {
    return bound(sqlite3_bind_double(stmt_of(handle), index, value), out);
}

// Binds text or a blob. `borrow` leaves the bytes where they are: they must outlive the next reset.
int32_t omb_sqlite_bind_bytes(int64_t handle, int32_t index, const uint8_t *bytes, size_t len, int32_t is_text, int32_t borrow, int64_t *out) {
    sqlite3_stmt *stmt = stmt_of(handle);
    sqlite3_destructor_type owner = borrow ? SQLITE_STATIC : SQLITE_TRANSIENT;
    // A null pointer would bind NULL.
    const void *data = len ? (const void *)bytes : "";
    int rc = is_text ? sqlite3_bind_text64(stmt, index, data, len, owner, SQLITE_UTF8)
                     : sqlite3_bind_blob64(stmt, index, data, len, owner);
    return bound(rc, out);
}

int32_t omb_sqlite_column_count(int64_t stmt) { return sqlite3_column_count(stmt_of(stmt)); }

void omb_sqlite_column_name(int64_t stmt, int32_t index, int64_t *out) {
    const char *name = sqlite3_column_name(stmt_of(stmt), index);
    out[0] = (intptr_t)name;
    out[1] = name ? (int64_t)strlen(name) : 0;
}

// The last column called `name`, which is the one a JavaScript row object keeps, or -1.
int32_t omb_sqlite_column_index(int64_t handle, const uint8_t *name, size_t len) {
    sqlite3_stmt *stmt = stmt_of(handle);
    for (int i = sqlite3_column_count(stmt) - 1; i >= 0; i--) {
        const char *own = sqlite3_column_name(stmt, i);
        if (own && strlen(own) == len && memcmp(own, name, len) == 0) return i;
    }
    return -1;
}

int32_t omb_sqlite_column_type(int64_t stmt, int32_t index) { return sqlite3_column_type(stmt_of(stmt), index); }
int64_t omb_sqlite_column_int(int64_t stmt, int32_t index) { return sqlite3_column_int64(stmt_of(stmt), index); }
double omb_sqlite_column_real(int64_t stmt, int32_t index) { return sqlite3_column_double(stmt_of(stmt), index); }

// The bytes of a text or blob column. They stay until the next step.
void omb_sqlite_column_bytes(int64_t handle, int32_t index, int32_t is_text, int64_t *out) {
    sqlite3_stmt *stmt = stmt_of(handle);
    const void *data = is_text ? (const void *)sqlite3_column_text(stmt, index) : sqlite3_column_blob(stmt, index);
    out[0] = (intptr_t)data;
    out[1] = data ? sqlite3_column_bytes(stmt, index) : 0;
}

void omb_sqlite_copy(int64_t from, uint8_t *to, size_t len) {
    if (len) memcpy(to, (const void *)(intptr_t)from, len);
}

// Copies an error message or a serialized database and frees it.
void omb_sqlite_take(int64_t from, int32_t is_sqlite, uint8_t *to, size_t len) {
    omb_sqlite_copy(from, to, len);
    if (is_sqlite) sqlite3_free((void *)(intptr_t)from);
    else free((void *)(intptr_t)from);
}

int32_t omb_sqlite_in_transaction(int64_t handle) { return !sqlite3_get_autocommit(conn_of(handle)->db); }

// The main database as a file image: `out[0]` its bytes for `omb_sqlite_take`, `out[1]` their number.
int32_t omb_sqlite_serialize(int64_t handle, int64_t *out) {
    sqlite3_int64 len = 0;
    unsigned char *image = sqlite3_serialize(conn_of(handle)->db, "main", &len, 0);
    if (!image) return set_error(out, SQLITE_NOMEM, -1, "Out of memory");
    out[0] = (intptr_t)image;
    out[1] = len;
    return SQLITE_OK;
}

int32_t omb_sqlite_load_extension(int64_t handle, const uint8_t *path, size_t path_len, int64_t *out) {
    char *name = c_string(path, path_len);
    if (!name) return set_error(out, SQLITE_NOMEM, -1, "out of memory");
    char *message = NULL;
    int rc = sqlite3_load_extension(conn_of(handle)->db, name, NULL, &message);
    free(name);
    if (rc != SQLITE_OK) set_error(out, rc, -1, message ? message : sqlite3_errstr(rc));
    sqlite3_free(message);
    return rc;
}
