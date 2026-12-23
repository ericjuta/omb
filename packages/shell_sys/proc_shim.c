// Processes: the process table, pidfds and signals.
#include "shim.h"

#include <dirent.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

int64_t omb_shell_sys_close(int32_t fd) { return RESULT(close(fd)); }

// Reads a file from its start until `out` is full or it ends; answers how much there was.
int64_t omb_shell_sys_read_file(const uint8_t *path, size_t path_len, uint8_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    int fd = open(name, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -errno;
    size_t have = 0;
    while (have < len) {
        ssize_t n = read(fd, out + have, len - have);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) {
            int failed = errno;
            close(fd);
            return -failed;
        }
        if (n == 0) break;
        have += (size_t)n;
    }
    close(fd);
    return (int64_t)have;
}

int64_t omb_shell_sys_readlink(const uint8_t *path, size_t path_len, uint8_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    ssize_t n = readlink(name, (char *)out, len);
    return n < 0 ? -errno : n;
}

// The entries of a directory whose names are numbers, as `/proc` has them. Answers how many there
// are, which can be more than fit in `out`.
int64_t omb_shell_sys_list_ids(const uint8_t *path, size_t path_len, int32_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    DIR *dir = opendir(name);
    if (dir == NULL) return -errno;
    size_t found = 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(dir);
        if (entry == NULL) break;
        if (entry->d_name[0] < '0' || entry->d_name[0] > '9') continue;
        char *end;
        errno = 0;
        long id = strtol(entry->d_name, &end, 10);
        if (*end != 0 || errno != 0 || id > INT32_MAX) continue;
        if (found < len) out[found] = (int32_t)id;
        found++;
    }
    int failed = errno;
    closedir(dir);
    return failed ? -failed : (int64_t)found;
}

int64_t omb_shell_sys_pidfd_open(int32_t pid) {
    if (pid <= 0) return -EINVAL;
    long fd = syscall(SYS_pidfd_open, pid, 0);
    return fd < 0 ? -errno : fd;
}

int64_t omb_shell_sys_pidfd_signal(int32_t pidfd, int32_t sig) {
    return RESULT(syscall(SYS_pidfd_send_signal, pidfd, sig, NULL, 0));
}

// Signals process `pid`, or group `-pid`. The last guard: 0 is this process's own group, -1 every
// process of the user and 1 the init process, and none of them is ever meant.
int64_t omb_shell_sys_kill(int32_t pid, int32_t sig) {
    if (pid >= -1 && pid <= 1) return -EPERM;
    return RESULT(kill(pid, sig));
}

int64_t omb_shell_sys_getpid(void) { return getpid(); }

int64_t omb_shell_sys_getpgid(int32_t pid) {
    pid_t got = getpgid(pid);
    return got < 0 ? -errno : got;
}

int64_t omb_shell_sys_getsid(int32_t pid) {
    pid_t got = getsid(pid);
    return got < 0 ? -errno : got;
}

int64_t omb_shell_sys_setpgid(int32_t pid, int32_t pgid) { return RESULT(setpgid(pid, pgid)); }

// What `fd` is ready for now, as `poll` answers it; 0 when for nothing of `events`.
int64_t omb_shell_sys_poll_now(int32_t fd, int32_t events) {
    struct pollfd p = {.fd = fd, .events = (short)events};
    for (;;) {
        int n = poll(&p, 1, 0);
        if (n >= 0) return n == 0 ? 0 : (int64_t)(unsigned short)p.revents;
        if (errno != EINTR) return -errno;
    }
}

// Waits at most `timeout_ms` for something to read on `fd`.
int64_t omb_shell_sys_poll_wait(int32_t fd, int32_t timeout_ms) {
    struct pollfd p = {.fd = fd, .events = POLLIN};
    return RESULT(poll(&p, 1, timeout_ms));
}

// The time since boot in clock ticks, rounded down as the kernel rounds start times.
int64_t omb_shell_sys_boot_ticks(void) {
    long hz = sysconf(_SC_CLK_TCK);
    struct timespec now;
    if (hz <= 0) return -EINVAL;
    if (clock_gettime(CLOCK_BOOTTIME, &now) != 0) return -errno;
    return (int64_t)now.tv_sec * hz + (int64_t)((__int128)now.tv_nsec * hz / 1000000000);
}
