// The calls of the process builtins that `omb_shell_sys` has not: `sigqueue` through a pidfd, two
// constants of `sysconf`, and what `statx` says of a mount. Every one answers a result >= 0, or -errno.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

// `sigqueue(pid, sig, value)` as glibc fills it in, but through `pidfd`, which can never reach a
// process that took the number over.
int64_t omb_builtins_proc_pidfd_queue(int32_t pidfd, int32_t sig, int32_t value) {
#if defined(__APPLE__)
    // There is no sigqueue. `pkill` refuses the option before it comes here.
    (void)pidfd, (void)sig, (void)value;
    return -ENOSYS;
#else
    siginfo_t info;
    memset(&info, 0, sizeof info);
    info.si_signo = sig;
    info.si_code = SI_QUEUE;
    info.si_pid = getpid();
    info.si_uid = getuid();
    info.si_value.sival_int = value;
    long done = syscall(SYS_pidfd_send_signal, pidfd, sig, &info, 0);
    return done < 0 ? -errno : 0;
#endif
}

int64_t omb_builtins_proc_clock_ticks(void) {
    long ticks = sysconf(_SC_CLK_TCK);
    return ticks > 0 ? ticks : -EINVAL;
}

int64_t omb_builtins_proc_page_size(void) {
    long size = sysconf(_SC_PAGESIZE);
    return size > 0 ? size : -EINVAL;
}

// `statx` of `path` (followed, never automounted) for its mount: bit 1 when `*mnt_id` holds the ID of the
// mount it is on (`STATX_MNT_ID`), bit 2 when the kernel says whether it is the root of a mount, and bit 4
// when it is (`STATX_ATTR_MOUNT_ROOT`).
int64_t omb_builtins_proc_mount_facts(const uint8_t *path, size_t len, uint64_t *mnt_id) {
#if defined(__APPLE__)
    (void)path, (void)len, (void)mnt_id;
    return -ENOSYS;
#else
    if (memchr(path, 0, len) != NULL) return -EINVAL;
    char *text = malloc(len + 1);
    if (text == NULL) return -ENOMEM;
    memcpy(text, path, len);
    text[len] = 0;
    struct statx stx;
    int done = statx(AT_FDCWD, text, AT_NO_AUTOMOUNT, STATX_MNT_ID, &stx);
    int failed = errno;
    free(text);
    if (done != 0) return -failed;
    int64_t facts = 0;
    if (stx.stx_mask & STATX_MNT_ID) {
        *mnt_id = stx.stx_mnt_id;
        facts |= 1;
    }
    if (stx.stx_attributes_mask & STATX_ATTR_MOUNT_ROOT) {
        facts |= 2;
        if (stx.stx_attributes & STATX_ATTR_MOUNT_ROOT) facts |= 4;
    }
    return facts;
#endif
}
