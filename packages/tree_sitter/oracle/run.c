// What `../wasm/wasm.c` makes of the modules of `random_modules.py`: run FILE.. . `run.js` prints the same.
#include "host.h"

static void run_all(wasmtime_context_t *context, const wasmtime_instance_t *instance) {
    static const int32_t FIRST[] = {0, 1, INT32_MIN, 123456}, LAST[] = {0, 7, -1, 31};
    static const int64_t MIDDLE[] = {0, -1, INT64_MAX, 1ll << 32};
    char *name;
    size_t len;
    wasmtime_extern_t export;
    for (size_t i = 0; wasmtime_instance_export_nth(context, instance, i, &name, &len, &export); i++) {
        for (int k = 0; k < 4; k++) {
            wasmtime_val_raw_t slots[] = {{.i32 = FIRST[k]}, {.i64 = MIDDLE[k]}, {.i32 = LAST[k]}};
            wasm_trap_t *trap = NULL;
            wasmtime_func_call_unchecked(context, &export.of.func, slots, 3, &trap);
            if (trap) printf(" trap");
            else printf(" %llx", (unsigned long long)slots[0].i64);
        }
    }
}

int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        size_t len;
        uint8_t *bytes = read_file(argv[i], &len);
        const char *slash = strrchr(argv[i], '/');
        printf("%s:", slash ? slash + 1 : argv[i]);
        wasmtime_module_t *module = NULL;
        wasmtime_error_t *error = wasmtime_module_new(NULL, bytes, len, &module);
        free(bytes);
        if (error) {
            wasm_name_t why;
            wasmtime_error_message(error, &why);
            printf(" invalid: %.*s\n", (int)why.size, why.data);
            wasm_byte_vec_delete(&why);
            continue;
        }
        wasmtime_store_t *store = wasmtime_store_new(NULL, NULL, NULL);
        wasmtime_context_t *context = wasmtime_store_context(store);
        wasmtime_extern_t imports[] = {new_memory(context, 1), new_table(context, 12),
                                       new_global(context, WASM_I32, true, 5), new_global(context, WASM_I64, true, 9)};
        wasmtime_instance_t instance;
        wasm_trap_t *trap = NULL;
        if (!wasmtime_instance_new(context, module, imports, 4, &instance, &trap) && !trap) run_all(context, &instance);
        const uint8_t *memory = wasmtime_memory_data(context, &imports[0].of.memory);
        uint32_t hash = 2166136261u;
        for (int at = 0; at < 65536; at++) hash = (hash ^ memory[at]) * 16777619u;
        printf(" memory %x\n", hash);
        wasmtime_store_delete(store);
        wasmtime_module_delete(module);
    }
}
