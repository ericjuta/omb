// Damages modules and runs what still loads: mutate COUNT SEED FILE.. . Build it with sanitizers; it is
// a success when they are quiet. It takes `wasm.c` in, to see the types of imports and to have less
// patience.
#define FUEL 200000u
#include "../wasm/wasm.c"
#include "host.h"

static uint64_t state = 88172645463325252u;
static uint32_t draw(uint32_t below) {
    state ^= state << 13, state ^= state >> 7, state ^= state << 17;
    return (uint32_t)(state >> 20) % below;
}

static wasm_trap_t *host_call(void *env, wasmtime_caller_t *caller, wasmtime_val_raw_t *slots, size_t len) {
    (void)env, (void)caller;
    if (len) slots[0].i64 = (int64_t)((uint64_t)draw(UINT32_MAX) << draw(33));
    return draw(64) ? NULL : wasmtime_trap_new("", 0);
}

static void damage(uint8_t *bytes, size_t len) {
    static const uint8_t CODES[] = {0x00, 0x02, 0x03, 0x04, 0x05, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x1a,
                                    0x1b, 0x20, 0x21, 0x22, 0x28, 0x36, 0x40, 0x41, 0x42, 0x7e, 0x7f, 0xff};
    // Most of it goes to the code.
    Reader r = {bytes + 8, bytes + len, NULL};
    size_t start = 8, end = len;
    while (r.at < r.end) {
        uint8_t id = byte(&r);
        uint32_t size = count(&r);
        if (id == 10) start = (size_t)(r.at - bytes), end = start + size;
        r.at += size;
    }
    for (uint32_t n = 1 + draw(4); n-- > 0;) {
        size_t at = draw(4) ? start + draw((uint32_t)(end - start)) : draw(8) ? draw(len < 4096 ? (uint32_t)len : 4096) : draw((uint32_t)len);
        switch (draw(4)) {
            case 0: bytes[at] = (uint8_t)draw(256); break;
            case 1: bytes[at] ^= (uint8_t)(1 << draw(8)); break;
            case 2: bytes[at] = CODES[draw(sizeof CODES)]; break;
            case 3: bytes[at] += (uint8_t)(draw(3) - 1); break;
        }
    }
}

static long calls, traps;
static void try_call(wasmtime_context_t *context, const wasmtime_func_t *func) {
    wasmtime_val_raw_t slots[MAX_PARAMS] = {{.i32 = (int32_t)draw(70000)}, {.i32 = (int32_t)draw(400)}, {.i32 = (int32_t)draw(70000)}};
    wasm_trap_t *trap = NULL;
    if (wasmtime_func_call_unchecked(context, func, slots, MAX_PARAMS, &trap)) return;
    calls++, traps += trap != NULL;
}

static void run_module(wasmtime_module_t *m) {
    wasmtime_store_t *store = wasmtime_store_new(NULL, NULL, NULL);
    wasmtime_context_t *context = wasmtime_store_context(store);
    wasmtime_extern_t memory = new_memory(context, 40), table = new_table(context, 64);
    wasmtime_extern_t *imports = calloc(m->imports_len + 1, sizeof *imports);
    for (uint32_t i = 0; i < m->imports_len; i++) {
        const wasm_externtype_t *type = &m->imports[i].type;
        if (type->kind == WASM_EXTERN_FUNC) {
            wasm_functype_t func = {m->types[type->sig]};
            imports[i].kind = WASM_EXTERN_FUNC;
            wasmtime_func_new_unchecked(context, &func, host_call, NULL, NULL, &imports[i].of.func);
        } else if (type->kind == WASM_EXTERN_GLOBAL) {
            imports[i] = new_global(context, type->type, type->is_mutable, type->is_mutable ? 60000 : draw(8) * 16);
        } else imports[i] = type->kind == WASM_EXTERN_TABLE ? table : memory;
    }
    wasmtime_instance_t instance;
    wasm_trap_t *trap = NULL;
    if (!wasmtime_instance_new(context, m, imports, m->imports_len, &instance, &trap) && !trap) {
        char *name;
        size_t len;
        wasmtime_extern_t export;
        for (size_t i = 0; wasmtime_instance_export_nth(context, &instance, i, &name, &len, &export); i++)
            if (export.kind == WASM_EXTERN_FUNC) try_call(context, &export.of.func);
        for (uint64_t i = 0; i < 64; i++) {
            wasmtime_val_t entry;
            wasmtime_table_get(context, &table.of.table, i, &entry);
            try_call(context, &entry.of.funcref);
        }
    }
    free(imports);
    wasmtime_store_delete(store);
}

int main(int argc, char **argv) {
    long wanted = atol(argv[1]), loaded = 0;
    state ^= (uint64_t)atol(argv[2]) * 0x9E3779B97F4A7C15u;
    for (long i = 0; i < wanted; i++) {
        size_t len;
        uint8_t *bytes = read_file(argv[3 + draw((uint32_t)argc - 3)], &len);
        damage(bytes, len);
        if (!draw(50)) len = draw((uint32_t)len);
        wasmtime_module_t *module = NULL;
        if (!wasmtime_module_new(NULL, bytes, len, &module)) {
            loaded++;
            run_module(module);
            wasmtime_module_delete(module);
        }
        free(bytes);
    }
    printf("%ld modules, %ld loaded, %ld calls, %ld traps\n", wanted, loaded, calls, traps);
}
