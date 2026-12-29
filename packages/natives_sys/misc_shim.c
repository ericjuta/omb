// Small calls that `omb_shell_sys` does not have.
#include "shim.h"

#include <fcntl.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <libproc.h>
#include <malloc/malloc.h>
#include <pthread.h>
#include <stdio.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#else
#include <malloc.h>
#include <sys/random.h>
#endif

extern char **environ;

// The environment of this process, each `name=value` ended by a NUL. Answers how long it is, which
// can be more than fits in `out`.
int64_t omb_natives_sys_environ(uint8_t *out, size_t len) {
    size_t at = 0;
    for (char **e = environ; e != NULL && *e != NULL; e++) {
        size_t n = strlen(*e) + 1;
        if (at + n <= len) memcpy(out + at, *e, n);
        at += n;
    }
    return (int64_t)at;
}

// Reads all of `out` at `offset` of a file, or fails.
int64_t omb_natives_sys_read_at(const uint8_t *path, size_t path_len, uint64_t offset, uint8_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    int fd = open(name, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -errno;
    size_t have = 0;
    int64_t result = 0;
    while (have < len) {
        ssize_t n = pread(fd, out + have, len - have, (off_t)(offset + have));
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) {
            result = n < 0 ? -errno : -EIO;
            break;
        }
        have += (size_t)n;
    }
    close(fd);
    return result;
}

// The device that a path is.
int64_t omb_natives_sys_device_of(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    struct stat st;
    return stat(name, &st) != 0 ? -errno : (int64_t)st.st_rdev;
}

// Whether a path is a regular file that still has a name.
int64_t omb_natives_sys_is_named_file(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
#if defined(__APPLE__)
    // A descriptor of another process, which has no path here.
    int pid, fd, end = 0;
    if (sscanf(name, "/proc/%d/fd/%d%n", &pid, &fd, &end) == 2 && name[end] == 0) {
        struct vnode_fdinfowithpath info;
        errno = 0;
        int got = proc_pidfdinfo(pid, fd, PROC_PIDFDVNODEPATHINFO, &info, sizeof info);
        if (got < (int)sizeof info) return errno ? -errno : -ENOENT;
        return S_ISREG(info.pvip.vip_vi.vi_stat.vst_mode) && info.pvip.vip_vi.vi_stat.vst_nlink > 0;
    }
#endif
    struct stat st;
    if (stat(name, &st) != 0) return -errno;
    return S_ISREG(st.st_mode) && st.st_nlink > 0;
}

// The device of the other side of the terminal whose master `fd` is.
int64_t omb_natives_sys_slave_device(int32_t fd) {
    struct stat st;
#if defined(__APPLE__)
    static pthread_mutex_t pts_lock = PTHREAD_MUTEX_INITIALIZER;
    pthread_mutex_lock(&pts_lock);
    const char *name = ptsname(fd);
    int64_t result = name == NULL ? -errno : stat(name, &st) != 0 ? -errno : (int64_t)st.st_rdev;
    pthread_mutex_unlock(&pts_lock);
    return result;
#else
    char name[64];
    int failed = ptsname_r(fd, name, sizeof name);
    if (failed) return -(int64_t)failed;
    return stat(name, &st) != 0 ? -errno : (int64_t)st.st_rdev;
#endif
}

int64_t omb_natives_sys_clock_ticks(void) {
    long hz = sysconf(_SC_CLK_TCK);
    return hz <= 0 ? -EINVAL : hz;
}

// The clock (0 the date, 1 since boot) in nanoseconds.
int64_t omb_natives_sys_clock(int32_t since_boot) {
    struct timespec now;
#if defined(__APPLE__)
    // Process start dates use the kernel's boot date, including adjustments to the wall clock.
    struct timeval boot = {0};
    if (since_boot) {
        int mib[] = {CTL_KERN, KERN_BOOTTIME};
        size_t len = sizeof boot;
        if (sysctl(mib, 2, &boot, &len, NULL, 0) != 0) return -errno;
        if (len != sizeof boot) return -EIO;
    }
    if (clock_gettime(CLOCK_REALTIME, &now) != 0) return -errno;
    now.tv_sec -= boot.tv_sec;
    now.tv_nsec -= boot.tv_usec * 1000L;
#else
    if (clock_gettime(since_boot ? CLOCK_BOOTTIME : CLOCK_REALTIME, &now) != 0) return -errno;
#endif
    return (int64_t)now.tv_sec * 1000000000 + now.tv_nsec;
}

int64_t omb_natives_sys_set_nonblocking(int32_t fd) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0) return -errno;
    return RESULT(fcntl(fd, F_SETFL, flags | O_NONBLOCK));
}

int64_t omb_natives_sys_set_cloexec(int32_t fd) { return RESULT(fcntl(fd, F_SETFD, FD_CLOEXEC)); }

// Fills `out` with bytes that nobody can guess.
int64_t omb_natives_sys_random(uint8_t *out, size_t len) {
#if defined(__APPLE__)
    arc4random_buf(out, len);
    return 0;
#else
    while (len > 0) {
        ssize_t n = getrandom(out, len, 0);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return n < 0 ? -errno : -EIO;
        out += n;
        len -= (size_t)n;
    }
    return 0;
#endif
}

// Gives the pages of freed memory back to the system.
int64_t omb_natives_sys_trim_heap(void) {
#if defined(__APPLE__)
    malloc_zone_pressure_relief(malloc_default_zone(), 0);
    return 0;
#else
    return malloc_trim(0);
#endif
}
