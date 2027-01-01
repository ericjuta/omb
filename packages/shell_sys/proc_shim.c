// Processes: the process table, pidfds and signals.
#if defined(__APPLE__) && !defined(_DARWIN_UNLIMITED_SELECT)
#define _DARWIN_UNLIMITED_SELECT
#endif
#include "shim.h"

#include <dirent.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <pthread.h>
#include <sys/stat.h>
#include <sys/select.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#else
#include <sys/syscall.h>
#endif

#if defined(__APPLE__)
// Only forked children change the mask. macOS 27 reads it without changing it;
// older systems take a one-time lazy snapshot instead of a constructor, which
// keeps native objects free of init sections so Blood can cache test verdicts.
static mode_t startup_mask;
static pthread_once_t startup_mask_once = PTHREAD_ONCE_INIT;

static void read_startup_mask(void) {
#if defined(__MAC_OS_X_VERSION_MAX_ALLOWED) && __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (__builtin_available(macos 27.0, *)) {
        startup_mask = getumask();
        return;
    }
#endif
    startup_mask = umask(0);
    umask(startup_mask);
}

static mode_t process_startup_mask(void) {
    pthread_once(&startup_mask_once, read_startup_mask);
    return startup_mask;
}

static int64_t copy_prefix(char *out, size_t len, const char *bytes, size_t size) {
    size_t n = size < len ? size : len;
    if (n) memcpy(out, bytes, n);
    return (int64_t)n;
}

static int64_t proc_status(pid_t pid, char *out, size_t len) {
    struct kinfo_proc kp;
    int failed = darwin_kinfo(pid, &kp);
    if (failed) return -failed;
    unsigned long long ignored = 0;
    for (int sig = 1; sig < 32; sig++) {
        int own = shim_signal_to_host(sig);
        if (own > 0 && (kp.kp_proc.p_sigignore & sigmask(own))) ignored |= 1ull << (sig - 1);
    }
    char mask[24] = "";
    // The file mask of another process is not to be had.
    if (pid == getpid()) snprintf(mask, sizeof mask, "Umask:\t%04o\n", (unsigned)process_startup_mask());
    char line[240];
    unsigned effective = kp.kp_eproc.e_ucred.cr_uid, group = kp.kp_eproc.e_ucred.cr_groups[0];
    int n = snprintf(line, sizeof line, "\n%sUid:\t%u\t%u\t%u\t%u\nGid:\t%u\t%u\t%u\t%u\nSigIgn:\t%016llx\n", mask,
        (unsigned)kp.kp_eproc.e_pcred.p_ruid, effective, (unsigned)kp.kp_eproc.e_pcred.p_svuid, effective,
        (unsigned)kp.kp_eproc.e_pcred.p_rgid, group, (unsigned)kp.kp_eproc.e_pcred.p_svgid, group, ignored);
    if (n < 0 || (size_t)n >= sizeof line) return -EIO;
    return copy_prefix(out, len, line, (size_t)n);
}

// The second from which start times count. The kernel moves kern.boottime when the clock is set or
// drifts, and then a process would no longer have the start by which it is known. When the first
// process of this boot started stays as it is.
static int64_t boot_second(void) {
    static _Atomic int64_t known;
    int64_t second = known;
    if (second) return second;
    struct kinfo_proc first;
    if (darwin_kinfo(1, &first) == 0) second = first.kp_proc.p_starttime.tv_sec;
    if (second <= 0) {
        int mib[2] = {CTL_KERN, KERN_BOOTTIME};
        struct timeval boot;
        size_t size = sizeof boot;
        if (sysctl(mib, 2, &boot, &size, NULL, 0) != 0) return -errno;
        second = boot.tv_sec;
    }
    known = second;
    return second;
}

static int64_t ticks_since_boot(struct timeval at) {
    long hz = sysconf(_SC_CLK_TCK);
    if (hz <= 0) return -EINVAL;
    int64_t boot = boot_second();
    if (boot < 0) return boot;
    int64_t ticks = ((int64_t)at.tv_sec - boot) * hz + (int64_t)at.tv_usec * hz / 1000000;
    return ticks < 0 ? 0 : ticks;
}

static int64_t proc_stat_text(pid_t pid, char *out, size_t len) {
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    long long ticks = ticks_since_boot(kp.kp_proc.p_starttime);
    if (ticks < 0) return ticks;
    char state = 'S';
    switch (kp.kp_proc.p_stat) {
    case SRUN: state = 'R'; break;
    case SSLEEP: state = 'S'; break;
    case SSTOP: state = 'T'; break;
    case SZOMB: state = 'Z'; break;
    default: state = 'R'; break;
    }
    // parse_stat counts from the last ')' in comm. State is field 3, start is field 22.
    // getsid returns -1 for a zombie, whose state and parent are still useful.
    char line[256];
    int n = snprintf(line, sizeof line,
        "%d (%s) %c %d %d %d "                // 1..6: pid, comm, state, ppid, pgid, sid
        "%u 0 0 0 0 0 0 0 0 0 0 0 0 1 0 "     // 7..21: the terminal first
        "%lld 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n",
        (int)pid, kp.kp_proc.p_comm, state, (int)kp.kp_eproc.e_ppid, (int)kp.kp_eproc.e_pgid,
        (int)getsid(pid), kp.kp_eproc.e_tdev == NODEV ? 0 : (unsigned)kp.kp_eproc.e_tdev, ticks);
    if (n < 0 || (size_t)n >= sizeof line) return -EIO;
    return copy_prefix(out, len, line, (size_t)n);
}

// KERN_PROCARGS2 has argc, the executable path, padding, argv and the visible environment.
static int64_t proc_args(pid_t pid, char *out, size_t len, int environment) {
    int mib[3] = {CTL_KERN, KERN_PROCARGS2, pid};
    size_t size = 0;
    if (sysctl(mib, 3, NULL, &size, NULL, 0) != 0) return -errno;
    int argc;
    if (size < sizeof argc) return -EIO;
    char *buf = malloc(size);
    if (!buf) return -ENOMEM;
    int64_t result = -EIO;
    if (sysctl(mib, 3, buf, &size, NULL, 0) != 0) { result = -errno; goto done; }
    if (size < sizeof argc) goto done;
    memcpy(&argc, buf, sizeof argc);
    if (argc < 0) goto done;
    size_t at = sizeof argc;
    while (at < size && buf[at] != 0) at++;
    if (at == size) goto done;
    while (at < size && buf[at] == 0) at++;
    size_t start = at;
    for (int i = 0; i < argc; i++) {
        while (at < size && buf[at] != 0) at++;
        if (at == size) goto done;
        at++;
    }
    if (environment) {
        start = at;
        // The kernel may include padding and loader data after the last entry.
        while (at < size && buf[at] != 0) {
            while (at < size && buf[at] != 0) at++;
            if (at == size) goto done;
            at++;
        }
    }
    result = copy_prefix(out, len, buf + start, at - start);
done:
    free(buf);
    return result;
}
#endif

int64_t omb_shell_sys_close(int32_t fd) {
#if defined(__APPLE__)
    darwin_pidfd_forget(fd);
#endif
    return RESULT(close(fd));
}

// Reads a file from its start until `out` is full or it ends; answers how much there was.
int64_t omb_shell_sys_read_file(const uint8_t *path, size_t path_len, uint8_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
#if defined(__APPLE__)
    if (strncmp(name, "/proc/", 6) == 0) {
        if (strcmp(name, "/proc/stat") == 0) {
            int64_t boot = boot_second();
            if (boot < 0) return boot;
            char line[40];
            int n = snprintf(line, sizeof line, "\nbtime %lld\n", (long long)boot);
            return copy_prefix((char *)out, len, line, (size_t)n);
        }
        if (strcmp(name, "/proc/sys/kernel/random/boot_id") == 0) {
            // Unlike kern.boottime, this does not change with the wall clock.
            char uuid[37];
            size_t size = sizeof uuid;
            if (sysctlbyname("kern.bootsessionuuid", uuid, &size, NULL, 0) != 0) return -errno;
            if (size != sizeof uuid || uuid[36] != '\0') return -EIO;
            uuid[36] = '\n';
            return copy_prefix((char *)out, len, uuid, size);
        }
        char *end;
        long pid = strtol(name + 6, &end, 10);
        if (pid > 0 && pid <= INT_MAX) {
            if (strcmp(end, "/stat") == 0) return proc_stat_text((pid_t)pid, (char *)out, len);
            if (strcmp(end, "/status") == 0) return proc_status((pid_t)pid, (char *)out, len);
            if (strcmp(end, "/environ") == 0) return proc_args((pid_t)pid, (char *)out, len, 1);
            if (strcmp(end, "/cmdline") == 0) return proc_args((pid_t)pid, (char *)out, len, 0);
        }
        return -ENOENT;
    }
#endif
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
#if defined(__APPLE__)
    if (strncmp(name, "/proc/", 6) == 0) {
        char *end;
        long pid = strtol(name + 6, &end, 10);
        if (pid > 0 && strcmp(end, "/exe") == 0) {
            char got[PROC_PIDPATHINFO_MAXSIZE];
            int n = proc_pidpath((pid_t)pid, got, sizeof got);
            if (n <= 0) return -errno;
            size_t used = strlen(got);
            if (used > len) used = len;
            memcpy(out, got, used);
            return (int64_t)used;
        }
        if (pid > 0 && strcmp(end, "/cwd") == 0) {
            struct proc_vnodepathinfo info;
            int got = proc_pidinfo((pid_t)pid, PROC_PIDVNODEPATHINFO, 0, &info, sizeof info);
            if (got <= 0) return -errno;
            size_t used = strlen(info.pvi_cdir.vip_path);
            if (used > len) used = len;
            memcpy(out, info.pvi_cdir.vip_path, used);
            return (int64_t)used;
        }
        if (pid > 0 && strncmp(end, "/fd/", 4) == 0 && end[4] >= '0' && end[4] <= '9') {
            char *rest;
            long fd = strtol(end + 4, &rest, 10);
            if (*rest != 0 || fd > INT_MAX) return -ENOENT;
            struct vnode_fdinfowithpath info;
            errno = 0;
            int got = proc_pidfdinfo((pid_t)pid, (int)fd, PROC_PIDFDVNODEPATHINFO, &info, sizeof info);
            if (got < (int)sizeof info) return errno ? -errno : -ENOENT;
            size_t used = strnlen(info.pvip.vip_path, sizeof info.pvip.vip_path);
            if (used > len) used = len;
            memcpy(out, info.pvip.vip_path, used);
            return (int64_t)used;
        }
        return -ENOENT;
    }
#endif
    ssize_t n = readlink(name, (char *)out, len);
    return n < 0 ? -errno : n;
}

#if defined(__APPLE__)
static int by_number(const void *a, const void *b) {
    pid_t x = *(const pid_t *)a, y = *(const pid_t *)b;
    return (x > y) - (x < y);
}
#endif

// The entries of a directory whose names are numbers, as `/proc` has them. Answers how many there
// are, which can be more than fit in `out`.
int64_t omb_shell_sys_list_ids(const uint8_t *path, size_t path_len, int32_t *out, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
#if defined(__APPLE__)
    if (strcmp(name, "/proc") == 0) {
        int count = proc_listallpids(NULL, 0);
        if (count <= 0) return count < 0 ? -errno : 0;
        pid_t *pids = malloc(sizeof(pid_t) * (size_t)(count + 16));
        if (!pids) return -ENOMEM;
        count = proc_listallpids(pids, (int)(sizeof(pid_t) * (size_t)(count + 16)));
        if (count < 0) { int e = errno; free(pids); return -e; }
        // In the order of `/proc`. macOS lists the newest first.
        qsort(pids, (size_t)count, sizeof *pids, by_number);
        size_t found = 0;
        for (int i = 0; i < count; i++) {
            if (pids[i] <= 0) continue;
            if (found < len) out[found] = (int32_t)pids[i];
            found++;
        }
        free(pids);
        return (int64_t)found;
    }
    if (strncmp(name, "/proc/", 6) == 0) {
        char *end;
        long pid = strtol(name + 6, &end, 10);
        if (pid > 0 && strcmp(end, "/task") == 0) {
            if (len > 0) out[0] = (int32_t)pid;
            return 1;
        }
        return -ENOENT;
    }
#endif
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
#if defined(__APPLE__)
    int fd = darwin_pidfd_open(pid);
#else
    long fd = syscall(SYS_pidfd_open, pid, 0);
#endif
    return fd < 0 ? -errno : fd;
}

int64_t omb_shell_sys_pidfd_signal(int32_t pidfd, int32_t sig) {
#if defined(__APPLE__)
    int host = shim_signal_to_host(sig);
    if (sig != 0 && host == 0) return -EINVAL;
    return RESULT(darwin_pidfd_signal(pidfd, host));
#else
    return RESULT(syscall(SYS_pidfd_send_signal, pidfd, sig, NULL, 0));
#endif
}

// Signals process `pid`, or group `-pid`. The last guard: 0 is this process's own group, -1 every
// process of the user and 1 the init process, and none of them is ever meant.
int64_t omb_shell_sys_kill(int32_t pid, int32_t sig) {
    if (pid >= -1 && pid <= 1) return -EPERM;
    int host = sig == 0 ? 0 : shim_signal_to_host(sig);
    if (sig != 0 && host == 0) return -EINVAL;
    return RESULT(kill(pid, host));
}

int64_t omb_shell_sys_getpid(void) { return getpid(); }

// Which of the signals 1 to 31 this process ignores: bit `n - 1` for Linux's number `n`.
int64_t omb_shell_sys_ignored_signals(void) {
    int64_t out = 0;
    for (int n = 1; n < 32; n++) {
        int host = shim_signal_to_host(n);
        struct sigaction act;
        if (host > 0 && sigaction(host, NULL, &act) == 0 && act.sa_handler == SIG_IGN) out |= (int64_t)1 << (n - 1);
    }
    return out;
}
int64_t omb_shell_sys_gettid(void) {
#if defined(__APPLE__)
    // SYS_gettid is another call on macOS.
    uint64_t id;
    int error = pthread_threadid_np(NULL, &id);
    return error ? -error : (int64_t)id;
#else
    return syscall(SYS_gettid);
#endif
}

int64_t omb_shell_sys_getpgid(int32_t pid) {
    pid_t got = getpgid(pid);
    return got < 0 ? -errno : got;
}

int64_t omb_shell_sys_getsid(int32_t pid) {
    pid_t got = getsid(pid);
    return got < 0 ? -errno : got;
}

int64_t omb_shell_sys_setpgid(int32_t pid, int32_t pgid) { return RESULT(setpgid(pid, pgid)); }

#if defined(__APPLE__)
// poll misses EOF on a FIFO. select sees it, but has no error or hangup bits.
static int64_t add_selected(int fd, int events, int ready) {
    if (fd < 0) return ready;
    // poll also says POLLNVAL for a live kqueue, including a process handle.
    if (ready & POLLNVAL) {
        int flags;
        do { flags = fcntl(fd, F_GETFD); } while (flags < 0 && errno == EINTR);
        if (flags < 0) return errno == EBADF ? ready : -errno;
        ready &= ~POLLNVAL;
    }
    int missing = events & (POLLIN | POLLOUT) & ~ready;
    if (!missing) return ready;
    fd_set local[2];
    size_t sets = (size_t)fd / FD_SETSIZE + 1;
    fd_set *space = sets == 1 ? local : malloc(2 * sets * sizeof(fd_set));
    if (!space) return -ENOMEM;
    fd_set *reads = missing & POLLIN ? space : NULL;
    fd_set *writes = missing & POLLOUT ? space + sets : NULL;
    for (;;) {
        memset(space, 0, 2 * sets * sizeof(fd_set));
        if (reads) FD_SET(fd, reads);
        if (writes) FD_SET(fd, writes);
        struct timeval zero = {0, 0};
        int n = select(fd + 1, reads, writes, NULL, &zero);
        if (n < 0) {
            if (errno == EINTR) continue;
            ready = errno == EBADF ? ready | POLLNVAL : -errno;
        } else {
            if (reads && FD_ISSET(fd, reads)) ready |= POLLIN;
            if (writes && FD_ISSET(fd, writes)) ready |= POLLOUT;
        }
        break;
    }
    if (space != local) free(space);
    return ready;
}
#endif

// What `fd` is ready for now, as `poll` answers it; 0 when for nothing of `events`.
int64_t omb_shell_sys_poll_now(int32_t fd, int32_t events) {
    struct pollfd p = {.fd = fd, .events = (short)events};
    for (;;) {
        int n = poll(&p, 1, 0);
#if defined(__APPLE__)
        if (n >= 0) return add_selected(fd, events, n == 0 ? 0 : (unsigned short)p.revents);
#else
        if (n >= 0) return n == 0 ? 0 : (int64_t)(unsigned short)p.revents;
#endif
        if (errno != EINTR) return -errno;
    }
}

// The time since boot in clock ticks, rounded down as the kernel rounds start times.
int64_t omb_shell_sys_boot_ticks(void) {
#if defined(__APPLE__)
    struct timeval now;
    if (gettimeofday(&now, NULL) != 0) return -errno;
    return ticks_since_boot(now);
#else
    long hz = sysconf(_SC_CLK_TCK);
    if (hz <= 0) return -EINVAL;
    struct timespec now;
    if (clock_gettime(CLOCK_BOOTTIME, &now) != 0) return -errno;
    return (int64_t)now.tv_sec * hz + (int64_t)((__int128)now.tv_nsec * hz / 1000000000);
#endif
}
