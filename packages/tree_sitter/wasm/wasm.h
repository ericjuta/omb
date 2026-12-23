// The part of the WebAssembly C API that tree-sitter's `wasm_store.c` uses. `wasm.c` implements it.
#ifndef OMB_WASM_H
#define OMB_WASM_H

#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct wasm_engine_t wasm_engine_t;

typedef struct {
    size_t size;
    char *data;
} wasm_byte_vec_t;
typedef wasm_byte_vec_t wasm_name_t;
typedef wasm_byte_vec_t wasm_message_t;

#define WASM_EMPTY_VEC {0, NULL}

typedef uint8_t wasm_valkind_t;
enum { WASM_I32 = 0, WASM_I64 = 1, WASM_FUNCREF = 5 };

typedef uint8_t wasm_externkind_t;
enum { WASM_EXTERN_FUNC = 0, WASM_EXTERN_GLOBAL = 1, WASM_EXTERN_TABLE = 2, WASM_EXTERN_MEMORY = 3 };

typedef uint8_t wasm_mutability_t;
enum { WASM_CONST = 0, WASM_VAR = 1 };

// A value type is its kind, so nothing owns memory.
typedef struct wasm_valtype_t wasm_valtype_t;
typedef struct {
    size_t size;
    wasm_valtype_t *data[4];
} wasm_valtype_vec_t;

typedef struct wasm_functype_t wasm_functype_t;
typedef struct wasm_globaltype_t wasm_globaltype_t;
typedef struct wasm_memorytype_t wasm_memorytype_t;
typedef struct wasm_tabletype_t wasm_tabletype_t;
typedef struct wasm_externtype_t wasm_externtype_t;
typedef struct wasm_importtype_t wasm_importtype_t;
typedef struct wasm_exporttype_t wasm_exporttype_t;
typedef struct wasm_trap_t wasm_trap_t;

typedef struct {
    uint32_t min, max;
} wasm_limits_t;
#define wasm_limits_max_default UINT32_MAX
#define MEMORY_PAGE_SIZE 65536

typedef struct {
    size_t size;
    wasm_importtype_t **data;
} wasm_importtype_vec_t;
typedef struct {
    size_t size;
    wasm_exporttype_t **data;
} wasm_exporttype_vec_t;

wasm_engine_t *wasm_engine_new(void);
void wasm_engine_delete(wasm_engine_t *engine);

wasm_valtype_t *wasm_valtype_new(wasm_valkind_t kind);
void wasm_valtype_vec_new(wasm_valtype_vec_t *out, size_t size, wasm_valtype_t *const types[]);
void wasm_valtype_vec_new_empty(wasm_valtype_vec_t *out);
wasm_functype_t *wasm_functype_new(wasm_valtype_vec_t *params, wasm_valtype_vec_t *results);
void wasm_functype_delete(wasm_functype_t *type);
wasm_globaltype_t *wasm_globaltype_new(wasm_valtype_t *type, wasm_mutability_t mutability);
void wasm_globaltype_delete(wasm_globaltype_t *type);
wasm_memorytype_t *wasm_memorytype_new(const wasm_limits_t *limits);
void wasm_memorytype_delete(wasm_memorytype_t *type);
wasm_tabletype_t *wasm_tabletype_new(wasm_valtype_t *type, const wasm_limits_t *limits);
void wasm_tabletype_delete(wasm_tabletype_t *type);

const wasm_memorytype_t *wasm_externtype_as_memorytype_const(const wasm_externtype_t *type);
const wasm_name_t *wasm_importtype_name(const wasm_importtype_t *type);
const wasm_externtype_t *wasm_importtype_type(const wasm_importtype_t *type);
void wasm_importtype_vec_delete(wasm_importtype_vec_t *types);
const wasm_name_t *wasm_exporttype_name(const wasm_exporttype_t *type);
void wasm_exporttype_vec_delete(wasm_exporttype_vec_t *types);

void wasm_byte_vec_delete(wasm_byte_vec_t *bytes);
void wasm_trap_message(const wasm_trap_t *trap, wasm_message_t *out);
void wasm_trap_delete(wasm_trap_t *trap);

static inline wasm_valtype_t *wasm_valtype_new_i32(void) { return wasm_valtype_new(WASM_I32); }

static inline wasm_functype_t *omb_functype(size_t params, wasm_valtype_t *const types[], wasm_valtype_t *result) {
    wasm_valtype_vec_t ps, rs;
    wasm_valtype_vec_new(&ps, params, types);
    if (result) wasm_valtype_vec_new(&rs, 1, &result);
    else wasm_valtype_vec_new_empty(&rs);
    return wasm_functype_new(&ps, &rs);
}
static inline wasm_functype_t *wasm_functype_new_0_0(void) { return omb_functype(0, NULL, NULL); }
static inline wasm_functype_t *wasm_functype_new_1_0(wasm_valtype_t *a) { return omb_functype(1, &a, NULL); }
static inline wasm_functype_t *wasm_functype_new_1_1(wasm_valtype_t *a, wasm_valtype_t *r) {
    return omb_functype(1, &a, r);
}
static inline wasm_functype_t *wasm_functype_new_2_0(wasm_valtype_t *a, wasm_valtype_t *b) {
    wasm_valtype_t *types[] = {a, b};
    return omb_functype(2, types, NULL);
}
static inline wasm_functype_t *wasm_functype_new_2_1(wasm_valtype_t *a, wasm_valtype_t *b, wasm_valtype_t *r) {
    wasm_valtype_t *types[] = {a, b};
    return omb_functype(2, types, r);
}
static inline wasm_functype_t *wasm_functype_new_3_1(
    wasm_valtype_t *a, wasm_valtype_t *b, wasm_valtype_t *c, wasm_valtype_t *r) {
    wasm_valtype_t *types[] = {a, b, c};
    return omb_functype(3, types, r);
}

#define WASM_I32_VAL(i) {.kind = WASM_I32, .of = {.i32 = (int32_t)(i)}}

#endif
