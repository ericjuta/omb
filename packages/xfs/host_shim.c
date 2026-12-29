/* Watch calls return the kernel result or -errno. */
#ifdef __linux__
#define _GNU_SOURCE
#include <sys/inotify.h>
#endif
#include <errno.h>
#include <stdint.h>

int omb_xfs_inotify_init(int flags) {
#ifdef __linux__
    int fd = inotify_init1(flags);
    return fd < 0 ? -errno : fd;
#else
    (void)flags;
    return -ENOSYS;
#endif
}

int omb_xfs_inotify_add(int fd, const char *path, uint32_t mask) {
#ifdef __linux__
    int wd = inotify_add_watch(fd, path, mask);
    return wd < 0 ? -errno : wd;
#else
    (void)fd; (void)path; (void)mask;
    return -ENOSYS;
#endif
}

int omb_xfs_inotify_remove(int fd, int wd) {
#ifdef __linux__
    return inotify_rm_watch(fd, wd) < 0 ? -errno : 0;
#else
    (void)fd; (void)wd;
    return -ENOSYS;
#endif
}
