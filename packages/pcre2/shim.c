// The PCRE2 calls `code.blood` makes. Compiled patterns and match data cross as `int64_t`, 0 for
// none. Results other than a return code go to `out`.
#include <stdint.h>

#include "pcre2.h"

static pcre2_code *code_of(int64_t handle) { return (pcre2_code *)(intptr_t)handle; }
static pcre2_match_data *data_of(int64_t handle) { return (pcre2_match_data *)(intptr_t)handle; }

// Returns the pattern, or 0 with the error code in `out[0]` and its offset in `out[1]`. `newline` 0
// keeps the default.
int64_t omb_pcre2_compile(const uint8_t *pattern, size_t len, uint32_t options, uint32_t extra, uint32_t newline,
                          int64_t *out) {
    pcre2_compile_context *context = pcre2_compile_context_create(NULL);
    out[0] = PCRE2_ERROR_NOMEMORY;
    out[1] = 0;
    if (!context) return 0;
    if (newline) pcre2_set_newline(context, newline);
    pcre2_set_compile_extra_options(context, extra);
    int code = 0;
    PCRE2_SIZE offset = 0;
    pcre2_code *compiled = pcre2_compile(pattern, len, options, &code, &offset, context);
    // The pattern keeps no reference to its context: only custom character tables would need one.
    pcre2_compile_context_free(context);
    out[0] = code;
    out[1] = (int64_t)offset;
    return (intptr_t)compiled;
}

void omb_pcre2_free(int64_t code) { pcre2_code_free(code_of(code)); }

int32_t omb_pcre2_jit_compile(int64_t code) { return pcre2_jit_compile(code_of(code), PCRE2_JIT_COMPLETE); }

// `out`: the groups without the whole match, the named ones, the size of a name's entry, the size of
// the machine code, 0 without, and how many characters the longest lookbehind goes back.
void omb_pcre2_info(int64_t code, int64_t *out) {
    uint32_t groups = 0, names = 0, entry = 0, lookbehind = 0;
    size_t jit = 0;
    pcre2_pattern_info(code_of(code), PCRE2_INFO_CAPTURECOUNT, &groups);
    pcre2_pattern_info(code_of(code), PCRE2_INFO_NAMECOUNT, &names);
    pcre2_pattern_info(code_of(code), PCRE2_INFO_NAMEENTRYSIZE, &entry);
    pcre2_pattern_info(code_of(code), PCRE2_INFO_JITSIZE, &jit);
    pcre2_pattern_info(code_of(code), PCRE2_INFO_MAXLOOKBEHIND, &lookbehind);
    out[0] = groups;
    out[1] = names;
    out[2] = entry;
    out[3] = (int64_t)jit;
    out[4] = lookbehind;
}

// Copies the table of names, which holds names * entry size bytes.
void omb_pcre2_name_table(int64_t code, uint8_t *to, size_t len) {
    PCRE2_SPTR table = NULL;
    pcre2_pattern_info(code_of(code), PCRE2_INFO_NAMETABLE, &table);
    for (size_t i = 0; i < len; i++) to[i] = table[i];
}

int64_t omb_pcre2_match_data_new(int64_t code) {
    return (intptr_t)pcre2_match_data_create_from_pattern(code_of(code), NULL);
}

void omb_pcre2_match_data_free(int64_t data) { pcre2_match_data_free(data_of(data)); }

// Machine code reads one byte past a subject that ends in a broken UTF-8 character. That byte is
// always readable unless the subject ends where a page does.
int32_t omb_pcre2_may_read_past(const uint8_t *subject, size_t len) {
    return len && subject[len - 1] >= 0x80 && ((uintptr_t)(subject + len) & 4095) == 0;
}

// Returns `pcre2_match`'s result, with the whole match in `out` when it is positive.
int32_t omb_pcre2_match(int64_t code, const uint8_t *subject, size_t len, uint64_t start, uint32_t options, int64_t data,
                        uint64_t *out) {
    static const uint8_t empty = 0;
    if (omb_pcre2_may_read_past(subject, len)) options |= PCRE2_NO_JIT;
    int rc = pcre2_match(code_of(code), len ? subject : &empty, len, start, options, data_of(data), NULL);
    if (rc > 0) {
        const PCRE2_SIZE *offsets = pcre2_get_ovector_pointer(data_of(data));
        out[0] = offsets[0];
        out[1] = offsets[1];
    }
    return rc;
}

// Group `index` of the last match in `out`, both `UINT64_MAX` for one that took no part.
void omb_pcre2_group(int64_t data, uint32_t index, uint64_t *out) {
    const PCRE2_SIZE *offsets = pcre2_get_ovector_pointer(data_of(data));
    out[0] = offsets[2 * (size_t)index];
    out[1] = offsets[2 * (size_t)index + 1];
}

// Returns the length of the message, cut to `len` bytes, or a negative code for an unknown error.
int32_t omb_pcre2_error_message(int32_t code, uint8_t *to, size_t len) {
    return pcre2_get_error_message(code, to, len);
}

// The numeric build setting `what`, or -1.
int64_t omb_pcre2_config(uint32_t what) {
    uint32_t value = 0;
    return pcre2_config(what, &value) < 0 ? -1 : (int64_t)value;
}
