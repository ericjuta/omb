// What the C files of `omb_natives_sys` share. Every call answers a result `>= 0`, or `-errno`.
#ifndef OMB_NATIVES_SYS_SHIM_H
#define OMB_NATIVES_SYS_SHIM_H

#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <limits.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define RESULT(call) ((call) == -1 ? -(int64_t)errno : 0)

// Copies the `len` bytes of a path into `out` and ends it. 0, or `-errno` when no path can be that.
static inline int64_t shim_path(char out[PATH_MAX], const uint8_t *path, size_t len) {
    if (len >= PATH_MAX) return -ENAMETOOLONG;
    if (len != 0 && memchr(path, 0, len) != NULL) return -EINVAL;
    if (len != 0) memcpy(out, path, len);
    out[len] = 0;
    return 0;
}

#endif
