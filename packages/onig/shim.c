// The Oniguruma calls `regex.blood` makes. A compiled pattern crosses as `int64_t`, 0 for none.
#include <pthread.h>
#include <stdint.h>
#include <string.h>

#include "oniguruma.h"

static regex_t *regex_of(int64_t handle) { return (regex_t *)(intptr_t)handle; }

static OnigEncoding encoding_of(uint32_t encoding) { return encoding ? ONIG_ENCODING_ASCII : ONIG_ENCODING_UTF8; }

// In the order of `Syntax`.
static OnigSyntaxType *syntax_of(uint32_t syntax) {
    switch (syntax) {
        case 1: return ONIG_SYNTAX_POSIX_BASIC;
        case 2: return ONIG_SYNTAX_POSIX_EXTENDED;
        case 3: return ONIG_SYNTAX_EMACS;
        case 4: return ONIG_SYNTAX_GREP;
        case 5: return ONIG_SYNTAX_PERL;
        case 6: return ONIG_SYNTAX_PERL_NG;
        default: return ONIG_SYNTAX_DEFAULT;
    }
}

// `onig_new` sets up global tables the first time, so only one task may be in it.
static pthread_mutex_t compiling = PTHREAD_MUTEX_INITIALIZER;

// Returns the pattern, or 0 with the error code in `out[0]`, and its message, `out[1]` bytes, in
// `message`, which has room for ONIG_MAX_ERROR_MESSAGE_LEN. With a pattern, `out[0]` has its groups.
int64_t omb_onig_compile(const uint8_t *pattern, size_t len, uint32_t options, uint32_t encoding, uint32_t syntax,
                         int64_t *out, uint8_t *message) {
    regex_t *regex = NULL;
    // The library leaves this unset for some errors that it then prints a name for.
    OnigErrorInfo info = {encoding_of(encoding), NULL, NULL};
    pthread_mutex_lock(&compiling);
    int code = onig_new(&regex, pattern, pattern + len, options, encoding_of(encoding), syntax_of(syntax), &info);
    pthread_mutex_unlock(&compiling);
    if (code == ONIG_NORMAL) {
        out[0] = onig_number_of_captures(regex);
        return (intptr_t)regex;
    }
    out[0] = code;
    out[1] = onig_error_code_to_str(message, code, &info);
    return 0;
}

void omb_onig_free(int64_t handle) { onig_free(regex_of(handle)); }

// The message of a failed search. Returns its length.
int32_t omb_onig_message(int32_t code, uint8_t *message) { return onig_error_code_to_str(message, code); }

// The groups go to `spans`, `room` starts and then `room` ends. There has to be room for the groups,
// the whole match and at least ONIG_NREGION, so that the library neither frees nor grows them.
static OnigRegion region_of(int32_t *spans, size_t room) {
    OnigRegion region = {(int)room, 0, spans, spans + room, NULL};
    return region;
}

// Both return the library's result: a position or a length, ONIG_MISMATCH or an error. `room` 0 asks
// for no groups.
int64_t omb_onig_search(int64_t handle, const uint8_t *text, size_t len, uint64_t from, uint64_t to, uint32_t options,
                        int32_t *spans, uint64_t room) {
    OnigRegion region = region_of(spans, room);
    return onig_search(regex_of(handle), text, text + len, text + from, text + to, room ? &region : NULL, options);
}

int64_t omb_onig_match(int64_t handle, const uint8_t *text, size_t len, uint64_t at, uint32_t options, int32_t *spans,
                       uint64_t room) {
    OnigRegion region = region_of(spans, room);
    return onig_match(regex_of(handle), text, text + len, text + at, room ? &region : NULL, options);
}

typedef struct {
    uint8_t *to;
    size_t room, used;
} Names;

static void put(Names *names, const void *from, size_t len) {
    if (names->used + len <= names->room) memcpy(names->to + names->used, from, len);
    names->used += len;
}

static int put_name(const OnigUChar *name, const OnigUChar *end, int count, int *groups, OnigRegex regex, void *arg) {
    (void)regex;
    uint32_t head[2] = {(uint32_t)(end - name), (uint32_t)count};
    put(arg, head, sizeof head);
    put(arg, groups, (size_t)count * sizeof *groups);
    put(arg, name, (size_t)(end - name));
    return 0;
}

// Writes each name as its length, the number of its groups, both `uint32_t`, the groups and the text.
// Returns the bytes all of them take, more than `room` when they did not fit.
size_t omb_onig_names(int64_t handle, uint8_t *to, size_t room) {
    Names names = {to, room, 0};
    onig_foreach_name(regex_of(handle), put_name, &names);
    return names.used;
}
