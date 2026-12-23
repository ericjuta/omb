// The part of wasmtime's C API that tree-sitter's `wasm_store.c` uses. `wasm.c` implements it.
#ifndef OMB_WASMTIME_H
#define OMB_WASMTIME_H

#include "wasm.h"

typedef struct wasmtime_error wasmtime_error_t;
typedef struct wasmtime_module wasmtime_module_t;
typedef struct wasmtime_store wasmtime_store_t;
typedef struct wasmtime_context wasmtime_context_t;
typedef struct wasmtime_caller wasmtime_caller_t;

// `store_id` is 0 for no function and 1 otherwise. The pointers belong to the store.
typedef struct {
    uint64_t store_id;
    struct omb_func *func;
} wasmtime_func_t;
typedef struct { struct omb_global *global; } wasmtime_global_t;
typedef struct { struct omb_table *table; } wasmtime_table_t;
typedef struct { struct omb_memory *memory; } wasmtime_memory_t;
typedef struct { struct omb_instance *instance; } wasmtime_instance_t;

// A slot of the interpreter's stack.
typedef union {
    int32_t i32;
    int64_t i64;
} wasmtime_val_raw_t;

typedef uint8_t wasmtime_valkind_t;
#define WASMTIME_I32 WASM_I32
#define WASMTIME_FUNCREF WASM_FUNCREF

typedef struct {
    wasmtime_valkind_t kind;
    union {
        int32_t i32;
        int64_t i64;
        wasmtime_func_t funcref;
    } of;
} wasmtime_val_t;

typedef uint8_t wasmtime_extern_kind_t;
#define WASMTIME_EXTERN_FUNC WASM_EXTERN_FUNC
#define WASMTIME_EXTERN_GLOBAL WASM_EXTERN_GLOBAL
#define WASMTIME_EXTERN_TABLE WASM_EXTERN_TABLE
#define WASMTIME_EXTERN_MEMORY WASM_EXTERN_MEMORY

typedef struct {
    wasmtime_extern_kind_t kind;
    union {
        wasmtime_func_t func;
        wasmtime_global_t global;
        wasmtime_table_t table;
        wasmtime_memory_t memory;
    } of;
} wasmtime_extern_t;

typedef wasm_trap_t *(*wasmtime_func_unchecked_callback_t)(
    void *env, wasmtime_caller_t *caller, wasmtime_val_raw_t *args_and_results, size_t len);

wasm_engine_t *wasmtime_engine_clone(wasm_engine_t *engine);

wasmtime_store_t *wasmtime_store_new(wasm_engine_t *engine, void *data, void (*finalizer)(void *));
wasmtime_context_t *wasmtime_store_context(wasmtime_store_t *store);
wasmtime_context_t *wasmtime_caller_context(wasmtime_caller_t *caller);
void wasmtime_store_delete(wasmtime_store_t *store);

wasmtime_error_t *wasmtime_module_new(
    wasm_engine_t *engine, const uint8_t *wasm, size_t len, wasmtime_module_t **out);
void wasmtime_module_delete(wasmtime_module_t *module);
void wasmtime_module_imports(const wasmtime_module_t *module, wasm_importtype_vec_t *out);
void wasmtime_module_exports(const wasmtime_module_t *module, wasm_exporttype_vec_t *out);

void wasmtime_func_new_unchecked(
    wasmtime_context_t *context, const wasm_functype_t *type, wasmtime_func_unchecked_callback_t callback, void *env,
    void (*finalizer)(void *), wasmtime_func_t *out);
wasmtime_error_t *wasmtime_func_call(
    wasmtime_context_t *context, const wasmtime_func_t *func, const wasmtime_val_t *args, size_t args_len,
    wasmtime_val_t *results, size_t results_len, wasm_trap_t **trap);
wasmtime_error_t *wasmtime_func_call_unchecked(
    wasmtime_context_t *context, const wasmtime_func_t *func, wasmtime_val_raw_t *args_and_results, size_t len,
    wasm_trap_t **trap);

wasmtime_error_t *wasmtime_global_new(
    wasmtime_context_t *context, const wasm_globaltype_t *type, const wasmtime_val_t *value, wasmtime_global_t *out);

uint64_t wasmtime_memorytype_minimum(const wasm_memorytype_t *type);
wasmtime_error_t *wasmtime_memory_new(
    wasmtime_context_t *context, const wasm_memorytype_t *type, wasmtime_memory_t *out);
uint8_t *wasmtime_memory_data(const wasmtime_context_t *context, const wasmtime_memory_t *memory);
size_t wasmtime_memory_data_size(const wasmtime_context_t *context, const wasmtime_memory_t *memory);
wasmtime_error_t *wasmtime_memory_grow(
    wasmtime_context_t *context, const wasmtime_memory_t *memory, uint64_t pages, uint64_t *previous);

wasmtime_error_t *wasmtime_table_new(
    wasmtime_context_t *context, const wasm_tabletype_t *type, const wasmtime_val_t *init, wasmtime_table_t *out);
bool wasmtime_table_get(
    wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t index, wasmtime_val_t *out);
wasmtime_error_t *wasmtime_table_set(
    wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t index, const wasmtime_val_t *value);
wasmtime_error_t *wasmtime_table_grow(
    wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t count, const wasmtime_val_t *init,
    uint64_t *previous);

wasmtime_error_t *wasmtime_instance_new(
    wasmtime_context_t *context, const wasmtime_module_t *module, const wasmtime_extern_t *imports, size_t imports_len,
    wasmtime_instance_t *out, wasm_trap_t **trap);
bool wasmtime_instance_export_nth(
    wasmtime_context_t *context, const wasmtime_instance_t *instance, size_t index, char **name, size_t *name_len,
    wasmtime_extern_t *out);

wasm_trap_t *wasmtime_trap_new(const char *message, size_t len);
void wasmtime_error_message(const wasmtime_error_t *error, wasm_name_t *message);
void wasmtime_error_delete(wasmtime_error_t *error);

#endif
