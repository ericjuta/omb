#include <errno.h>
#include <sys/mount.h>
#if defined(__APPLE__)
#include <sys/clonefile.h>
#else
#include <sys/ioctl.h>
#endif

int omb_iso_mount(const char *source, const char *target, const char *type, unsigned long flags, const void *data) {
#if defined(__APPLE__)
    (void)source, (void)target, (void)type, (void)flags, (void)data;
    errno = ENOSYS;
    return -1;
#else
    return mount(source, target, type, flags, data);
#endif
}

int omb_iso_umount2(const char *target, int flags) {
#if defined(__APPLE__)
    // Neither lazy detach nor no-follow has a Darwin equivalent. MNT_FORCE is not detach.
    if (flags != 0) {
        errno = ENOTSUP;
        return -1;
    }
    return unmount(target, 0);
#else
    return umount2(target, flags);
#endif
}

int omb_iso_ioctl(int fd, unsigned long request, int src) {
#if defined(__APPLE__)
    // FICLONE needs an open destination. clonefile creates the destination itself.
    (void)fd, (void)request, (void)src;
    errno = ENOTSUP;
    return -1;
#else
    return ioctl(fd, request, src);
#endif
}

int omb_iso_clonefile(const char *src, const char *dst) {
#if defined(__APPLE__)
    return clonefile(src, dst, CLONE_NOFOLLOW | CLONE_NOOWNERCOPY);
#else
    (void)src, (void)dst;
    errno = ENOTSUP;
    return -1;
#endif
}
