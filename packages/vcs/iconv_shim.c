/* Text encodings by the C library's iconv, which git uses too. */
#include <errno.h>
#include <iconv.h>
#include <stdint.h>
#include <stddef.h>

/* Converts `in`; both names end in a zero byte. Answers the bytes written, -1 for an unknown
 * encoding, -2 for input it cannot convert, -3 when `out` is too small. */
int64_t omb_vcs_iconv(const uint8_t *from, uint64_t from_len, const uint8_t *to, uint64_t to_len, const uint8_t *in, uint64_t in_len,
                      uint8_t *out, uint64_t out_len) {
    if (from_len == 0 || to_len == 0 || from[from_len - 1] != 0 || to[to_len - 1] != 0) return -1;
    iconv_t cd = iconv_open((const char *)to, (const char *)from);
    if (cd == (iconv_t)-1) return -1;
    char *src = (char *)in, *dst = (char *)out;
    size_t left = in_len, room = out_len;
    int64_t result = 0;
    /* An irreversible conversion counts as failed, as git treats it. */
    size_t inexact = iconv(cd, &src, &left, &dst, &room);
    if (inexact == (size_t)-1)
        result = errno == E2BIG ? -3 : -2;
    else if (inexact > 0 || left > 0)
        result = -2;
    else if (iconv(cd, NULL, NULL, &dst, &room) == (size_t)-1)
        result = -3;
    iconv_close(cd);
    return result < 0 ? result : (int64_t)(out_len - room);
}
