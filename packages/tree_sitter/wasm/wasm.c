// A WebAssembly interpreter for grammars: `wasm.h` and `wasmtime.h` for tree-sitter's `wasm_store.c`.
//
// It has what a grammar made by the tree-sitter command line can hold: integers, one memory, one
// table, the memory and globals shared between modules. A module with anything else, such as floats
// or SIMD, is refused when it is loaded.
//
// `compile` checks a function as the specification asks (types, stack heights, indexes) and turns it
// into instructions on numbered slots, so at run time only memory addresses, table entries, divisors,
// the depth of calls and the number of steps are left to check. Any of those ends the call with a trap.
// Nothing here recurses, and nothing a module does can reach memory outside its own.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>

#include "wasmtime.h"

#define PAGE ((uint32_t)MEMORY_PAGE_SIZE)
#define MAX_PAGES 2048u       // 128 MiB, what `wasm_store.c` asks for
#define MAX_TABLE 1000000u    // entries
#define MAX_LOCALS 4096u      // of a function, with its parameters
#define MAX_HEIGHT 1024u      // of the operand stack of a function
#define MAX_NESTING 4096u     // of blocks
#define STACK_SLOTS 131072u   // for all active functions
#define MAX_CALLS 2048u       // active functions
#ifndef FUEL
#define FUEL 200000000u       // loop turns and calls for one token; about a second
#endif

// ---- Messages

struct wasm_trap_t {
    size_t len;
    const char *text;
};
struct wasmtime_error {
    size_t len;
    const char *text;
};

// Traps and errors that come from here are constants, so that running out of memory needs none.
#define TRAP(name, message) static const wasm_trap_t name = {sizeof(message) - 1, message}
#define ERROR(name, message) static const wasmtime_error_t name = {sizeof(message) - 1, message}
TRAP(TRAP_MEMORY, "out of bounds memory access");
TRAP(TRAP_TABLE, "undefined table element");
TRAP(TRAP_SIGNATURE, "indirect call type mismatch");
TRAP(TRAP_DIVIDE, "integer divide by zero");
TRAP(TRAP_OVERFLOW, "integer overflow");
TRAP(TRAP_UNREACHABLE, "unreachable code was reached");
TRAP(TRAP_STACK, "call stack exhausted");
TRAP(TRAP_FUEL, "the call takes too long");
TRAP(TRAP_ABORT, "Wasm module called abort");
ERROR(ERROR_MEMORY, "out of memory");
ERROR(ERROR_LIMIT, "beyond the limit of the memory or the table");
ERROR(ERROR_IMPORT, "an import has another type");
ERROR(ERROR_CALL, "not a function that takes these arguments");

static void message_of(const char *text, size_t len, wasm_byte_vec_t *out) {
    out->data = malloc(len ? len : 1);
    out->size = out->data ? len : 0;
    if (out->data) memcpy(out->data, text, len);
}
// The only trap that comes from outside is the one of `abort`.
wasm_trap_t *wasmtime_trap_new(const char *message, size_t len) {
    (void)message, (void)len;
    return (wasm_trap_t *)&TRAP_ABORT;
}
void wasm_trap_message(const wasm_trap_t *trap, wasm_message_t *out) { message_of(trap->text, trap->len, out); }
void wasm_trap_delete(wasm_trap_t *trap) { (void)trap; }
void wasmtime_error_message(const wasmtime_error_t *error, wasm_name_t *out) { message_of(error->text, error->len, out); }
void wasmtime_error_delete(wasmtime_error_t *error) { (void)error; }
void wasm_byte_vec_delete(wasm_byte_vec_t *bytes) {
    free(bytes->data);
    *bytes = (wasm_byte_vec_t)WASM_EMPTY_VEC;
}

// ---- Types

// The type of a function in one number, so that two are equal when their numbers are: a bit for each
// parameter below a 1, then whether there is a result, then its bit. Bits are 1 for `i64`.
typedef uint64_t Sig;
#define MAX_PARAMS 60
static inline uint32_t sig_params(Sig s) { return 63 - (uint32_t)__builtin_clzll(s >> 2); }
static inline uint32_t sig_results(Sig s) { return (s >> 1) & 1; }
static inline uint8_t sig_result(Sig s) { return s & 1; }
static inline uint8_t sig_param(Sig s, uint32_t i) { return (s >> (2 + sig_params(s) - 1 - i)) & 1; }

struct wasm_valtype_t { wasm_valkind_t kind; };
struct wasm_functype_t { Sig sig; };
struct wasm_globaltype_t { uint8_t type, is_mutable; };
struct wasm_memorytype_t { wasm_limits_t limits; };
struct wasm_tabletype_t { wasm_limits_t limits; };

wasm_valtype_t *wasm_valtype_new(wasm_valkind_t kind) {
    static wasm_valtype_t types[] = {{WASM_I32}, {WASM_I64}, {WASM_FUNCREF}};
    return &types[kind == WASM_FUNCREF ? 2 : kind];
}
void wasm_valtype_vec_new(wasm_valtype_vec_t *out, size_t size, wasm_valtype_t *const types[]) {
    out->size = size;
    for (size_t i = 0; i < size; i++) out->data[i] = types[i];
}
void wasm_valtype_vec_new_empty(wasm_valtype_vec_t *out) { out->size = 0; }

static void *need(void *p) {
    // As tree-sitter's own allocator does: these few bytes have no way to report.
    if (!p) abort();
    return p;
}
wasm_functype_t *wasm_functype_new(wasm_valtype_vec_t *params, wasm_valtype_vec_t *results) {
    wasm_functype_t *type = need(malloc(sizeof *type));
    type->sig = 1;
    for (size_t i = 0; i < params->size; i++) type->sig = type->sig << 1 | (params->data[i]->kind == WASM_I64);
    type->sig = type->sig << 1 | results->size;
    type->sig = type->sig << 1 | (results->size && results->data[0]->kind == WASM_I64);
    return type;
}
void wasm_functype_delete(wasm_functype_t *type) { free(type); }
wasm_globaltype_t *wasm_globaltype_new(wasm_valtype_t *type, wasm_mutability_t mutability) {
    wasm_globaltype_t *out = need(malloc(sizeof *out));
    *out = (wasm_globaltype_t){type->kind, mutability};
    return out;
}
void wasm_globaltype_delete(wasm_globaltype_t *type) { free(type); }
wasm_memorytype_t *wasm_memorytype_new(const wasm_limits_t *limits) {
    wasm_memorytype_t *out = need(malloc(sizeof *out));
    out->limits = *limits;
    return out;
}
void wasm_memorytype_delete(wasm_memorytype_t *type) { free(type); }
uint64_t wasmtime_memorytype_minimum(const wasm_memorytype_t *type) { return type->limits.min; }
wasm_tabletype_t *wasm_tabletype_new(wasm_valtype_t *type, const wasm_limits_t *limits) {
    (void)type;
    wasm_tabletype_t *out = need(malloc(sizeof *out));
    out->limits = *limits;
    return out;
}
void wasm_tabletype_delete(wasm_tabletype_t *type) { free(type); }

// ---- Modules

// One step. Slots are numbered from the first parameter of the function.
typedef struct {
    uint16_t op, dst, a, b;
    int64_t imm;
} Ins;

typedef struct {
    uint32_t type;
    uint32_t locals;      // with the parameters
    uint32_t slots;       // for locals and operands
    uint32_t code, len;   // the body in the module, then its place in `code`
} Code;

struct wasm_externtype_t {
    uint8_t kind;
    uint8_t type, is_mutable; // of a global
    uint32_t sig;             // the type index of a function
    wasm_memorytype_t memory; // also the limits of a table
};
struct wasm_importtype_t {
    wasm_name_t name;
    wasm_externtype_t type;
};
struct wasm_exporttype_t {
    wasm_name_t name;
    uint8_t kind;
    uint32_t index;
};

// A constant: a number, or a global plus a number.
typedef struct {
    int64_t value;
    uint32_t global; // `UINT32_MAX` for none
    uint8_t type;
} Const;
typedef struct { uint8_t type, is_mutable; Const init; } Global;
typedef struct { Const offset; uint32_t start, len; } Segment; // in `bytes`, or in `elements`

struct wasmtime_module {
    volatile uint32_t refs;
    uint8_t *bytes;
    Sig *types;
    uint32_t types_len;
    wasm_importtype_t *imports;
    uint32_t imports_len, func_imports, global_imports, table_imports, memory_imports;
    Code *funcs; // without the imports
    uint32_t funcs_len;
    Global *globals; // without the imports
    uint32_t globals_len;
    wasm_exporttype_t *exports;
    uint32_t exports_len;
    Segment *elems, *datas;
    uint32_t elems_len, datas_len;
    uint32_t *elements;
    uint32_t elements_len, elements_room;
    Ins *code;
    size_t code_len, code_room;
    uint32_t start; // `UINT32_MAX` for none
};

struct omb_func {
    Sig sig;
    const Code *code; // `NULL` for one of the host
    struct omb_instance *instance;
    wasmtime_func_unchecked_callback_t callback;
    void *env;
};
struct omb_global { uint64_t value; uint8_t type, is_mutable; };
struct omb_table { struct omb_func **entries; uint32_t len, room, max; };
struct omb_memory { uint8_t *data; uint32_t pages, max; };
struct omb_instance {
    struct omb_instance *next;
    wasmtime_module_t *module;
    struct omb_func **funcs;
    struct omb_global **globals;
    struct omb_table *table;
    struct omb_memory *memory;
    struct omb_func *own_funcs;
    struct omb_global *own_globals;
};

void wasmtime_module_delete(wasmtime_module_t *m) {
    if (!m || __atomic_sub_fetch(&m->refs, 1, __ATOMIC_ACQ_REL)) return;
    free(m->bytes), free(m->types), free(m->imports), free(m->funcs), free(m->globals), free(m->exports);
    free(m->elems), free(m->datas), free(m->elements), free(m->code), free(m);
}

// ---- Reading

typedef struct {
    const uint8_t *at, *end;
    const char *error; // the first problem; reading goes on with zeros
} Reader;

static void bad(Reader *r, const char *why) {
    if (!r->error) r->error = why;
    r->at = r->end;
}
static uint8_t byte(Reader *r) {
    if (r->at == r->end) return bad(r, "unexpected end"), 0;
    return *r->at++;
}
static uint64_t uleb(Reader *r, unsigned bits) {
    uint64_t value = 0;
    for (unsigned shift = 0; shift < bits; shift += 7) {
        uint8_t b = byte(r);
        if (bits - shift < 7 && (b & 0x7f) >> (bits - shift)) break;
        value |= (uint64_t)(b & 0x7f) << shift;
        if (!(b & 0x80)) return value;
    }
    bad(r, "integer too large");
    return 0;
}
static uint32_t u32(Reader *r) { return (uint32_t)uleb(r, 32); }
static int64_t sleb(Reader *r, unsigned bits) {
    uint64_t value = 0;
    for (unsigned shift = 0; shift < bits; shift += 7) {
        uint8_t b = byte(r);
        value |= (uint64_t)(b & 0x7f) << shift;
        if (b & 0x80) continue;
        if (shift + 7 < 64 && b & 0x40) value |= ~(uint64_t)0 << (shift + 7);
        if (bits == 32 && (int64_t)value != (int32_t)value) break;
        return (int64_t)value;
    }
    bad(r, "integer too large");
    return 0;
}
static uint8_t valtype(Reader *r) {
    uint8_t b = byte(r);
    if (b == 0x7f) return WASM_I32;
    if (b == 0x7e) return WASM_I64;
    bad(r, "unsupported value type");
    return 0;
}
// The number of things that follow, each of at least one byte.
static uint32_t count(Reader *r) {
    uint32_t n = u32(r);
    if (n > (size_t)(r->end - r->at)) return bad(r, "count too large"), 0;
    return n;
}
static void *table_of(Reader *r, uint32_t n, size_t size) {
    void *p = calloc(n ? n : 1, size);
    if (!p) bad(r, "out of memory");
    return p;
}
static wasm_name_t name(Reader *r) {
    uint32_t n = count(r);
    wasm_name_t out = {n, (char *)r->at};
    r->at += n;
    return out;
}
static wasm_limits_t limits(Reader *r) {
    uint8_t flags = byte(r);
    if (flags > 1) bad(r, "unsupported limits");
    wasm_limits_t out = {u32(r), UINT32_MAX};
    if (flags == 1) out.max = u32(r);
    return out;
}
static uint32_t globals_known(const wasmtime_module_t *m) { return m->global_imports + m->globals_len; }
static Global global_at(const wasmtime_module_t *m, uint32_t index) {
    if (index >= m->global_imports) return m->globals[index - m->global_imports];
    for (uint32_t i = 0; i < m->imports_len; i++) {
        const wasm_externtype_t *t = &m->imports[i].type;
        if (t->kind == WASM_EXTERN_GLOBAL && index-- == 0) return (Global){.type = t->type, .is_mutable = t->is_mutable};
    }
    return (Global){0};
}
static uint32_t type_of_func(const wasmtime_module_t *m, uint32_t index) {
    if (index >= m->func_imports) return m->funcs[index - m->func_imports].type;
    for (uint32_t i = 0; i < m->imports_len; i++)
        if (m->imports[i].type.kind == WASM_EXTERN_FUNC && index-- == 0) return m->imports[i].type.sig;
    return 0;
}

static Const constant(Reader *r, const wasmtime_module_t *m, uint8_t type) {
    Const c = {0, UINT32_MAX, type};
    uint8_t op = byte(r);
    if (op == 0x41 && type == WASM_I32) c.value = sleb(r, 32);
    else if (op == 0x42 && type == WASM_I64) c.value = sleb(r, 64);
    else if (op == 0x23) {
        c.global = u32(r);
        if (c.global >= globals_known(m) || global_at(m, c.global).type != type || global_at(m, c.global).is_mutable)
            bad(r, "invalid global in a constant");
    } else bad(r, "unsupported constant");
    if (byte(r) != 0x0b) bad(r, "unsupported constant");
    return c;
}

// ---- Compiling

// Operations on two numbers: name, code in the module, type of the operands, type of the result, value.
#define BINARY(X) \
    X(EQ, 0x46, 0, 0, A == B) X(NE, 0x47, 0, 0, A != B) \
    X(LT_S, 0x48, 0, 0, SA < SB) X(LT_U, 0x49, 0, 0, A < B) X(GT_S, 0x4a, 0, 0, SA > SB) X(GT_U, 0x4b, 0, 0, A > B) \
    X(LE_S, 0x4c, 0, 0, SA <= SB) X(LE_U, 0x4d, 0, 0, A <= B) X(GE_S, 0x4e, 0, 0, SA >= SB) X(GE_U, 0x4f, 0, 0, A >= B) \
    X(ADD, 0x6a, 0, 0, A + B) X(SUB, 0x6b, 0, 0, A - B) X(MUL, 0x6c, 0, 0, A * B) \
    X(AND, 0x71, 0, 0, A & B) X(OR, 0x72, 0, 0, A | B) X(XOR, 0x73, 0, 0, A ^ B) \
    X(SHL, 0x74, 0, 0, A << (B & 31)) X(SHR_S, 0x75, 0, 0, SA >> (B & 31)) X(SHR_U, 0x76, 0, 0, A >> (B & 31)) \
    X(ROTL, 0x77, 0, 0, A << (B & 31) | A >> (-B & 31)) X(ROTR, 0x78, 0, 0, A >> (B & 31) | A << (-B & 31)) \
    X(EQ64, 0x51, 1, 0, A == B) X(NE64, 0x52, 1, 0, A != B) \
    X(LT_S64, 0x53, 1, 0, SA < SB) X(LT_U64, 0x54, 1, 0, A < B) X(GT_S64, 0x55, 1, 0, SA > SB) X(GT_U64, 0x56, 1, 0, A > B) \
    X(LE_S64, 0x57, 1, 0, SA <= SB) X(LE_U64, 0x58, 1, 0, A <= B) X(GE_S64, 0x59, 1, 0, SA >= SB) X(GE_U64, 0x5a, 1, 0, A >= B) \
    X(ADD64, 0x7c, 1, 1, A + B) X(SUB64, 0x7d, 1, 1, A - B) X(MUL64, 0x7e, 1, 1, A * B) \
    X(AND64, 0x83, 1, 1, A & B) X(OR64, 0x84, 1, 1, A | B) X(XOR64, 0x85, 1, 1, A ^ B) \
    X(SHL64, 0x86, 1, 1, A << (B & 63)) X(SHR_S64, 0x87, 1, 1, SA >> (B & 63)) X(SHR_U64, 0x88, 1, 1, A >> (B & 63)) \
    X(ROTL64, 0x89, 1, 1, A << (B & 63) | A >> (-B & 63)) X(ROTR64, 0x8a, 1, 1, A >> (B & 63) | A << (-B & 63))
// Divisions, which can trap: whether they are signed, and whether they give the rest.
#define DIVIDE(X) \
    X(DIV_S, 0x6d, 0, 1, 0) X(DIV_U, 0x6e, 0, 0, 0) X(REM_S, 0x6f, 0, 1, 1) X(REM_U, 0x70, 0, 0, 1) \
    X(DIV_S64, 0x7f, 1, 1, 0) X(DIV_U64, 0x80, 1, 0, 0) X(REM_S64, 0x81, 1, 1, 1) X(REM_U64, 0x82, 1, 0, 1)
#define UNARY(X) \
    X(EQZ, 0x45, 0, 0, A == 0) X(EQZ64, 0x50, 1, 0, A == 0) \
    X(CLZ, 0x67, 0, 0, A ? __builtin_clz(A) : 32) X(CTZ, 0x68, 0, 0, A ? __builtin_ctz(A) : 32) X(POPCNT, 0x69, 0, 0, __builtin_popcount(A)) \
    X(CLZ64, 0x79, 1, 1, A ? __builtin_clzll(A) : 64) X(CTZ64, 0x7a, 1, 1, A ? __builtin_ctzll(A) : 64) \
    X(POPCNT64, 0x7b, 1, 1, __builtin_popcountll(A)) \
    X(WRAP, 0xa7, 1, 0, A) X(EXTEND_S, 0xac, 0, 1, (int64_t)SA) X(EXTEND_U, 0xad, 0, 1, A) \
    X(EXTEND8, 0xc0, 0, 0, (int8_t)A) X(EXTEND16, 0xc1, 0, 0, (int16_t)A) \
    X(EXTEND8_64, 0xc2, 1, 1, (int8_t)A) X(EXTEND16_64, 0xc3, 1, 1, (int16_t)A) X(EXTEND32_64, 0xc4, 1, 1, (int32_t)A)
// Type in memory, and that of the number.
#define LOADS(X) \
    X(LOAD, 0x28, uint32_t, 0) X(LOAD64, 0x29, uint64_t, 1) X(LOAD8_S, 0x2c, int8_t, 0) X(LOAD8_U, 0x2d, uint8_t, 0) \
    X(LOAD16_S, 0x2e, int16_t, 0) X(LOAD16_U, 0x2f, uint16_t, 0) X(LOAD8_S64, 0x30, int8_t, 1) X(LOAD8_U64, 0x31, uint8_t, 1) \
    X(LOAD16_S64, 0x32, int16_t, 1) X(LOAD16_U64, 0x33, uint16_t, 1) X(LOAD32_S64, 0x34, int32_t, 1) X(LOAD32_U64, 0x35, uint32_t, 1)
#define STORES(X) \
    X(STORE, 0x36, uint32_t, 0) X(STORE64, 0x37, uint64_t, 1) X(STORE8, 0x3a, uint8_t, 0) X(STORE16, 0x3b, uint16_t, 0) \
    X(STORE8_64, 0x3c, uint8_t, 1) X(STORE16_64, 0x3d, uint16_t, 1) X(STORE32_64, 0x3e, uint32_t, 1)

enum {
    // `BR` goes to `imm`. With `_MOVE` it first copies slot `a` to `dst`, for the result of a block.
    OP_UNREACHABLE, OP_LOOP, OP_BR, OP_BR_MOVE, OP_IF, OP_UNLESS, OP_IF_MOVE, OP_BR_TABLE, OP_RETURN,
    // Arguments and result are at `dst`.
    OP_CALL, OP_CALL_HOST, OP_CALL_INDIRECT,
    OP_MOVE, OP_CONST, OP_SELECT, OP_GLOBAL_GET, OP_GLOBAL_SET, OP_MEMORY_SIZE, OP_MEMORY_GROW, OP_MEMORY_COPY, OP_MEMORY_FILL,
#define X(name, code, t, r, value) OP_##name, OP_##name##_I,
    BINARY(X)
#undef X
#define X(name, ...) OP_##name,
    DIVIDE(X) UNARY(X) LOADS(X) STORES(X)
#undef X
};

// An operand. Reads of locals and constants are not copied until something needs them in their slot.
typedef struct {
    enum { SLOT, LOCAL, CONST } where;
    uint8_t type;
    uint32_t local;
    int64_t value;
} Operand;

typedef struct {
    uint32_t height;    // operands below it
    int64_t target;     // of a loop; otherwise -1, and `forward` has the jumps to its end
    int64_t forward;    // the last of a chain through `imm`
    int64_t otherwise;  // the jump of an `if` to its `else`, or -1
    uint8_t results, result;
    bool is_dead;       // nothing reaches this place
} Block;

typedef struct {
    Reader r;
    wasmtime_module_t *m;
    uint8_t *locals;
    uint32_t locals_len;
    Operand *stack;
    uint32_t height, highest;
    Block *blocks;
    uint32_t depth;
    size_t start;       // of this function in the code
    int64_t last;       // the instruction that made the top operand, when nothing can jump past it, or -1
} Compiler;

static size_t emit(Compiler *c, uint16_t op, uint32_t dst, uint32_t a, uint32_t b, int64_t imm) {
    wasmtime_module_t *m = c->m;
    if (m->code_len == m->code_room) {
        size_t room = m->code_room ? m->code_room * 2 : 4096;
        Ins *code = realloc(m->code, room * sizeof *code);
        if (!code) return bad(&c->r, "out of memory"), 0;
        m->code = code, m->code_room = room;
    }
    m->code[m->code_len] = (Ins){op, (uint16_t)dst, (uint16_t)a, (uint16_t)b, imm};
    c->last = -1;
    return m->code_len++;
}
static uint32_t slot(const Compiler *c, uint32_t at) { return c->locals_len + at; }

static void push(Compiler *c, Operand o) {
    if (c->height == MAX_HEIGHT) return bad(&c->r, "too many operands");
    c->stack[c->height++] = o;
    if (c->height > c->highest) c->highest = c->height;
}
static void push_slot(Compiler *c, uint8_t type) { push(c, (Operand){.where = SLOT, .type = type}); }

// Takes the top operand, which has to be of the type. It stays valid at its place in `stack` until
// something is pushed there.
static bool pop(Compiler *c, uint8_t type) {
    if (c->height <= c->blocks[c->depth].height) return bad(&c->r, "missing operand"), false;
    if (c->stack[--c->height].type != type) return bad(&c->r, "operand of another type"), false;
    return true;
}
// Has the operand at this place in its slot.
static void settle(Compiler *c, uint32_t at) {
    Operand *o = &c->stack[at];
    if (o->where == LOCAL) emit(c, OP_MOVE, slot(c, at), o->local, 0, 0);
    if (o->where == CONST) emit(c, OP_CONST, slot(c, at), 0, 0, o->value);
    o->where = SLOT;
}
static void settle_all(Compiler *c) { for (uint32_t i = 0; i < c->height; i++) settle(c, i); }
// The slot to read the operand from.
static uint32_t reg(Compiler *c, uint32_t at) {
    if (c->stack[at].where == LOCAL) return c->stack[at].local;
    settle(c, at);
    return slot(c, at);
}

static void jump(Compiler *c, uint32_t up, uint16_t op, uint16_t moving, uint32_t condition) {
    Block *to = &c->blocks[c->depth - up];
    uint32_t results = to->target < 0 ? to->results : 0, a = 0, dst = 0;
    if (results) {
        a = reg(c, c->height - 1), dst = slot(c, to->height);
        if (a == dst) results = 0;
    }
    size_t at = emit(c, results ? moving : op, dst, a, condition, to->target < 0 ? to->forward : to->target);
    if (to->target < 0) to->forward = (int64_t)at;
}
// Checks the operands for a jump that goes `up` blocks, and leaves them.
static bool jumps(Compiler *c, uint32_t up) {
    if (up > c->depth) return bad(&c->r, "unknown label"), false;
    Block *to = &c->blocks[c->depth - up];
    if (to->target >= 0 || !to->results) return true;
    if (!pop(c, to->result)) return false;
    c->height++;
    return true;
}
static void dead(Compiler *c) {
    Block *b = &c->blocks[c->depth];
    b->is_dead = true;
    c->height = b->height;
}
static void enter(Compiler *c, bool is_loop, int64_t otherwise, uint8_t results, uint8_t result) {
    if (++c->depth == MAX_NESTING) {
        c->depth--;
        return bad(&c->r, "blocks nested too deeply");
    }
    int64_t target = -1;
    if (is_loop) target = (int64_t)emit(c, OP_LOOP, 0, 0, 0, 0);
    c->blocks[c->depth] = (Block){c->height, target, -1, otherwise, results, result, false};
    c->last = -1;
}
// Ends the code of a block, or of its `if` part: has the result in its place.
static void finish(Compiler *c) {
    Block *b = &c->blocks[c->depth];
    if (b->is_dead) return;
    if (b->results) {
        if (!pop(c, b->result)) return;
        settle(c, c->height);
    }
    if (c->height != b->height) bad(&c->r, "operands left over");
}
static void land(Compiler *c, int64_t chain, int64_t to) {
    while (chain >= 0) {
        int64_t next = c->m->code[chain].imm;
        c->m->code[chain].imm = to;
        chain = next;
    }
}
static void block_type(Reader *r, uint8_t *results, uint8_t *result) {
    uint8_t b = byte(r);
    *results = b != 0x40, *result = b == 0x7e ? WASM_I64 : WASM_I32;
    if (b != 0x40 && b != 0x7f && b != 0x7e) bad(r, "unsupported block type");
}
static void zero_byte(Reader *r) { if (byte(r)) bad(r, "unsupported memory or table"); }

static const char *const UNSUPPORTED = "unsupported instruction";

// Goes past the code after a jump, up to what ends the block. No step can reach it.
static uint8_t skip_dead(Compiler *c) {
    Reader *r = &c->r;
    uint32_t inner = 0;
    while (!r->error) {
        uint8_t op = byte(r), ignore;
        switch (op) {
            case 0x02: case 0x03: case 0x04: block_type(r, &ignore, &ignore), inner++; break;
            case 0x05: if (!inner) return op; break;
            case 0x0b: if (!inner--) return op; break;
            case 0x00: case 0x01: case 0x0f: case 0x1a: case 0x1b: break;
            case 0x0c: case 0x0d: case 0x10: case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: u32(r); break;
            case 0x0e: for (uint32_t n = count(r), i = 0; i <= n && !r->error; i++) u32(r); break;
            case 0x11: u32(r), zero_byte(r); break;
            case 0x3f: case 0x40: zero_byte(r); break;
            case 0x41: sleb(r, 32); break;
            case 0x42: sleb(r, 64); break;
            case 0xfc: {
                uint32_t which = u32(r);
                if (which == 10) zero_byte(r), zero_byte(r);
                else if (which == 11) zero_byte(r);
                else bad(r, UNSUPPORTED);
                break;
            }
#define X(name, code, ...) case code:
            LOADS(X) STORES(X) u32(r), u32(r); break;
            BINARY(X) DIVIDE(X) UNARY(X) break;
#undef X
            default: bad(r, UNSUPPORTED);
        }
    }
    return 0x0b;
}

static void binary(Compiler *c, uint8_t type, uint8_t result, uint16_t op, bool has_immediate) {
    if (!pop(c, type) || !pop(c, type)) return;
    uint32_t a = reg(c, c->height);
    Operand *b = &c->stack[c->height + 1];
    if (has_immediate && b->where == CONST) emit(c, op + 1, slot(c, c->height), a, 0, b->value);
    else {
        uint32_t second = reg(c, c->height + 1);
        emit(c, op, slot(c, c->height), a, second, 0);
    }
    push_slot(c, result);
    c->last = (int64_t)c->m->code_len - 1;
}
static uint32_t memory_offset(Compiler *c, unsigned size) {
    uint32_t align = u32(&c->r);
    if (!c->m->memory_imports) bad(&c->r, "no memory");
    if (align > 3 || (1u << align) > size) bad(&c->r, "invalid alignment");
    return u32(&c->r);
}

static void set_local(Compiler *c, bool keeps) {
    uint32_t x = u32(&c->r);
    if (x >= c->locals_len) return bad(&c->r, "unknown local");
    if (!pop(c, c->locals[x])) return;
    int64_t made = c->last;
    Operand *o = &c->stack[c->height];
    for (uint32_t i = 0; i < c->height; i++) if (c->stack[i].where == LOCAL && c->stack[i].local == x) settle(c, i), made = -1;
    // The instruction before made the value, and can put it into the local itself.
    if (o->where == SLOT && made >= 0) c->m->code[made].dst = (uint16_t)x;
    else if (o->where == CONST) emit(c, OP_CONST, x, 0, 0, o->value);
    else if (o->where != LOCAL || o->local != x) emit(c, OP_MOVE, x, reg(c, c->height), 0, 0);
    c->last = -1;
    if (keeps) push(c, (Operand){.where = LOCAL, .type = c->locals[x], .local = x});
}

static void call(Compiler *c, Sig sig, uint16_t op, uint32_t a, int64_t imm) {
    uint32_t params = sig_params(sig);
    for (uint32_t i = params; i-- > 0;) if (!pop(c, sig_param(sig, i))) return;
    for (uint32_t i = 0; i < params; i++) settle(c, c->height + i);
    emit(c, op, slot(c, c->height), a, 0, imm);
    if (sig_results(sig)) push_slot(c, sig_result(sig));
}

static void compile(Compiler *c, Code *f) {
    Reader *r = &c->r;
    wasmtime_module_t *m = c->m;
    Sig sig = m->types[f->type];
    c->locals_len = sig_params(sig);
    for (uint32_t i = 0; i < c->locals_len; i++) c->locals[i] = sig_param(sig, i);
    for (uint32_t groups = count(r); groups-- > 0;) {
        uint32_t n = u32(r);
        uint8_t type = valtype(r);
        if (n > MAX_LOCALS - c->locals_len) return bad(r, "too many locals");
        memset(c->locals + c->locals_len, type, n);
        c->locals_len += n;
    }
    c->height = c->highest = c->depth = 0;
    c->start = m->code_len, c->last = -1;
    c->blocks[0] = (Block){0, -1, -1, -1, sig_results(sig), sig_result(sig), false};

    for (;;) {
        if (r->error) return;
        uint8_t op = c->blocks[c->depth].is_dead ? skip_dead(c) : byte(r);
        if (r->error) return;
        uint8_t results = 0, result = 0;
        switch (op) {
            case 0x00: emit(c, OP_UNREACHABLE, 0, 0, 0, 0), dead(c); break;
            case 0x01: break;
            case 0x02: case 0x03:
                block_type(r, &results, &result);
                settle_all(c);
                enter(c, op == 0x03, -1, results, result);
                break;
            case 0x04: {
                block_type(r, &results, &result);
                if (!pop(c, WASM_I32)) return;
                uint32_t condition = reg(c, c->height);
                settle_all(c);
                size_t at = emit(c, OP_UNLESS, 0, 0, condition, -1);
                enter(c, false, (int64_t)at, results, result);
                break;
            }
            case 0x05: {
                Block *b = &c->blocks[c->depth];
                if (b->otherwise < 0) return bad(r, "else without if");
                finish(c);
                if (!b->is_dead) b->forward = (int64_t)emit(c, OP_BR, 0, 0, 0, b->forward);
                land(c, b->otherwise, (int64_t)m->code_len);
                b->otherwise = -1, b->is_dead = false;
                c->height = b->height, c->last = -1;
                break;
            }
            case 0x0b: {
                Block *b = &c->blocks[c->depth];
                finish(c);
                if (b->otherwise >= 0) {
                    if (b->results) return bad(r, "if with a result needs else");
                    land(c, b->otherwise, (int64_t)m->code_len);
                }
                bool is_reached = !b->is_dead || b->forward >= 0 || b->otherwise >= 0;
                land(c, b->forward, (int64_t)m->code_len);
                c->height = b->height, c->last = -1;
                if (c->depth == 0) {
                    if (b->results) push_slot(c, b->result);
                    emit(c, OP_RETURN, b->results, slot(c, 0), 0, 0);
                    f->locals = c->locals_len;
                    // One more, for the result of a call without arguments.
                    f->slots = c->locals_len + c->highest + 1;
                    f->code = (uint32_t)c->start, f->len = (uint32_t)(m->code_len - c->start);
                    if (r->at != r->end) bad(r, "code after the end");
                    if (m->code_len > INT32_MAX) bad(r, "too much code");
                    return;
                }
                c->depth--;
                if (b->results) push_slot(c, b->result);
                if (!is_reached) dead(c);
                break;
            }
            case 0x0c: {
                uint32_t up = u32(r);
                if (!jumps(c, up)) return;
                jump(c, up, OP_BR, OP_BR_MOVE, 0);
                dead(c);
                break;
            }
            case 0x0d: {
                uint32_t up = u32(r);
                if (!pop(c, WASM_I32)) return;
                uint32_t condition = reg(c, c->height);
                if (!jumps(c, up)) return;
                jump(c, up, OP_IF, OP_IF_MOVE, condition);
                break;
            }
            case 0x0e: {
                uint32_t n = count(r);
                if (!pop(c, WASM_I32)) return;
                uint32_t condition = reg(c, c->height);
                if (c->height) settle(c, c->height - 1); // before the table, which has to be in one piece
                emit(c, OP_BR_TABLE, 0, 0, condition, n);
                for (uint32_t i = 0; i <= n; i++) {
                    uint32_t up = u32(r);
                    if (r->error || !jumps(c, up)) return;
                    jump(c, up, OP_BR, OP_BR_MOVE, 0);
                }
                dead(c);
                break;
            }
            case 0x0f: {
                Block *b = &c->blocks[0];
                uint32_t a = 0;
                if (b->results) {
                    if (!pop(c, b->result)) return;
                    a = reg(c, c->height);
                }
                emit(c, OP_RETURN, b->results, a, 0, 0);
                dead(c);
                break;
            }
            case 0x10: {
                uint32_t which = u32(r);
                if (which >= m->func_imports + m->funcs_len) return bad(r, "unknown function");
                call(c, m->types[type_of_func(m, which)], which < m->func_imports ? OP_CALL_HOST : OP_CALL, 0, which);
                break;
            }
            case 0x11: {
                uint32_t type = u32(r);
                zero_byte(r);
                if (type >= m->types_len || !m->table_imports) return bad(r, "unknown type or table");
                if (!pop(c, WASM_I32)) return;
                uint32_t which = reg(c, c->height);
                call(c, m->types[type], OP_CALL_INDIRECT, which, type);
                break;
            }
            case 0x1a:
                if (c->height <= c->blocks[c->depth].height) return bad(r, "missing operand");
                c->height--, c->last = -1;
                break;
            case 0x1b: {
                if (!pop(c, WASM_I32)) return;
                if (c->height < 2) return bad(r, "missing operand");
                uint8_t type = c->stack[c->height - 1].type;
                if (!pop(c, type) || !pop(c, type)) return;
                uint32_t a = reg(c, c->height), b = reg(c, c->height + 1), condition = reg(c, c->height + 2);
                emit(c, OP_SELECT, slot(c, c->height), a, b, condition);
                push_slot(c, type);
                c->last = (int64_t)m->code_len - 1;
                break;
            }
            case 0x20: {
                uint32_t x = u32(r);
                if (x >= c->locals_len) return bad(r, "unknown local");
                push(c, (Operand){.where = LOCAL, .type = c->locals[x], .local = x});
                c->last = -1;
                break;
            }
            case 0x21: case 0x22: set_local(c, op == 0x22); break;
            case 0x23: case 0x24: {
                uint32_t which = u32(r);
                if (which >= globals_known(m)) return bad(r, "unknown global");
                Global g = global_at(m, which);
                if (op == 0x23) {
                    emit(c, OP_GLOBAL_GET, slot(c, c->height), 0, 0, which);
                    push_slot(c, g.type);
                    c->last = (int64_t)m->code_len - 1;
                } else {
                    if (!g.is_mutable) return bad(r, "the global is constant");
                    if (!pop(c, g.type)) return;
                    uint32_t a = reg(c, c->height);
                    emit(c, OP_GLOBAL_SET, 0, a, 0, which);
                }
                break;
            }
#define X(name, code, memory, type) case code: { \
                uint32_t offset = memory_offset(c, sizeof(memory)); \
                if (!pop(c, WASM_I32)) return; \
                uint32_t a = reg(c, c->height); \
                emit(c, OP_##name, slot(c, c->height), a, 0, offset); \
                push_slot(c, type); \
                c->last = (int64_t)m->code_len - 1; \
                break; \
            }
            LOADS(X)
#undef X
#define X(name, code, memory, type) case code: { \
                uint32_t offset = memory_offset(c, sizeof(memory)); \
                if (!pop(c, type) || !pop(c, WASM_I32)) return; \
                uint32_t a = reg(c, c->height), b = reg(c, c->height + 1); \
                emit(c, OP_##name, 0, a, b, offset); \
                break; \
            }
            STORES(X)
#undef X
            case 0x3f: case 0x40:
                zero_byte(r);
                if (!m->memory_imports) return bad(r, "no memory");
                if (op == 0x3f) emit(c, OP_MEMORY_SIZE, slot(c, c->height), 0, 0, 0);
                else {
                    if (!pop(c, WASM_I32)) return;
                    uint32_t a = reg(c, c->height);
                    emit(c, OP_MEMORY_GROW, slot(c, c->height), a, 0, 0);
                }
                push_slot(c, WASM_I32);
                break;
            case 0x41: push(c, (Operand){.where = CONST, .type = WASM_I32, .value = (uint32_t)sleb(r, 32)}), c->last = -1; break;
            case 0x42: push(c, (Operand){.where = CONST, .type = WASM_I64, .value = sleb(r, 64)}), c->last = -1; break;
#define X(name, code, type, result, value) case code: binary(c, type, result, OP_##name, true); break;
            BINARY(X)
#undef X
#define X(name, code, type, is_signed, rest) case code: binary(c, type, type, OP_##name, false); break;
            DIVIDE(X)
#undef X
#define X(name, code, type, result, value) case code: { \
                if (!pop(c, type)) return; \
                uint32_t a = reg(c, c->height); \
                emit(c, OP_##name, slot(c, c->height), a, 0, 0); \
                push_slot(c, result); \
                c->last = (int64_t)m->code_len - 1; \
                break; \
            }
            UNARY(X)
#undef X
            case 0xfc: {
                uint32_t which = u32(r);
                if (which != 10 && which != 11) return bad(r, UNSUPPORTED);
                zero_byte(r);
                if (which == 10) zero_byte(r);
                if (!m->memory_imports) return bad(r, "no memory");
                if (!pop(c, WASM_I32) || !pop(c, WASM_I32) || !pop(c, WASM_I32)) return;
                uint32_t dst = reg(c, c->height), a = reg(c, c->height + 1), n = reg(c, c->height + 2);
                emit(c, which == 10 ? OP_MEMORY_COPY : OP_MEMORY_FILL, dst, a, n, 0);
                break;
            }
            default: return bad(r, UNSUPPORTED);
        }
    }
}

// ---- Sections

static void read_types(Reader *r, wasmtime_module_t *m) {
    m->types_len = count(r);
    m->types = table_of(r, m->types_len, sizeof *m->types);
    for (uint32_t i = 0; i < m->types_len && !r->error; i++) {
        if (byte(r) != 0x60) return bad(r, "not a function type");
        uint32_t params = count(r);
        if (params > MAX_PARAMS) return bad(r, "too many parameters");
        Sig sig = 1;
        for (uint32_t p = 0; p < params; p++) sig = sig << 1 | valtype(r);
        uint32_t results = u32(r);
        if (results > 1) return bad(r, "more than one result");
        sig = sig << 1 | results;
        m->types[i] = sig << 1 | (results ? valtype(r) : 0);
    }
}

static void read_table_type(Reader *r, wasm_externtype_t *t) {
    if (byte(r) != 0x70) bad(r, "unsupported table");
    t->memory.limits = limits(r);
}

static void read_imports(Reader *r, wasmtime_module_t *m) {
    m->imports_len = count(r);
    m->imports = table_of(r, m->imports_len, sizeof *m->imports);
    for (uint32_t i = 0; i < m->imports_len && !r->error; i++) {
        name(r);
        wasm_importtype_t *import = &m->imports[i];
        import->name = name(r);
        wasm_externtype_t *t = &import->type;
        switch (byte(r)) {
            case 0:
                t->kind = WASM_EXTERN_FUNC, t->sig = u32(r), m->func_imports++;
                if (t->sig >= m->types_len) bad(r, "unknown type");
                break;
            case 1: t->kind = WASM_EXTERN_TABLE, read_table_type(r, t), m->table_imports++; break;
            case 2: t->kind = WASM_EXTERN_MEMORY, t->memory.limits = limits(r), m->memory_imports++; break;
            case 3:
                t->kind = WASM_EXTERN_GLOBAL, t->type = valtype(r), t->is_mutable = byte(r), m->global_imports++;
                if (t->is_mutable > 1) bad(r, "invalid global");
                break;
            default: bad(r, "unsupported import");
        }
    }
    if (m->table_imports > 1 || m->memory_imports > 1) bad(r, "more than one memory or table");
}

static void read_exports(Reader *r, wasmtime_module_t *m) {
    m->exports_len = count(r);
    m->exports = table_of(r, m->exports_len, sizeof *m->exports);
    for (uint32_t i = 0; i < m->exports_len && !r->error; i++) {
        wasm_exporttype_t *e = &m->exports[i];
        e->name = name(r);
        static const uint8_t kinds[] = {WASM_EXTERN_FUNC, WASM_EXTERN_TABLE, WASM_EXTERN_MEMORY, WASM_EXTERN_GLOBAL};
        uint8_t kind = byte(r);
        if (kind > 3) return bad(r, "unsupported export");
        e->kind = kinds[kind], e->index = u32(r);
        uint32_t known[] = {m->func_imports + m->funcs_len, m->table_imports, m->memory_imports, globals_known(m)};
        if (e->index >= known[kind]) bad(r, "unknown export");
    }
}

static void read_elements(Reader *r, wasmtime_module_t *m) {
    m->elems_len = count(r);
    m->elems = table_of(r, m->elems_len, sizeof *m->elems);
    m->elements_room = (uint32_t)(r->end - r->at);
    m->elements = table_of(r, m->elements_room, sizeof *m->elements);
    for (uint32_t i = 0; i < m->elems_len && !r->error; i++) {
        if (u32(r) || !m->table_imports) return bad(r, "unsupported element segment");
        Segment *s = &m->elems[i];
        s->offset = constant(r, m, WASM_I32);
        s->start = m->elements_len, s->len = count(r);
        for (uint32_t k = 0; k < s->len; k++) {
            uint32_t which = u32(r);
            if (which >= m->func_imports + m->funcs_len) bad(r, "unknown function");
            m->elements[m->elements_len++] = which;
        }
    }
}

static void read_data(Reader *r, wasmtime_module_t *m) {
    m->datas_len = count(r);
    m->datas = table_of(r, m->datas_len, sizeof *m->datas);
    for (uint32_t i = 0; i < m->datas_len && !r->error; i++) {
        if (u32(r) || !m->memory_imports) return bad(r, "unsupported data segment");
        Segment *s = &m->datas[i];
        s->offset = constant(r, m, WASM_I32);
        s->len = count(r);
        s->start = (uint32_t)(r->at - m->bytes);
        r->at += s->len;
    }
}

static void read_code(Reader *r, wasmtime_module_t *m) {
    if (count(r) != m->funcs_len) return bad(r, "functions without code");
    Compiler c = {.m = m, .locals = malloc(MAX_LOCALS), .stack = malloc(MAX_HEIGHT * sizeof(Operand)),
                  .blocks = malloc(MAX_NESTING * sizeof(Block))};
    if (!c.locals || !c.stack || !c.blocks) bad(r, "out of memory");
    for (uint32_t i = 0; i < m->funcs_len && !r->error; i++) {
        uint32_t len = count(r);
        c.r = (Reader){r->at, r->at + len, r->error};
        compile(&c, &m->funcs[i]);
        r->at += len;
        if (c.r.error) bad(r, c.r.error);
    }
    free(c.locals), free(c.stack), free(c.blocks);
}

static void read_module(Reader *r, wasmtime_module_t *m) {
    static const uint8_t head[8] = {0, 'a', 's', 'm', 1, 0, 0, 0};
    if (r->end - r->at < 8 || memcmp(r->at, head, 8)) return bad(r, "not a WebAssembly module");
    r->at += 8;
    // The order in which sections come; that of the data count is before the code.
    static const uint8_t order[13] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 10};
    uint8_t before = 0;
    bool has_code = false;
    while (r->at < r->end && !r->error) {
        uint8_t id = byte(r);
        uint32_t len = count(r);
        if (r->error) return;
        Reader s = {r->at, r->at + len, NULL};
        r->at += len;
        if (id == 0) continue;
        if (id > 12 || order[id] <= before) return bad(r, "unknown or misplaced section");
        before = order[id];
        switch (id) {
            case 1: read_types(&s, m); break;
            case 2: read_imports(&s, m); break;
            case 3: {
                m->funcs_len = count(&s);
                m->funcs = table_of(&s, m->funcs_len, sizeof *m->funcs);
                for (uint32_t i = 0; i < m->funcs_len && !s.error; i++)
                    if ((m->funcs[i].type = u32(&s)) >= m->types_len) bad(&s, "unknown type");
                break;
            }
            case 6: {
                uint32_t n = count(&s);
                m->globals = table_of(&s, n, sizeof *m->globals);
                for (uint32_t i = 0; i < n && !s.error; i++) {
                    uint8_t type = valtype(&s), is_mutable = byte(&s);
                    if (is_mutable > 1) bad(&s, "invalid global");
                    Const init = constant(&s, m, type);
                    m->globals[m->globals_len++] = (Global){type, is_mutable, init};
                }
                break;
            }
            case 7: read_exports(&s, m); break;
            case 8:
                m->start = u32(&s);
                if (m->start >= m->func_imports + m->funcs_len || m->types[type_of_func(m, m->start)] >> 1 != 2)
                    bad(&s, "invalid start function");
                break;
            case 9: read_elements(&s, m); break;
            case 10: read_code(&s, m), has_code = true; break;
            case 11: read_data(&s, m); break;
            case 12: u32(&s); break;
            default: bad(&s, "a module with its own memory or table");
        }
        if (!s.error && s.at != s.end) bad(&s, "section too long");
        if (s.error) return bad(r, s.error);
    }
    if (m->funcs_len && !has_code) bad(r, "functions without code");
}

wasmtime_error_t *wasmtime_module_new(wasm_engine_t *engine, const uint8_t *wasm, size_t len, wasmtime_module_t **out) {
    (void)engine;
    wasmtime_module_t *m = calloc(1, sizeof *m);
    if (!m) return (wasmtime_error_t *)&ERROR_MEMORY;
    m->refs = 1, m->start = UINT32_MAX;
    m->bytes = len <= UINT32_MAX ? malloc(len ? len : 1) : NULL;
    if (!m->bytes) return wasmtime_module_delete(m), (wasmtime_error_t *)&ERROR_MEMORY;
    memcpy(m->bytes, wasm, len);
    Reader r = {m->bytes, m->bytes + len, NULL};
    read_module(&r, m);
    if (r.error) {
        wasmtime_module_delete(m);
        // One for each thread is enough: the caller asks for the text at once.
        static _Thread_local wasmtime_error_t error;
        error = (wasmtime_error_t){strlen(r.error), r.error};
        return &error;
    }
    Ins *code = realloc(m->code, (m->code_len ? m->code_len : 1) * sizeof *code);
    if (code) m->code = code;
    *out = m;
    return NULL;
}

void wasmtime_module_imports(const wasmtime_module_t *m, wasm_importtype_vec_t *out) {
    out->data = need(malloc((m->imports_len + 1) * sizeof *out->data));
    out->size = m->imports_len;
    for (uint32_t i = 0; i < m->imports_len; i++) out->data[i] = &m->imports[i];
}
void wasmtime_module_exports(const wasmtime_module_t *m, wasm_exporttype_vec_t *out) {
    out->data = need(malloc((m->exports_len + 1) * sizeof *out->data));
    out->size = m->exports_len;
    for (uint32_t i = 0; i < m->exports_len; i++) out->data[i] = &m->exports[i];
}
void wasm_importtype_vec_delete(wasm_importtype_vec_t *types) { free(types->data), types->data = NULL, types->size = 0; }
void wasm_exporttype_vec_delete(wasm_exporttype_vec_t *types) { free(types->data), types->data = NULL, types->size = 0; }
const wasm_name_t *wasm_importtype_name(const wasm_importtype_t *type) { return &type->name; }
const wasm_externtype_t *wasm_importtype_type(const wasm_importtype_t *type) { return &type->type; }
const wasm_name_t *wasm_exporttype_name(const wasm_exporttype_t *type) { return &type->name; }
const wasm_memorytype_t *wasm_externtype_as_memorytype_const(const wasm_externtype_t *type) {
    return type->kind == WASM_EXTERN_MEMORY ? &type->memory : NULL;
}

// ---- Stores

typedef struct {
    const Ins *back;
    uint64_t *slots;
    struct omb_instance *instance;
} Frame;

// What a store made for its user, to free at the end.
typedef struct Owned {
    struct Owned *next;
    enum { FUNC, GLOBAL, TABLE, MEMORY } kind;
    union {
        struct omb_func func;
        struct omb_global global;
        struct omb_table table;
        struct omb_memory memory;
    } of;
} Owned;

struct wasmtime_context {
    Owned *owned;
    struct omb_instance *instances;
    uint64_t *stack;
    Frame *frames;
};
struct wasmtime_store { wasmtime_context_t context; };
struct wasmtime_caller { wasmtime_context_t *context; };
struct wasm_engine_t { char unused; };

// Engines have no state.
static wasm_engine_t ENGINE;
wasm_engine_t *wasm_engine_new(void) { return &ENGINE; }
wasm_engine_t *wasmtime_engine_clone(wasm_engine_t *engine) { return engine; }
void wasm_engine_delete(wasm_engine_t *engine) { (void)engine; }

wasmtime_store_t *wasmtime_store_new(wasm_engine_t *engine, void *data, void (*finalizer)(void *)) {
    (void)engine, (void)data, (void)finalizer;
    wasmtime_store_t *store = need(calloc(1, sizeof *store));
    store->context.stack = need(malloc(STACK_SLOTS * sizeof(uint64_t)));
    store->context.frames = need(malloc(MAX_CALLS * sizeof(Frame)));
    return store;
}
wasmtime_context_t *wasmtime_store_context(wasmtime_store_t *store) { return &store->context; }
wasmtime_context_t *wasmtime_caller_context(wasmtime_caller_t *caller) { return caller->context; }

static void free_instance(struct omb_instance *i) {
    wasmtime_module_delete(i->module);
    free(i->funcs), free(i->globals), free(i->own_funcs), free(i->own_globals), free(i);
}
void wasmtime_store_delete(wasmtime_store_t *store) {
    for (struct omb_instance *i = store->context.instances, *next; i; i = next) next = i->next, free_instance(i);
    for (Owned *o = store->context.owned, *next; o; o = next) {
        next = o->next;
        if (o->kind == TABLE) free(o->of.table.entries);
        if (o->kind == MEMORY) munmap(o->of.memory.data, (size_t)o->of.memory.max * PAGE);
        free(o);
    }
    free(store->context.stack), free(store->context.frames), free(store);
}
static Owned *own(wasmtime_context_t *context, int kind) {
    Owned *o = need(calloc(1, sizeof *o));
    o->kind = kind, o->next = context->owned;
    context->owned = o;
    return o;
}

void wasmtime_func_new_unchecked(
    wasmtime_context_t *context, const wasm_functype_t *type, wasmtime_func_unchecked_callback_t callback, void *env,
    void (*finalizer)(void *), wasmtime_func_t *out) {
    (void)finalizer;
    struct omb_func *f = &own(context, FUNC)->of.func;
    *f = (struct omb_func){.sig = type->sig, .callback = callback, .env = env};
    *out = (wasmtime_func_t){1, f};
}
wasmtime_error_t *wasmtime_global_new(
    wasmtime_context_t *context, const wasm_globaltype_t *type, const wasmtime_val_t *value, wasmtime_global_t *out) {
    struct omb_global *g = &own(context, GLOBAL)->of.global;
    *g = (struct omb_global){(uint32_t)value->of.i32, type->type, type->is_mutable};
    out->global = g;
    return NULL;
}

// The whole memory is reserved from the start, because `wasm_store.c` holds addresses in it over calls
// that can make it grow.
wasmtime_error_t *wasmtime_memory_new(wasmtime_context_t *context, const wasm_memorytype_t *type, wasmtime_memory_t *out) {
    uint32_t max = type->limits.max < MAX_PAGES ? type->limits.max : MAX_PAGES;
    if (type->limits.min > max || !max) return (wasmtime_error_t *)&ERROR_LIMIT;
    void *data = mmap(NULL, (size_t)max * PAGE, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    if (data == MAP_FAILED) return (wasmtime_error_t *)&ERROR_MEMORY;
    struct omb_memory *m = &own(context, MEMORY)->of.memory;
    *m = (struct omb_memory){data, 0, max};
    out->memory = m;
    return wasmtime_memory_grow(context, out, type->limits.min, &(uint64_t){0});
}
static bool grow_memory(struct omb_memory *m, uint64_t pages) {
    if (pages > m->max - m->pages) return false;
    if (pages && mprotect(m->data + (size_t)m->pages * PAGE, (size_t)pages * PAGE, PROT_READ | PROT_WRITE)) return false;
    m->pages += (uint32_t)pages;
    return true;
}
wasmtime_error_t *wasmtime_memory_grow(
    wasmtime_context_t *context, const wasmtime_memory_t *memory, uint64_t pages, uint64_t *previous) {
    (void)context;
    *previous = memory->memory->pages;
    return grow_memory(memory->memory, pages) ? NULL : (wasmtime_error_t *)&ERROR_LIMIT;
}
uint8_t *wasmtime_memory_data(const wasmtime_context_t *context, const wasmtime_memory_t *memory) {
    (void)context;
    return memory->memory->data;
}
size_t wasmtime_memory_data_size(const wasmtime_context_t *context, const wasmtime_memory_t *memory) {
    (void)context;
    return (size_t)memory->memory->pages * PAGE;
}

wasmtime_error_t *wasmtime_table_new(
    wasmtime_context_t *context, const wasm_tabletype_t *type, const wasmtime_val_t *init, wasmtime_table_t *out) {
    struct omb_table *t = &own(context, TABLE)->of.table;
    t->max = type->limits.max < MAX_TABLE ? type->limits.max : MAX_TABLE;
    out->table = t;
    return wasmtime_table_grow(context, out, type->limits.min, init, &(uint64_t){0});
}
wasmtime_error_t *wasmtime_table_grow(
    wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t n, const wasmtime_val_t *init, uint64_t *previous) {
    (void)context;
    struct omb_table *t = table->table;
    *previous = t->len;
    if (n > t->max - t->len) return (wasmtime_error_t *)&ERROR_LIMIT;
    uint32_t len = t->len + (uint32_t)n;
    if (len > t->room) {
        struct omb_func **entries = realloc(t->entries, len * sizeof *entries);
        if (!entries) return (wasmtime_error_t *)&ERROR_MEMORY;
        t->entries = entries, t->room = len;
    }
    while (t->len < len) t->entries[t->len++] = init->of.funcref.store_id ? init->of.funcref.func : NULL;
    return NULL;
}
// Always gives something, since `wasm_store.c` does not look: outside the table, that is no function.
bool wasmtime_table_get(wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t index, wasmtime_val_t *out) {
    (void)context;
    struct omb_func *f = index < table->table->len ? table->table->entries[index] : NULL;
    out->kind = WASMTIME_FUNCREF;
    out->of.funcref = (wasmtime_func_t){f != NULL, f};
    return true;
}
wasmtime_error_t *wasmtime_table_set(
    wasmtime_context_t *context, const wasmtime_table_t *table, uint64_t index, const wasmtime_val_t *value) {
    (void)context;
    if (index >= table->table->len) return (wasmtime_error_t *)&ERROR_LIMIT;
    table->table->entries[index] = value->of.funcref.func;
    return NULL;
}

// ---- Running

#define FAIL(why) return (wasm_trap_t *)&(why)

// Runs `f` with its arguments at the start of the stack, and leaves the result there.
static wasm_trap_t *run(wasmtime_context_t *context, struct omb_func *f) {
    static const void *const labels[] = {
        &&L_UNREACHABLE, &&L_LOOP, &&L_BR, &&L_BR_MOVE, &&L_IF, &&L_UNLESS, &&L_IF_MOVE, &&L_BR_TABLE, &&L_RETURN,
        &&L_CALL, &&L_CALL_HOST, &&L_CALL_INDIRECT,
        &&L_MOVE, &&L_CONST, &&L_SELECT, &&L_GLOBAL_GET, &&L_GLOBAL_SET, &&L_MEMORY_SIZE, &&L_MEMORY_GROW, &&L_MEMORY_COPY, &&L_MEMORY_FILL,
#define X(name, code, t, r, value) &&L_##name, &&L_##name##_I,
        BINARY(X)
#undef X
#define X(name, ...) &&L_##name,
        DIVIDE(X) UNARY(X) LOADS(X) STORES(X)
#undef X
    };
    uint64_t *const end = context->stack + STACK_SLOTS;
    uint64_t *s = context->stack; // the slots of the active function
    uint32_t fuel = FUEL, depth = 0;
    struct omb_instance *in = NULL;
    const Ins *i = NULL, *code = NULL;
    uint8_t *memory = NULL;
    uint64_t size = 0;

#define NEXT goto *labels[i->op]
#define STEP do { i++; NEXT; } while (0)
#define U32(n) ((uint32_t)s[n])
// A step for each 64 bytes, so that a loop of large copies ends in time too.
#define PAY(bytes) do { uint32_t cost = (uint32_t)((bytes) >> 6); if (cost > fuel) FAIL(TRAP_FUEL); fuel -= cost; } while (0)

    goto call;

    // Calls `f`, with `s` at its arguments and `i` at the call.
call:
    if (!fuel--) FAIL(TRAP_FUEL);
    if (!f->code) {
        uint32_t params = sig_params(f->sig), results = sig_results(f->sig);
        wasmtime_caller_t caller = {context};
        wasm_trap_t *trap = f->callback(f->env, &caller, (wasmtime_val_raw_t *)s, params > results ? params : results);
        if (trap) return trap;
        if (results && !sig_result(f->sig)) s[0] = (uint32_t)s[0];
        if (!depth) return NULL;
        s = context->frames[depth - 1].slots;
        if (in->memory) size = (uint64_t)in->memory->pages * PAGE;
        STEP;
    }
    if (depth == MAX_CALLS || f->code->slots > (size_t)(end - s)) FAIL(TRAP_STACK);
    uint32_t params = sig_params(f->sig);
    memset(s + params, 0, (f->code->locals - params) * sizeof *s);
    if (depth) context->frames[depth - 1].back = i;
    in = f->instance;
    context->frames[depth++] = (Frame){NULL, s, in};
    code = in->module->code;
    i = code + f->code->code;
    if (in->memory) memory = in->memory->data, size = (uint64_t)in->memory->pages * PAGE;
    NEXT;

L_RETURN:
    if (i->dst) s[0] = s[i->a];
    if (!--depth) return NULL;
    s = context->frames[depth - 1].slots;
    in = context->frames[depth - 1].instance;
    code = in->module->code;
    i = context->frames[depth - 1].back;
    if (in->memory) memory = in->memory->data, size = (uint64_t)in->memory->pages * PAGE;
    STEP;
L_CALL: L_CALL_HOST:
    f = in->funcs[i->imm];
    s += i->dst;
    goto call;
L_CALL_INDIRECT: {
    uint32_t which = U32(i->a);
    if (which >= in->table->len || !in->table->entries[which]) FAIL(TRAP_TABLE);
    f = in->table->entries[which];
    if (f->sig != in->module->types[i->imm]) FAIL(TRAP_SIGNATURE);
    s += i->dst;
    goto call;
}
L_UNREACHABLE: FAIL(TRAP_UNREACHABLE);
L_LOOP:
    if (!fuel--) FAIL(TRAP_FUEL);
    STEP;
L_BR_MOVE: s[i->dst] = s[i->a];
L_BR: i = code + i->imm; NEXT;
L_IF:
    if (U32(i->b)) { i = code + i->imm; NEXT; }
    STEP;
L_UNLESS:
    if (!U32(i->b)) { i = code + i->imm; NEXT; }
    STEP;
L_IF_MOVE:
    if (U32(i->b)) { s[i->dst] = s[i->a]; i = code + i->imm; NEXT; }
    STEP;
L_BR_TABLE: {
    uint32_t which = U32(i->b), n = (uint32_t)i->imm;
    i += 1 + (which < n ? which : n);
    NEXT;
}
L_MOVE: s[i->dst] = s[i->a]; STEP;
L_CONST: s[i->dst] = (uint64_t)i->imm; STEP;
L_SELECT: s[i->dst] = U32(i->imm) ? s[i->a] : s[i->b]; STEP;
L_GLOBAL_GET: s[i->dst] = in->globals[i->imm]->value; STEP;
L_GLOBAL_SET: in->globals[i->imm]->value = s[i->a]; STEP;
L_MEMORY_SIZE: s[i->dst] = in->memory->pages; STEP;
L_MEMORY_GROW: {
    uint32_t before = in->memory->pages;
    s[i->dst] = grow_memory(in->memory, U32(i->a)) ? before : UINT32_MAX;
    size = (uint64_t)in->memory->pages * PAGE;
    STEP;
}
L_MEMORY_COPY: {
    uint64_t to = U32(i->dst), from = U32(i->a), n = U32(i->b);
    if (to + n > size || from + n > size) FAIL(TRAP_MEMORY);
    PAY(n);
    memmove(memory + to, memory + from, n);
    STEP;
}
L_MEMORY_FILL: {
    uint64_t to = U32(i->dst), n = U32(i->b);
    if (to + n > size) FAIL(TRAP_MEMORY);
    PAY(n);
    memset(memory + to, (int)U32(i->a), n);
    STEP;
}
#define T0 uint32_t
#define T1 uint64_t
#define S0 int32_t
#define S1 int64_t
#define X(name, code, t, r, value) \
L_##name: { T##t A = (T##t)s[i->a], B = (T##t)s[i->b]; S##t SA = (S##t)A, SB = (S##t)B; (void)SA, (void)SB; s[i->dst] = (T##r)(value); STEP; } \
L_##name##_I: { T##t A = (T##t)s[i->a], B = (T##t)i->imm; S##t SA = (S##t)A, SB = (S##t)B; (void)SA, (void)SB; s[i->dst] = (T##r)(value); STEP; }
    BINARY(X)
#undef X
#define X(name, code, t, is_signed, rest) \
L_##name: { \
    T##t A = (T##t)s[i->a], B = (T##t)s[i->b]; \
    if (!B) FAIL(TRAP_DIVIDE); \
    if (is_signed && B == (T##t)-1) { \
        /* The least number has no opposite. */ \
        if (!rest && A == (T##t)1 << (sizeof A * 8 - 1)) FAIL(TRAP_OVERFLOW); \
        s[i->dst] = rest ? 0 : (T##t)(0 - A); \
    } else if (is_signed) s[i->dst] = (T##t)(rest ? (S##t)A % (S##t)B : (S##t)A / (S##t)B); \
    else s[i->dst] = rest ? A % B : A / B; \
    STEP; \
}
    DIVIDE(X)
#undef X
#define X(name, code, t, r, value) \
L_##name: { T##t A = (T##t)s[i->a]; S##t SA = (S##t)A; (void)SA; s[i->dst] = (T##r)(value); STEP; }
    UNARY(X)
#undef X
#define X(name, code, type, t) \
L_##name: { \
    uint64_t at = (uint64_t)U32(i->a) + (uint32_t)i->imm; \
    if (at + sizeof(type) > size) FAIL(TRAP_MEMORY); \
    type value; \
    memcpy(&value, memory + at, sizeof value); \
    s[i->dst] = (T##t)value; \
    STEP; \
}
    LOADS(X)
#undef X
#define X(name, code, type, t) \
L_##name: { \
    uint64_t at = (uint64_t)U32(i->a) + (uint32_t)i->imm; \
    if (at + sizeof(type) > size) FAIL(TRAP_MEMORY); \
    type value = (type)s[i->b]; \
    memcpy(memory + at, &value, sizeof value); \
    STEP; \
}
    STORES(X)
#undef X
}

wasmtime_error_t *wasmtime_func_call_unchecked(
    wasmtime_context_t *context, const wasmtime_func_t *func, wasmtime_val_raw_t *args_and_results, size_t len,
    wasm_trap_t **trap) {
    struct omb_func *f = func->func;
    if (!f || sig_params(f->sig) > len || sig_results(f->sig) > len) return (wasmtime_error_t *)&ERROR_CALL;
    for (uint32_t i = 0; i < sig_params(f->sig); i++)
        context->stack[i] = sig_param(f->sig, i) ? (uint64_t)args_and_results[i].i64 : (uint32_t)args_and_results[i].i32;
    *trap = run(context, f);
    if (!*trap && sig_results(f->sig)) args_and_results[0].i64 = (int64_t)context->stack[0];
    return NULL;
}

// A module can export anything under a name that `wasm_store.c` calls, and it does not look at errors
// here, so what is no such function is a trap.
wasmtime_error_t *wasmtime_func_call(
    wasmtime_context_t *context, const wasmtime_func_t *func, const wasmtime_val_t *args, size_t args_len,
    wasmtime_val_t *results, size_t results_len, wasm_trap_t **trap) {
    struct omb_func *f = func->func;
    if (!f || sig_params(f->sig) != args_len || sig_results(f->sig) != results_len)
        return *trap = (wasm_trap_t *)&TRAP_SIGNATURE, NULL;
    for (size_t i = 0; i < args_len; i++) context->stack[i] = (uint32_t)args[i].of.i32;
    *trap = run(context, f);
    if (!*trap && results_len) {
        results[0].kind = sig_result(f->sig) ? WASM_I64 : WASM_I32;
        results[0].of.i64 = (int64_t)context->stack[0];
    }
    return NULL;
}

// ---- Instances

static uint32_t offset_of(const struct omb_instance *in, Const c) {
    return (uint32_t)(c.global == UINT32_MAX ? (uint64_t)c.value : in->globals[c.global]->value);
}

wasmtime_error_t *wasmtime_instance_new(
    wasmtime_context_t *context, const wasmtime_module_t *module, const wasmtime_extern_t *imports, size_t imports_len,
    wasmtime_instance_t *out, wasm_trap_t **trap) {
    wasmtime_module_t *m = (wasmtime_module_t *)module;
    if (imports_len != m->imports_len) return (wasmtime_error_t *)&ERROR_IMPORT;
    struct omb_instance *in = need(calloc(1, sizeof *in));
    in->funcs = calloc((size_t)m->func_imports + m->funcs_len + 1, sizeof *in->funcs);
    in->globals = calloc((size_t)globals_known(m) + 1, sizeof *in->globals);
    in->own_funcs = calloc((size_t)m->funcs_len + 1, sizeof *in->own_funcs);
    in->own_globals = calloc((size_t)m->globals_len + 1, sizeof *in->own_globals);
    __atomic_add_fetch(&m->refs, 1, __ATOMIC_ACQ_REL);
    in->module = m, in->next = context->instances;
    // The store keeps it even when this fails, since the table may have its functions by then.
    context->instances = in;
    if (!in->funcs || !in->globals || !in->own_funcs || !in->own_globals) return (wasmtime_error_t *)&ERROR_MEMORY;

    uint32_t funcs = 0, globals = 0;
    for (size_t i = 0; i < imports_len; i++) {
        const wasm_externtype_t *type = &m->imports[i].type;
        if (imports[i].kind != type->kind) return (wasmtime_error_t *)&ERROR_IMPORT;
        switch (type->kind) {
            case WASM_EXTERN_FUNC: {
                struct omb_func *f = imports[i].of.func.func;
                if (!f || f->sig != m->types[type->sig]) return (wasmtime_error_t *)&ERROR_IMPORT;
                in->funcs[funcs++] = f;
                break;
            }
            case WASM_EXTERN_GLOBAL: {
                struct omb_global *g = imports[i].of.global.global;
                if (g->type != type->type || g->is_mutable != type->is_mutable) return (wasmtime_error_t *)&ERROR_IMPORT;
                in->globals[globals++] = g;
                break;
            }
            case WASM_EXTERN_TABLE:
                in->table = imports[i].of.table.table;
                if (in->table->len < type->memory.limits.min) return (wasmtime_error_t *)&ERROR_IMPORT;
                break;
            case WASM_EXTERN_MEMORY:
                in->memory = imports[i].of.memory.memory;
                if (in->memory->pages < type->memory.limits.min) return (wasmtime_error_t *)&ERROR_IMPORT;
                break;
        }
    }
    for (uint32_t i = 0; i < m->funcs_len; i++) {
        in->own_funcs[i] = (struct omb_func){.sig = m->types[m->funcs[i].type], .code = &m->funcs[i], .instance = in};
        in->funcs[funcs++] = &in->own_funcs[i];
    }
    for (uint32_t i = 0; i < m->globals_len; i++) {
        const Global *g = &m->globals[i];
        uint64_t value = g->init.global == UINT32_MAX ? (uint64_t)g->init.value : in->globals[g->init.global]->value;
        in->own_globals[i] = (struct omb_global){g->type ? value : (uint32_t)value, g->type, g->is_mutable};
        in->globals[globals++] = &in->own_globals[i];
    }
    for (uint32_t i = 0; i < m->elems_len; i++) {
        const Segment *s = &m->elems[i];
        uint64_t at = offset_of(in, s->offset);
        if (at + s->len > in->table->len) return *trap = (wasm_trap_t *)&TRAP_TABLE, NULL;
        for (uint32_t k = 0; k < s->len; k++) in->table->entries[at + k] = in->funcs[m->elements[s->start + k]];
    }
    for (uint32_t i = 0; i < m->datas_len; i++) {
        const Segment *s = &m->datas[i];
        uint64_t at = offset_of(in, s->offset);
        if (at + s->len > (uint64_t)in->memory->pages * PAGE) return *trap = (wasm_trap_t *)&TRAP_MEMORY, NULL;
        memcpy(in->memory->data + at, m->bytes + s->start, s->len);
    }
    out->instance = in;
    if (m->start != UINT32_MAX) *trap = run(context, in->funcs[m->start]);
    return NULL;
}

bool wasmtime_instance_export_nth(
    wasmtime_context_t *context, const wasmtime_instance_t *instance, size_t index, char **name, size_t *name_len,
    wasmtime_extern_t *out) {
    (void)context;
    const struct omb_instance *in = instance->instance;
    if (index >= in->module->exports_len) return false;
    const wasm_exporttype_t *e = &in->module->exports[index];
    *name = e->name.data, *name_len = e->name.size;
    memset(out, 0, sizeof *out);
    out->kind = e->kind;
    switch (e->kind) {
        case WASM_EXTERN_FUNC: out->of.func = (wasmtime_func_t){1, in->funcs[e->index]}; break;
        case WASM_EXTERN_GLOBAL: out->of.global.global = in->globals[e->index]; break;
        case WASM_EXTERN_TABLE: out->of.table.table = in->table; break;
        case WASM_EXTERN_MEMORY: out->of.memory.memory = in->memory; break;
    }
    return true;
}
