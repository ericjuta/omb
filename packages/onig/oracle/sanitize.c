// Runs `../fixtures/matching.txt` through the shim under AddressSanitizer, with every buffer cut to
// size. From `packages/onig`:
//
//     cc -O1 -g -fsanitize=address,undefined -fno-sanitize=shift,alignment -w -I. -Ioniguruma-6.9.10/src \
//         -DHAVE_UNISTD_H=1 -DHAVE_SYS_TYPES_H=1 -DHAVE_SYS_TIME_H=1 -DHAVE_ALLOCA_H=1 oracle/sanitize.c shim.c \
//         $(grep -oE 'oniguruma-6.9.10/src/[a-z0-9_]+\.c' package.blood) -o /tmp/sanitize
//     /tmp/sanitize < fixtures/matching.txt
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int64_t omb_onig_compile(const uint8_t *, size_t, uint32_t, uint32_t, uint32_t, int64_t *, uint8_t *);
void omb_onig_free(int64_t);
int64_t omb_onig_search(int64_t, const uint8_t *, size_t, uint64_t, uint64_t, uint32_t, int32_t *, uint64_t);
int64_t omb_onig_match(int64_t, const uint8_t *, size_t, uint64_t, uint32_t, int32_t *, uint64_t);
int32_t omb_onig_message(int32_t, uint8_t *);
size_t omb_onig_names(int64_t, uint8_t *, size_t);

static size_t unescape(char *field, uint8_t **out) {
    size_t len = 0;
    uint8_t *bytes = malloc(strlen(field) + 1);
    for (char *p = field; *p;) {
        if (*p != '\\') {
            bytes[len++] = *p++;
        } else if (p[1] == '\\') {
            bytes[len++] = '\\';
            p += 2;
        } else {
            unsigned value;
            sscanf(p + 2, "%2x", &value);
            bytes[len++] = value;
            p += 4;
        }
    }
    *out = malloc(len);
    memcpy(*out, bytes, len);
    free(bytes);
    return len;
}

int main(void) {
    static char line[1 << 16];
    int cases = 0;
    while (fgets(line, sizeof line, stdin)) {
        char *field[10], *p = line;
        for (int i = 0; i < 10; i++) {
            field[i] = p;
            p = strpbrk(p, "\t\n");
            *p++ = 0;
        }
        uint8_t *pattern, *text, message[90];
        size_t pattern_len = unescape(field[7], &pattern), text_len = unescape(field[8], &text);
        int64_t out[2];
        int64_t regex = omb_onig_compile(pattern, pattern_len, atoi(field[2]), *field[1] == 'a', atoi(field[0]), out, message);
        if (regex) {
            size_t room = out[0] + 1 < 10 ? 10 : out[0] + 1;
            int32_t *spans = malloc(room * 2 * sizeof *spans);
            int64_t result = *field[3] == 'm'
                ? omb_onig_match(regex, text, text_len, atoi(field[4]), atoi(field[6]), spans, room)
                : omb_onig_search(regex, text, text_len, atoi(field[4]), atoi(field[5]), atoi(field[6]), spans, room);
            if (result < -1) omb_onig_message(result, message);
            size_t names_len = omb_onig_names(regex, NULL, 0);
            uint8_t *names = malloc(names_len);
            omb_onig_names(regex, names, names_len);
            free(names);
            free(spans);
            omb_onig_free(regex);
        }
        free(pattern);
        free(text);
        cases++;
    }
    printf("%d cases\n", cases);
}
