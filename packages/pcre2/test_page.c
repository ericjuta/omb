// For the tests: a search in text that lies right against a page nobody may read.
#include <stdint.h>
#include <string.h>
#include <sys/mman.h>

enum { PAGE = 4096 };

int32_t omb_pcre2_match(int64_t code, const uint8_t *subject, size_t len, uint64_t start, uint32_t options, int64_t data,
                        uint64_t *out);

// `omb_pcre2_match` with a copy of `subject` that ends where the unreadable page begins, or with
// `after` begins where it ends. Returns INT32_MIN when the pages cannot be had. One byte read too far
// kills the process.
int32_t omb_pcre2_test_match_at_page(int64_t code, const uint8_t *subject, size_t len, int32_t after, int64_t data,
                                     uint64_t *out) {
    if (len > PAGE) return INT32_MIN;
    uint8_t *pages = mmap(NULL, 3 * PAGE, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (pages == MAP_FAILED) return INT32_MIN;
    int32_t rc = INT32_MIN;
    if (!mprotect(pages, PAGE, PROT_NONE) && !mprotect(pages + 2 * PAGE, PAGE, PROT_NONE)) {
        uint8_t *copy = pages + PAGE + (after ? 0 : PAGE - len);
        memcpy(copy, subject, len);
        rc = omb_pcre2_match(code, copy, len, 0, 0, data, out);
    }
    munmap(pages, 3 * PAGE);
    return rc;
}
