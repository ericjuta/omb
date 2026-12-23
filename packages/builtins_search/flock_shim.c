// Advisory locks for `flock`. No call waits.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <sys/file.h>

// Takes or drops a lock on the file open as `fd`: `kind` is 0 to share, 1 to exclude, 2 to unlock.
// 0, or the negated error; `-EAGAIN` while a conflicting lock is held.
int32_t omb_builtins_search_flock(int32_t fd, int32_t kind) {
    int how = kind == 0 ? LOCK_SH : kind == 1 ? LOCK_EX : LOCK_UN, failed;
    do { failed = flock(fd, how | LOCK_NB); } while (failed != 0 && errno == EINTR);
    return failed == 0 ? 0 : -errno;
}

// The same for the bytes from `start` on, up to the end of the file with a `length` of 0. The lock
// belongs to the open file, as one of `flock` does.
int32_t omb_builtins_search_lock_range(int32_t fd, int32_t kind, uint64_t start, uint64_t length) {
    struct flock range = {
        .l_type = kind == 0 ? F_RDLCK : kind == 1 ? F_WRLCK : F_UNLCK, .l_whence = SEEK_SET, .l_start = (off_t)start, .l_len = (off_t)length,
    };
    int failed;
    do { failed = fcntl(fd, F_OFD_SETLK, &range); } while (failed == -1 && errno == EINTR);
    if (failed != -1) return 0;
    return errno == EACCES ? -EAGAIN : -errno;
}
