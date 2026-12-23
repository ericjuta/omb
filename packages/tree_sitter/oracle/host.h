// What the two programs here share: files, and the things that a module imports.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "wasmtime.h"

static uint8_t *read_file(const char *path, size_t *len) {
    FILE *file = fopen(path, "rb");
    if (!file) exit(fprintf(stderr, "cannot read %s\n", path));
    fseek(file, 0, SEEK_END);
    *len = (size_t)ftell(file);
    rewind(file);
    uint8_t *bytes = malloc(*len);
    if (fread(bytes, 1, *len, file) != *len) exit(1);
    fclose(file);
    return bytes;
}

static wasmtime_extern_t new_memory(wasmtime_context_t *context, uint32_t pages) {
    wasm_limits_t limits = {pages, UINT32_MAX};
    wasm_memorytype_t *type = wasm_memorytype_new(&limits);
    wasmtime_extern_t out = {.kind = WASM_EXTERN_MEMORY};
    wasmtime_memory_new(context, type, &out.of.memory);
    wasm_memorytype_delete(type);
    return out;
}

static wasmtime_extern_t new_table(wasmtime_context_t *context, uint32_t len) {
    wasm_limits_t limits = {len, UINT32_MAX};
    wasm_tabletype_t *type = wasm_tabletype_new(wasm_valtype_new(WASM_FUNCREF), &limits);
    wasmtime_val_t none = {.kind = WASM_FUNCREF};
    wasmtime_extern_t out = {.kind = WASM_EXTERN_TABLE};
    wasmtime_table_new(context, type, &none, &out.of.table);
    wasm_tabletype_delete(type);
    return out;
}

static wasmtime_extern_t new_global(wasmtime_context_t *context, uint8_t kind, bool is_mutable, int64_t value) {
    wasm_globaltype_t *type = wasm_globaltype_new(wasm_valtype_new(kind), is_mutable);
    wasmtime_val_t init = {.kind = kind, .of.i64 = value};
    wasmtime_extern_t out = {.kind = WASM_EXTERN_GLOBAL};
    wasmtime_global_new(context, type, &init, &out.of.global);
    wasm_globaltype_delete(type);
    return out;
}
