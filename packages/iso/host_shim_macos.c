// The Linux overlayfs calls `omb_iso` declares, for macOS: unmounting works, mounting an overlay
// does not exist and reports ENOSYS.
#include <errno.h>

extern int unmount(const char *dir, int flags);

int umount2(const char *target, int flags) {
    (void)flags;
    return unmount(target, 0);
}

int mount(const char *source, const char *target, const char *fs_type, unsigned long flags, const void *data) {
    (void)source, (void)target, (void)fs_type, (void)flags, (void)data;
    errno = ENOSYS;
    return -1;
}
