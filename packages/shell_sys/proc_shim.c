// Processes: the process table, pidfds and signals.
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
#include <libproc.h>
#include <pthread.h>
#include <sys/event.h>
#include <sys/select.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#else
#include <sys/syscall.h>
#endif

#if defined(__APPLE__)
static pthread_mutex_t pidfd_lock = PTHREAD_MUTEX_INITIALIZER;
struct pidfd_slot { int fd; pid_t pid; int dead; };
static struct pidfd_slot pidfd_slots[128];

static void pidfd_forget(int fd) {
    pthread_mutex_lock(&pidfd_lock);
    for (int i = 0; i < 128; i++) {
        if (pidfd_slots[i].fd == fd) { pidfd_slots[i].fd = -1; break; }
    }
    pthread_mutex_unlock(&pidfd_lock);
}

static int proc_kinfo(pid_t pid, struct kinfo_proc *kp) {
    int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
    size_t size = sizeof *kp;
    memset(kp, 0, sizeof *kp);
    if (sysctl(mib, 4, kp, &size, NULL, 0) != 0) return -errno;
    if (size == 0 || kp->kp_proc.p_pid != pid) return -ESRCH;
    return 0;
}

static int boot_timeval(struct timeval *boot) {
    int mib[2] = {CTL_KERN, KERN_BOOTTIME};
    size_t size = sizeof *boot;
    return sysctl(mib, 2, boot, &size, NULL, 0) == 0 ? 0 : -errno;
}

static int64_t proc_stat_text(pid_t pid, char *out, size_t len) {
    struct kinfo_proc kp;
    int bad = proc_kinfo(pid, &kp);
    if (bad) return bad;
    struct timeval boot;
    if (boot_timeval(&boot) != 0) return -errno;
    long hz = sysconf(_SC_CLK_TCK);
    if (hz <= 0) hz = 100;
    long long secs = (long long)kp.kp_proc.p_starttime.tv_sec - (long long)boot.tv_sec;
    long long usecs = (long long)kp.kp_proc.p_starttime.tv_usec - (long long)boot.tv_usec;
    long long ticks = secs * hz + usecs * hz / 1000000;
    if (ticks < 0) ticks = 0;
    char state = 'S';
    switch (kp.kp_proc.p_stat) {
    case SRUN: state = 'R'; break;
    case SSLEEP: state = 'S'; break;
    case SSTOP: state = 'T'; break;
    case SZOMB: state = 'Z'; break;
    default: state = 'R'; break;
    }
    int n = snprintf(out, len,
        "%d (%s) %c %d %d %d 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 %lld 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n",
        (int)pid, kp.kp_proc.p_comm, state, (int)kp.kp_eproc.e_ppid, (int)kp.kp_eproc.e_pgid,
        (int)getsid((pid_t)pid), ticks);
    return n < 0 ? -EIO : (n >= (int)len ? (int64_t)len : n);
}

static int64_t proc_cmdline(pid_t pid, char *out, size_t len) {
    int mib[3] = {CTL_KERN, KERN_PROCARGS2, pid};
    size_t size = 0;
    if (sysctl(mib, 3, NULL, &size, NULL, 0) != 0) return -errno;
    char *buf = malloc(size);
    if (!buf) return -ENOMEM;
    if (sysctl(mib, 3, buf, &size, NULL, 0) != 0) { int e = errno; free(buf); return -e; }
    int argc = 0;
    if (size < sizeof argc) { free(buf); return -EIO; }
    memcpy(&argc, buf, sizeof argc);
    size_t at = sizeof argc;
    while (at < size && buf[at] != 0) at++;
    while (at < size && buf[at] == 0) at++;
    size_t used = 0;
    for (int i = 0; i < argc && at < size; i++) {
        size_t start = at;
        while (at < size && buf[at] != 0) at++;
        size_t n = at - start;
        if (used + n + 1 <= len) {
            memcpy(out + used, buf + start, n);
            out[used + n] = 0;
        }
        used += n + 1;
        at++;
    }
    free(buf);
    return (int64_t)(used > len ? len : used);
}

static int64_t proc_environ(pid_t pid, char *out, size_t len) {
    int mib[3] = {CTL_KERN, KERN_PROCARGS2, pid};
    size_t size = 0;
    if (sysctl(mib, 3, NULL, &size, NULL, 0) != 0) return -errno;
    char *buf = malloc(size);
    if (!buf) return -ENOMEM;
    if (sysctl(mib, 3, buf, &size, NULL, 0) != 0) { int e = errno; free(buf); return -e; }
    int argc = 0;
    if (size < sizeof argc) { free(buf); return -EIO; }
    memcpy(&argc, buf, sizeof argc);
    size_t at = sizeof argc;
    while (at < size && buf[at] != 0) at++;
    while (at < size && buf[at] == 0) at++;
    for (int i = 0; i < argc && at < size; i++) {
        while (at < size && buf[at] != 0) at++;
        at++;
    }
    size_t used = at < size ? size - at : 0;
    if (used > len) used = len;
    if (used) memcpy(out, buf + at, used);
    free(buf);
    return (int64_t)used;
}
#endif

int64_t omb_shell_sys_close(int32_t fd) {
#if defined(__APPLE__)
    pidfd_forget(fd);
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
        char *end;
        long pid = strtol(name + 6, &end, 10);
        if (pid > 0) {
            if (strcmp(end, "/stat") == 0) return proc_stat_text((pid_t)pid, (char *)out, len);
            if (strcmp(end, "/status") == 0) {
                int n = snprintf((char *)out, len, "\nUmask:\t0022\n");
                return n < 0 ? -EIO : (n >= (int)len ? (int64_t)len : n);
            }
            if (strcmp(end, "/environ") == 0) return proc_environ((pid_t)pid, (char *)out, len);
            if (strcmp(end, "/cmdline") == 0) return proc_cmdline((pid_t)pid, (char *)out, len);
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
        return -ENOENT;
    }
#endif
    ssize_t n = readlink(name, (char *)out, len);
    return n < 0 ? -errno : n;
}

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
    int kq = kqueue();
    if (kq < 0) return -errno;
    int dead = 0;
    struct kevent ev;
    EV_SET(&ev, (uintptr_t)pid, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT, 0, NULL);
    if (kevent(kq, &ev, 1, NULL, 0, NULL) < 0) {
        int e = errno;
        close(kq);
        if (e != ESRCH) return -e;
        // The process ended before the watch was set. Give a descriptor that is ready at once,
        // as a pidfd of a zombie is; its status stays available to waitid until it is reaped.
        int ends[2];
        if (shim_pipe2(ends, O_CLOEXEC) != 0) return -errno;
        close(ends[1]);
        kq = ends[0];
        dead = 1;
    } else {
        fcntl(kq, F_SETFD, FD_CLOEXEC);
    }
    pthread_mutex_lock(&pidfd_lock);
    int placed = 0;
    for (int i = 0; i < 128; i++) {
        if (pidfd_slots[i].fd <= 0) {
            pidfd_slots[i].fd = kq;
            pidfd_slots[i].pid = (pid_t)pid;
            pidfd_slots[i].dead = dead;
            placed = 1;
            break;
        }
    }
    pthread_mutex_unlock(&pidfd_lock);
    if (!placed) { close(kq); return -EMFILE; }
    return kq;
#else
    long fd = syscall(SYS_pidfd_open, pid, 0);
    return fd < 0 ? -errno : fd;
#endif
}

int64_t omb_shell_sys_pidfd_signal(int32_t pidfd, int32_t sig) {
#if defined(__APPLE__)
    pid_t pid = -1;
    int dead = 0;
    pthread_mutex_lock(&pidfd_lock);
    for (int i = 0; i < 128; i++) {
        if (pidfd_slots[i].fd == pidfd) { pid = pidfd_slots[i].pid; dead = pidfd_slots[i].dead; break; }
    }
    pthread_mutex_unlock(&pidfd_lock);
    if (pid < 0) return -EBADF;
    if (dead) return -ESRCH;
    int host = sig == 0 ? 0 : shim_signal_to_host(sig);
    if (sig != 0 && host == 0) return -EINVAL;
    return RESULT(kill(pid, host));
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
#if defined(__APPLE__)
    // macOS poll() does not report EOF on a FIFO whose writer closed; select() does.
    if (fd >= 0 && fd < FD_SETSIZE) {
        fd_set read_set, write_set;
        FD_ZERO(&read_set);
        FD_ZERO(&write_set);
        int want_read = (events & 1) != 0, want_write = (events & 4) != 0;
        if (want_read) FD_SET(fd, &read_set);
        if (want_write) FD_SET(fd, &write_set);
        struct timeval zero = {0, 0};
        int n = select(fd + 1, want_read ? &read_set : NULL, want_write ? &write_set : NULL, NULL, &zero);
        if (n < 0) return -errno;
        int revents = 0;
        if (want_read && FD_ISSET(fd, &read_set)) revents |= 1;
        if (want_write && FD_ISSET(fd, &write_set)) revents |= 4;
        return revents;
    }
#endif
    struct pollfd p = {.fd = fd, .events = (short)events};
    for (;;) {
        int n = poll(&p, 1, 0);
        if (n >= 0) return n == 0 ? 0 : (int64_t)(unsigned short)p.revents;
        if (errno != EINTR) return -errno;
    }
}

// The time since boot in clock ticks, rounded down as the kernel rounds start times.
int64_t omb_shell_sys_boot_ticks(void) {
    long hz = sysconf(_SC_CLK_TCK);
    if (hz <= 0) return -EINVAL;
#if defined(__APPLE__)
    struct timeval boot, now;
    if (boot_timeval(&boot) != 0) return -errno;
    if (gettimeofday(&now, NULL) != 0) return -errno;
    long long secs = (long long)now.tv_sec - (long long)boot.tv_sec;
    long long usecs = (long long)now.tv_usec - (long long)boot.tv_usec;
    long long ticks = secs * hz + usecs * hz / 1000000;
    return ticks < 0 ? 0 : ticks;
#else
    struct timespec now;
    if (clock_gettime(CLOCK_BOOTTIME, &now) != 0) return -errno;
    return (int64_t)now.tv_sec * hz + (int64_t)((__int128)now.tv_nsec * hz / 1000000000);
#endif
}
