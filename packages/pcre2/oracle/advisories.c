// `advisories FIXTURE`: the cases of PCRE2's security advisories, with and without machine code, with
// each subject in its own heap block and right beside an unreadable page. Meant for AddressSanitizer,
// which cannot see what machine code does; the pages can.
//
// A line has the advisory, the options, the KiB of an own JIT stack or 0, the pattern, the subject and
// the groups.
//
// Build in packages/pcre2 with the include directories and defines of package.blood:
//   clang -g -fsanitize=address,undefined $DEFINES $INCLUDES oracle/advisories.c <the c_sources but shim.c and test_page.c>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>

#include "pcre2.h"

enum { PAGE = 4096 };

static size_t unescape(const char *s, uint8_t *out) {
    size_t n = 0;
    while (*s) {
        if (*s == '\\') {
            char hex[3] = {s[2], s[3], 0};
            out[n++] = (uint8_t)strtoul(hex, NULL, 16);
            s += 4;
        } else {
            out[n++] = (uint8_t)*s++;
        }
    }
    return n;
}

// The groups up to the last one set, or the error's text.
static size_t answer(int rc, const uint8_t *subject, pcre2_match_data *data, uint8_t *out) {
    if (rc == PCRE2_ERROR_NOMATCH) return (size_t)sprintf((char *)out, "no match");
    if (rc < 0) {
        int len = pcre2_get_error_message(rc, out, 256);
        return len < 0 ? 0 : (size_t)len;
    }
    size_t n = 0;
    const PCRE2_SIZE *at = pcre2_get_ovector_pointer(data);
    for (int i = 0; i < rc; i++) {
        if (i) out[n++] = ',';
        if (at[2 * i] == PCRE2_UNSET) {
            n += (size_t)sprintf((char *)out + n, "<unset>");
        } else {
            size_t len = at[2 * i + 1] - at[2 * i];
            memcpy(out + n, subject + at[2 * i], len);
            n += len;
        }
    }
    return n;
}

int main(int argc, char **argv) {
    FILE *file = argc == 2 ? fopen(argv[1], "r") : NULL;
    if (!file) {
        fprintf(stderr, "usage: advisories FIXTURE\n");
        return 2;
    }
    uint8_t *pages = mmap(NULL, 3 * PAGE, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (pages == MAP_FAILED || mprotect(pages, PAGE, PROT_NONE) || mprotect(pages + 2 * PAGE, PAGE, PROT_NONE)) return 2;
    static char line[1 << 16];
    static uint8_t pattern[1 << 16], subject[1 << 16], want[1 << 16], got[1 << 16];
    int runs = 0, wrong = 0;
    while (fgets(line, sizeof line, file)) {
        line[strcspn(line, "\n")] = 0;
        char *rest = line, *field[6];
        for (int i = 0; i < 6; i++) field[i] = strsep(&rest, "\t");
        uint32_t options = (uint32_t)strtoul(field[1], NULL, 10);
        size_t stack_kb = strtoul(field[2], NULL, 10);
        size_t pattern_len = unescape(field[3], pattern), len = unescape(field[4], subject), want_len = unescape(field[5], want);
        for (int jit = 0; jit < 2; jit++) {
            int code = 0;
            PCRE2_SIZE offset;
            pcre2_code *compiled = pcre2_compile(pattern, pattern_len, options, &code, &offset, NULL);
            if (compiled && jit) pcre2_jit_compile(compiled, PCRE2_JIT_COMPLETE);
            for (int place = 0; place < 3; place++) {
                uint8_t *copy = place == 0 ? malloc(len) : pages + PAGE + (place == 1 ? PAGE - len : 0);
                memcpy(copy, subject, len);
                size_t got_len;
                if (compiled) {
                    pcre2_match_context *context = pcre2_match_context_create(NULL);
                    pcre2_jit_stack *stack = stack_kb ? pcre2_jit_stack_create(32 * 1024, stack_kb * 1024, NULL) : NULL;
                    if (stack) pcre2_jit_stack_assign(context, NULL, stack);
                    pcre2_match_data *data = pcre2_match_data_create_from_pattern(compiled, NULL);
                    int rc = pcre2_match(compiled, copy, len, 0, 0, data, context);
                    got_len = answer(rc, copy, data, got);
                    pcre2_match_data_free(data);
                    pcre2_match_context_free(context);
                    if (stack) pcre2_jit_stack_free(stack);
                } else {
                    got_len = (size_t)pcre2_get_error_message(code, got, 256);
                }
                runs++;
                // The interpreter has no JIT stack to run out of; that case only has to end.
                int skip = !jit && want_len >= 3 && !memcmp(want, "JIT", 3);
                if (!skip && (got_len != want_len || memcmp(got, want, want_len))) {
                    wrong++;
                    printf("WRONG %s jit=%d place=%d %.60s got %.*s want %s\n", field[0], jit, place, field[3], (int)got_len, got, field[5]);
                }
                if (place == 0) free(copy);
            }
            pcre2_code_free(compiled);
        }
    }
    printf("%d runs, %d wrong\n", runs, wrong);
    return wrong != 0;
}
