// The host calls `process_table`, `ptree` and `file_lock` need that Blood's std does not offer:
// pidfds, process groups, abstract sockets, and starting a command under a supervisor. `sqlite` needs the birth time of a file. Everything answers `>= 0`, or `-errno`.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <stdio.h>
#include <signal.h>
#include <spawn.h>
#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <pthread.h>
#if defined(__APPLE__)
#include <util.h>
#else
#include <dirent.h>
#endif
#if defined(__APPLE__)
#include <pthread.h>
#include <sys/event.h>
#include "darwin_process.h"
#else
#include <sys/eventfd.h>
#include <sys/signalfd.h>
#include <sys/pidfd.h>
#include <sys/prctl.h>
#endif

#if defined(__APPLE__)
#define util_pipe2 darwin_pipe2
#define util_pidfd_open(pid, flags) darwin_pidfd_open(pid)
#define util_fork fork

// An `eventfd` as a pipe: the answer is the read end and the write end stands beside it in
// `util_bells`, so `omb_utils_write` reaches it and `omb_utils_close` frees both.
static pthread_mutex_t util_bells_lock = PTHREAD_MUTEX_INITIALIZER;
struct util_bell { int32_t read_end, write_end; };
static struct util_bell *util_bells;
static size_t util_bells_len, util_bells_room;

static int util_bell_remember(int read_end, int write_end) {
    int error = 0;
    pthread_mutex_lock(&util_bells_lock);
    if (util_bells_len == util_bells_room) {
        size_t room = util_bells_room ? util_bells_room * 2 : 16;
        struct util_bell *more = realloc(util_bells, room * sizeof *more);
        if (more) { util_bells = more; util_bells_room = room; } else error = ENOMEM;
    }
    if (!error) util_bells[util_bells_len++] = (struct util_bell){ read_end, write_end };
    pthread_mutex_unlock(&util_bells_lock);
    return error;
}

// What `fd` is written through: itself, or the write side of its bell.
static int util_bell_write_end(int fd) {
    int out = fd;
    pthread_mutex_lock(&util_bells_lock);
    for (size_t i = 0; i < util_bells_len; i++) {
        if (util_bells[i].read_end == fd) { out = util_bells[i].write_end; break; }
    }
    pthread_mutex_unlock(&util_bells_lock);
    return out;
}

// Forgets a bell's read end and returns the write end to close, or -1 when `fd` is no bell.
static int util_bell_forget(int fd) {
    int write_end = -1;
    pthread_mutex_lock(&util_bells_lock);
    for (size_t i = 0; i < util_bells_len; i++) {
        if (util_bells[i].read_end != fd) continue;
        write_end = util_bells[i].write_end;
        util_bells[i] = util_bells[--util_bells_len];
        break;
    }
    pthread_mutex_unlock(&util_bells_lock);
    return write_end;
}
#else
#define util_pipe2 pipe2
#define util_pidfd_open(pid, flags) pidfd_open(pid, flags)
#define util_fork _Fork
#endif

static inline int util_signal_to_host(int linux_sig) {
#if defined(__APPLE__)
    switch (linux_sig) {
    case 7: return 10;
    case 10: return 30;
    case 12: return 31;
    case 16: return 0;
    case 17: return 20;
    case 18: return 19;
    case 19: return 17;
    case 20: return 18;
    case 23: return 16;
    case 29: return 23;
    case 30: return 0;
    case 31: return 12;
    default: return linux_sig >= 34 ? 0 : linux_sig;
    }
#else
    return linux_sig;
#endif
}
static inline int util_signal_from_host(int host_sig) {
#if defined(__APPLE__)
    switch (host_sig) {
    case 7: return 0;
    case 10: return 7;
    case 12: return 31;
    case 16: return 23;
    case 17: return 19;
    case 18: return 20;
    case 19: return 18;
    case 20: return 17;
    case 23: return 29;
    case 29: return 0;
    case 30: return 10;
    case 31: return 12;
    default: return host_sig;
    }
#else
    return host_sig;
#endif
}

int32_t omb_utils_pidfd_open(int32_t pid) {
    int fd = util_pidfd_open(pid, 0);
    return fd < 0 ? -errno : fd;
}

int32_t omb_utils_pidfd_signal(int32_t fd, int32_t signal) {
    int host = signal == 0 ? 0 : util_signal_to_host(signal);
    if (signal != 0 && host == 0) return -EINVAL;
#if defined(__APPLE__)
    return darwin_pidfd_signal(fd, host) < 0 ? -errno : 0;
#else
    return pidfd_send_signal(fd, signal, NULL, 0) < 0 ? -errno : 0;
#endif
}

#if defined(__APPLE__)
// NOTE_EXIT can precede the transition to a waitable zombie. Do not consume the
// status here: the owner of the child still needs its exit code. Numbers that
// have changed hands are never waited on as if they were the old process.
static int util_exit_ready(int fd) {
    struct darwin_handle h = { .fd = -1 };
    pthread_mutex_lock(&darwin_handles_lock);
    for (size_t i = 0; i < darwin_handles_len; i++) {
        if (darwin_handles[i].fd == fd) { h = darwin_handles[i]; break; }
    }
    pthread_mutex_unlock(&darwin_handles_lock);
    if (h.fd < 0) return 0;
    struct kinfo_proc kp;
    int error = darwin_kinfo(h.pid, &kp);
    if (error) return error == ESRCH;
    if (!darwin_same_start(kp.kp_proc.p_starttime, h.started)) return 1;
    if (kp.kp_eproc.e_ppid != getpid()) return kp.kp_proc.p_stat == SZOMB;
    siginfo_t info = {0};
    int rc;
    do rc = waitid(P_PID, (id_t)h.pid, &info, WEXITED | WNOHANG | WNOWAIT);
    while (rc < 0 && errno == EINTR);
    return rc == 0 ? info.si_pid == h.pid : errno == ECHILD;
}
#endif

// 1 once the process behind `fd` has exited, 0 while it runs. An unreadable answer counts as
// running, so a caller about to signal it does not give up.
int32_t omb_utils_pidfd_exited(int32_t fd) {
    struct pollfd p = { fd, POLLIN, 0 };
    int ready;
    do ready = poll(&p, 1, 0);
    while (ready < 0 && errno == EINTR);
#if defined(__APPLE__)
    return ready > 0 && (p.revents & POLLIN) && util_exit_ready(fd);
#else
    return ready > 0 && p.revents != 0;
#endif
}

int32_t omb_utils_close(int32_t fd) {
#if defined(__APPLE__)
    int bell = util_bell_forget(fd);
    int error = 0;
    if (bell >= 0 && close(bell) < 0) error = errno;
    darwin_pidfd_forget(fd);
    if (close(fd) < 0 && !error) error = errno;
    return error ? -error : 0;
#else
    return close(fd) < 0 ? -errno : 0;
#endif
}

int32_t omb_utils_getpgid(int32_t pid) {
#if defined(__APPLE__)
    if (pid > 0) {
        struct kinfo_proc kp;
        int error = darwin_kinfo(pid, &kp);
        if (error) return -error;
        return kp.kp_eproc.e_pgid > 0 ? kp.kp_eproc.e_pgid : -ESRCH;
    }
#endif
    pid_t group = getpgid(pid);
    return group < 0 ? -errno : group;
}

int32_t omb_utils_getsid(int32_t pid) {
    pid_t session = getsid(pid);
    return session < 0 ? -errno : session;
}

int32_t omb_utils_kill(int32_t pid, int32_t signal) {
    int host = signal == 0 ? 0 : util_signal_to_host(signal);
    if (signal != 0 && host == 0) return -EINVAL;
    return kill(pid, host) < 0 ? -errno : 0;
}

// Whether some process holds the abstract name `name`. On Linux that is a bound datagram socket.
// macOS has no abstract sockets. Its native file lock is the owner proof instead.
int32_t omb_utils_abstract_bound(const uint8_t *name, size_t len) {
#if defined(__APPLE__)
    (void)name; (void)len;
    return -ENOTSUP;
#else
    struct sockaddr_un address = { .sun_family = AF_UNIX };
    if (len + 1 > sizeof address.sun_path) return -ENAMETOOLONG;
    memcpy(address.sun_path + 1, name, len);
    int fd = socket(AF_UNIX, SOCK_DGRAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return -errno;
    socklen_t size = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + 1 + len);
    int result = connect(fd, (struct sockaddr *)&address, size) == 0 ? 1 : -errno;
    close(fd);
    return result;
#endif
}

int64_t omb_utils_read(int32_t fd, uint8_t *bytes, size_t len) {
    ssize_t got;
    do got = read(fd, bytes, len);
    while (got < 0 && errno == EINTR);
    return got < 0 ? -errno : got;
}

// `write` that answers `-EPIPE` without a signal, whatever this process does about SIGPIPE.
int64_t omb_utils_write(int32_t fd, const uint8_t *bytes, size_t len) {
#if defined(__APPLE__)
    // SIGPIPE goes to the process, not to the writing thread: blocking it here would let another
    // thread die of it. F_SETNOSIGPIPE belongs to the open file and is put back inside.
    ssize_t put;
    do put = darwin_write_quiet(util_bell_write_end(fd), bytes, len);
    while (put < 0 && errno == EINTR);
    return put < 0 ? -errno : put;
#else
    sigset_t broken, pending, before;
    sigemptyset(&broken);
    sigaddset(&broken, SIGPIPE);
    sigpending(&pending);
    pthread_sigmask(SIG_BLOCK, &broken, &before);
    ssize_t put;
    do put = write(fd, bytes, len);
    while (put < 0 && errno == EINTR);
    int64_t answer = put < 0 ? -errno : put;
    if (answer == -EPIPE && !sigismember(&pending, SIGPIPE)) {
        struct timespec now = { 0, 0 };
        while (sigtimedwait(&broken, NULL, &now) < 0 && errno == EINTR) {}
    }
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    return answer;
#endif
}

// One host signal from a watcher, or zero after a short wait for cancellation. Blood sets its watcher up
// with `kevent64`, and the kernel refuses `kevent` on such a queue with EINVAL.
int32_t omb_utils_wait_signal(int32_t fd) {
#if defined(__APPLE__)
    struct timespec tick = { 0, 50000000 };
    struct kevent64_s ev;
    int n = kevent64(fd, NULL, 0, &ev, 1, 0, &tick);
    if (n < 0) return errno == EINTR ? 0 : -errno;
    if (!n) return 0;
    if (ev.flags & EV_ERROR) return ev.data ? -(int32_t)ev.data : -EIO;
    return ev.filter == EVFILT_SIGNAL ? (int32_t)ev.ident : -EIO;
#else
    struct pollfd p = { fd, POLLIN, 0 };
    int n = poll(&p, 1, 50);
    if (n < 0) return errno == EINTR ? 0 : -errno;
    if (!n) return 0;
    struct signalfd_siginfo info;
    ssize_t got = read(fd, &info, sizeof info);
    if (got < 0) return errno == EAGAIN || errno == EINTR ? 0 : -errno;
    return got == sizeof info ? (int32_t)info.ssi_signo : -EIO;
#endif
}

int32_t omb_utils_eventfd(void) {
#if defined(__APPLE__)
    int ends[2];
    if (util_pipe2(ends, O_CLOEXEC | O_NONBLOCK) < 0) return -errno;
    int error = util_bell_remember(ends[0], ends[1]);
    if (error) {
        close(ends[0]);
        close(ends[1]);
        return -error;
    }
    return ends[0];
#else
    int fd = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
    return fd < 0 ? -errno : fd;
#endif
}

// The child's exit once `pid` has ended: its code, or 256 plus the signal that ended it. `-EAGAIN`
// while it runs. The signal is a Linux number; the same numbers go out through `omb_utils_kill`.
int32_t omb_utils_reap(int32_t pid) {
    int status;
    pid_t got;
    do got = waitpid(pid, &status, WNOHANG);
    while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    if (got == 0) return -EAGAIN;
    if (WIFSIGNALED(status)) {
        int signal = util_signal_from_host(WTERMSIG(status));
        return signal ? 256 + signal : -ENOTSUP;
    }
    return WEXITSTATUS(status);
}

#if defined(__APPLE__)
// The parent of `pid`, or `-errno` (`-ESRCH` when it is gone).
int32_t omb_utils_proc_parent(int32_t pid) {
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    return (int32_t)kp.kp_eproc.e_ppid;
}

// When `pid` started, in microseconds since the epoch: `pid` and this together pin one process.
int64_t omb_utils_proc_start(int32_t pid) {
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    if (kp.kp_proc.p_starttime.tv_sec <= 0) return -ENOTSUP;
    return (int64_t)kp.kp_proc.p_starttime.tv_sec * INT64_C(1000000) + kp.kp_proc.p_starttime.tv_usec;
}

// State letters shared with Linux. Do not turn an unknown state into a running one.
int32_t omb_utils_proc_state(int32_t pid) {
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    switch (kp.kp_proc.p_stat) {
    case SSTOP: return 'T';
    case SZOMB: return 'Z';
    case SRUN: return 'R';
    case SSLEEP: return 'S';
    default: return -ENOTSUP;
    }
}

int32_t omb_utils_proc_foreground(int32_t pid) {
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    if (!(kp.kp_proc.p_flag & P_CONTROLT) || kp.kp_eproc.e_tpgid <= 0) return -ENOTTY;
    return kp.kp_eproc.e_tpgid;
}

int32_t omb_utils_proc_name(int32_t pid, uint8_t *out, size_t room) {
    errno = 0;
    int n = proc_name(pid, out, (uint32_t)room);
    if (n <= 0) return errno ? -errno : -ESRCH;
    return (size_t)n < room ? n : -ERANGE;
}

// Return only argc strings, never the following environment. A larger result than room
// asks the caller for space for the whole kernel reply, including the executable path.
int64_t omb_utils_proc_args(int32_t pid, uint8_t *out, size_t room) {
    int mib[] = { CTL_KERN, KERN_PROCARGS2, pid };
    size_t size = 0;
    if (sysctl(mib, 3, NULL, &size, NULL, 0) < 0) return -errno;
    if (size > room) return (int64_t)size;
    if (sysctl(mib, 3, out, &size, NULL, 0) < 0) return -errno;
    int argc;
    if (size <= sizeof argc) return -EIO;
    memcpy(&argc, out, sizeof argc);
    if (argc < 0) return -EIO;
    uint8_t *path = out + sizeof argc, *end = out + size;
    uint8_t *nul = memchr(path, 0, end - path);
    if (!nul) return -EIO;
    // Darwin pads the path to a word boundary. Skipping all zeros would eat an empty argv[0].
    size_t first = ((size_t)(nul - path) + sizeof(long)) & ~(sizeof(long) - 1);
    if (first > size - sizeof argc) return -EIO;
    uint8_t *args = path + first, *at = args;
    for (int i = 0; i < argc; i++) {
        nul = memchr(at, 0, end - at);
        if (!nul) return -EIO;
        at = nul + 1;
    }
    memmove(out, args, at - args);
    return at - args;
}

// The direct children of `pid`, in `out`: how many, or `-errno` (`-EOVERFLOW` when `out` cannot
// hold them all, so no partial answer pretends to be whole).
int32_t omb_utils_proc_children(int32_t pid, int32_t *out, size_t room) {
    int mib[4] = { CTL_KERN, KERN_PROC, KERN_PROC_ALL, 0 };
    size_t bytes = 0;
    if (sysctl(mib, 3, NULL, &bytes, NULL, 0) != 0) return -errno;
    bytes += 64 * sizeof(struct kinfo_proc);
    struct kinfo_proc *all = malloc(bytes);
    if (!all) return -ENOMEM;
    if (sysctl(mib, 3, all, &bytes, NULL, 0) != 0) {
        int error = errno;
        free(all);
        return -error;
    }
    size_t n = bytes / sizeof *all;
    size_t count = 0;
    int error = 0;
    for (size_t i = 0; i < n; i++) {
        if (all[i].kp_eproc.e_ppid != pid) continue;
        if (count == room) { error = EOVERFLOW; break; }
        out[count++] = all[i].kp_proc.p_pid;
    }
    free(all);
    return error ? -error : (int32_t)count;
}

#else
// The fields of `/proc/<pid>/stat` after the command name: state, parent, ..., start time.
static int util_stat(pid_t pid, char *state, long long *parent, unsigned long long *started, int32_t *foreground) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%ld/stat", (long)pid);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return errno;
    char buf[4096];
    ssize_t n = read(fd, buf, sizeof buf - 1);
    int error = n < 0 ? errno : 0;
    close(fd);
    if (n <= 0) return error ? error : ESRCH;
    buf[n] = 0;
    char *past = strrchr(buf, ')');
    if (!past) return ESRCH;
    // field 1 and 2 are pid and (comm); `past` is at field 3.
    int field = 3;
    char *save = NULL;
    for (char *tok = strtok_r(past + 2, " ", &save); tok; tok = strtok_r(NULL, " ", &save), field++) {
        if (field == 3) *state = tok[0];
        if (field == 4) *parent = strtoll(tok, NULL, 10);
        if (field == 8 && foreground) *foreground = (int32_t)strtol(tok, NULL, 10);
        if (field == 22) { *started = strtoull(tok, NULL, 10); return 0; }
    }
    return ESRCH;
}

int32_t omb_utils_proc_foreground(int32_t pid) {
    char state; long long parent; unsigned long long started;
    int32_t foreground = 0;
    int error = util_stat(pid, &state, &parent, &started, &foreground);
    if (error) return -error;
    return foreground > 0 ? foreground : -ENOTTY;
}

static int64_t util_proc_bytes(pid_t pid, const char *file, uint8_t *out, size_t room) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%ld/%s", (long)pid, file);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -errno;
    size_t used = 0;
    int error = 0;
    while (used < room) {
        ssize_t n = read(fd, out + used, room - used);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) error = errno;
        if (n <= 0) break;
        used += n;
    }
    if (close(fd) < 0 && !error) error = errno;
    if (error) return -error;
    return (int64_t)(used == room ? room * 2 : used);
}

int32_t omb_utils_proc_name(int32_t pid, uint8_t *out, size_t room) {
    int64_t n = util_proc_bytes(pid, "comm", out, room);
    if (n <= 0) return n ? (int32_t)n : -ESRCH;
    if ((size_t)n > room) return -ERANGE;
    return (int32_t)n - (out[n - 1] == '\n');
}

int64_t omb_utils_proc_args(int32_t pid, uint8_t *out, size_t room) {
    return util_proc_bytes(pid, "cmdline", out, room);
}

int32_t omb_utils_proc_parent(int32_t pid) {
    char state; long long parent = 0; unsigned long long started;
    int error = util_stat(pid, &state, &parent, &started, NULL);
    return error ? -error : (int32_t)parent;
}

int64_t omb_utils_proc_start(int32_t pid) {
    char state; long long parent; unsigned long long started = 0;
    int error = util_stat(pid, &state, &parent, &started, NULL);
    return error ? -error : (int64_t)started;
}

// The state letter of `/proc/<pid>/stat` ('S', 'T', 'Z', ...), or `-errno`.
int32_t omb_utils_proc_state(int32_t pid) {
    char state = 0; long long parent; unsigned long long started;
    int error = util_stat(pid, &state, &parent, &started, NULL);
    return error ? -error : (int32_t)(uint8_t)state;
}

int32_t omb_utils_proc_children(int32_t pid, int32_t *out, size_t room) {
    // The whole table: `/proc` holds no per-process list the kernel fills directly.
    DIR *dir = opendir("/proc");
    if (!dir) return -errno;
    size_t count = 0;
    int error = 0;
    struct dirent *entry;
    char *end;
    while (!error && (entry = readdir(dir))) {
        long number = strtol(entry->d_name, &end, 10);
        if (number <= 0 || number > INT32_MAX || *end != 0 || (int32_t)number == pid) continue;
        char state; long long parent = 0; unsigned long long started;
        if (util_stat((pid_t)number, &state, &parent, &started, NULL) != 0) continue;
        if ((int32_t)parent != pid) continue;
        if (count == room) { error = EOVERFLOW; break; }
        out[count++] = (int32_t)number;
    }
    closedir(dir);
    return error ? -error : (int32_t)count;
}
#endif

#if defined(__APPLE__)
// Names the calling thread; macOS names no process, so `ps` still shows the program.
#endif
int32_t omb_utils_thread_name(const uint8_t *name, size_t len) {
#if defined(__APPLE__)
    char hold[64];
    size_t n = len < sizeof hold - 1 ? len : sizeof hold - 1;
    memcpy(hold, name, n);
    hold[n] = 0;
    int error = pthread_setname_np(hold);
    return error ? -error : 0;
#else
    char hold[16];
    size_t n = len < sizeof hold - 1 ? len : sizeof hold - 1;
    memcpy(hold, name, n);
    hold[n] = 0;
    int error = pthread_setname_np(pthread_self(), hold);
    return error ? -error : 0;
#endif
}

// The calling thread's name, NUL-ended in `out` when it fits (`-ENAMETOOLONG` else).
int32_t omb_utils_thread_name_of(uint8_t *out, size_t len) {
#if defined(__APPLE__)
    char hold[64];
    int error = pthread_getname_np(pthread_self(), hold, sizeof hold);
    if (error) return -error;
#else
    char hold[16];
    int error = pthread_getname_np(pthread_self(), hold, sizeof hold);
    if (error) return -error;
#endif
    size_t n = strlen(hold) + 1;
    if (n > len) return -ENAMETOOLONG;
    memcpy(out, hold, n);
    return 0;
}

// Opens a pseudo-terminal for the terminal guard tests.
int32_t omb_utils_openpty(uint8_t *name, size_t len) {
    int master = -1, slave = -1, error = 0;
#if defined(__APPLE__)
    if (openpty(&master, &slave, NULL, NULL, NULL) < 0) return -errno;
    if (darwin_set_flags(master, O_CLOEXEC | O_NONBLOCK) < 0) error = errno;
#else
    master = posix_openpt(O_RDWR | O_CLOEXEC | O_NONBLOCK);
    if (master < 0) return -errno;
    if (grantpt(master) < 0 || unlockpt(master) < 0) error = errno;
    if (!error) {
        char *path = ptsname(master);
        if (!path) error = errno;
        else { slave = open(path, O_RDWR | O_CLOEXEC); if (slave < 0) error = errno; }
    }
#endif
    if (!error) error = ttyname_r(slave, (char *)name, len);
    if (slave >= 0 && close(slave) < 0 && !error) error = errno;
    if (error) { close(master); return -error; }
    return master;
}

enum { DETACHED = 1, SUBREAPER = 2, STDIN_PIPE = 4 };

struct plan {
    const char *path;
    char *const *argv;
    char *const *envp;
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attributes;
};

#if defined(__APPLE__)
// What the supervisor closes and scans, prepared before the fork because the forked child may only
// safely use async-signal-safe calls and memory.
struct util_seen {
    pid_t pid;
    struct timeval started;
    int sent, watched;
};

struct util_kit {
    int *fds;
    size_t nfds;
    struct kinfo_proc *table;
    size_t room;
    int *first, *next;          // chains of children keyed by parent pid
    unsigned char *known;      // table entries already in the queue
    struct util_seen *seen;     // live identities, also after reparenting
};

// The descriptors this process holds, for `util_kit`.
static int util_open_fds(struct util_kit *kit) {
    int bytes = proc_pidinfo(getpid(), PROC_PIDLISTFDS, 0, NULL, 0);
    if (bytes <= 0) return bytes < 0 ? errno : EIO;
    size_t room = 2 * (size_t)bytes + 64 * sizeof(struct proc_fdinfo);
    struct proc_fdinfo *all = malloc(room);
    if (!all) return ENOMEM;
    int got = proc_pidinfo(getpid(), PROC_PIDLISTFDS, 0, all, (int)room);
    int error = errno;
    if (got <= 0) {
        free(all);
        return error ? error : EIO;
    }
    if ((size_t)got >= room) { free(all); return EOVERFLOW; }
    size_t count = (size_t)got / sizeof *all;
    int *fds = malloc(count * sizeof *fds);
    if (!fds) {
        free(all);
        return ENOMEM;
    }
    for (size_t i = 0; i < count; i++) fds[i] = all[i].proc_fd;
    free(all);
    kit->fds = fds;
    kit->nfds = count;
    return 0;
}

// Size for the system limit, not the number of processes at the instant of fork.
static int util_table_alloc(struct util_kit *kit) {
    int mib[] = { CTL_KERN, KERN_MAXPROC };
    int limit;
    size_t size = sizeof limit;
    if (sysctl(mib, 2, &limit, &size, NULL, 0) < 0) return errno;
    if (limit <= 0 || limit > INT_MAX / 2) return EOVERFLOW;
    size_t room = kit->room = (size_t)limit + 16;
    kit->table = calloc(room, sizeof *kit->table);
    kit->first = malloc(room * sizeof *kit->first);
    kit->next = malloc(room * sizeof *kit->next);
    kit->known = malloc(room);
    kit->seen = calloc(room, sizeof *kit->seen);
    return kit->table && kit->first && kit->next && kit->known && kit->seen ? 0 : ENOMEM;
}

static volatile sig_atomic_t util_stopped;
static void util_stop_handler(int sig) {
    if (sig == SIGUSR2 || !util_stopped) util_stopped = sig;
}

// A watch is only a wakeup, never evidence of ancestry. A missed registration costs
// at most one timer interval. No handle registry or allocator is used in the child.
static int util_watch(int kq, pid_t pid) {
    if (kq < 0) return 0;
    struct kevent reg;
    EV_SET(&reg, (uintptr_t)pid, EVFILT_PROC, EV_ADD | EV_CLEAR, NOTE_FORK | NOTE_EXIT, 0, NULL);
    int rc;
    do rc = kevent(kq, &reg, 1, NULL, 0, NULL); while (rc < 0 && errno == EINTR);
    return rc == 0;
}

static int util_same(const struct util_seen *p, const struct kinfo_proc *kp) {
    return kp->kp_proc.p_pid == p->pid && darwin_same_start(kp->kp_proc.p_starttime, p->started);
}

// Keep a known identity on a transient error. Neither an exit event for a reused
// number nor a failed table read proves that this process has ended.
static size_t util_live(struct util_seen *seen, size_t len) {
    size_t live = 0;
    for (size_t i = 0; i < len; i++) {
        struct kinfo_proc kp;
        int error = darwin_kinfo(seen[i].pid, &kp);
        if (error == ESRCH || (!error && (kp.kp_proc.p_stat == SZOMB || !util_same(&seen[i], &kp)))) continue;
        seen[live++] = seen[i];
    }
    return live;
}

// The only root is our unreaped command. Old entries remain roots even after
// reparenting to launchd. Each new edge needs a current child and then a current
// parent: a snapshot can straddle a pid being reused. Never infer ancestry from
// a process group, a session, or an unverified chain of numbers.
static size_t util_scan_descendants(const struct util_kit *kit, size_t len, int kq, int *retry) {
    int mib[] = { CTL_KERN, KERN_PROC, KERN_PROC_ALL };
    size_t bytes = kit->room * sizeof *kit->table;
    *retry = 1;
    if (sysctl(mib, 3, kit->table, &bytes, NULL, 0) < 0) return len;
    *retry = 0;
    size_t n = bytes / sizeof *kit->table;
    // Mark known rows by pid, then reuse the index for the children of each pid.
    memset(kit->known, 0, n);
    memset(kit->first, -1, kit->room * sizeof *kit->first);
    for (size_t i = 0; i < len; i++) {
        size_t bucket = (unsigned)kit->seen[i].pid % kit->room;
        kit->next[i] = kit->first[bucket];
        kit->first[bucket] = (int)i;
    }
    for (size_t i = 0; i < n; i++) {
        size_t bucket = (unsigned)kit->table[i].kp_proc.p_pid % kit->room;
        for (int j = kit->first[bucket]; j >= 0; j = kit->next[j]) {
            if (util_same(&kit->seen[j], &kit->table[i])) { kit->known[i] = 1; break; }
        }
    }
    memset(kit->first, -1, kit->room * sizeof *kit->first);
    for (size_t i = 0; i < n; i++) {
        size_t bucket = (unsigned)kit->table[i].kp_eproc.e_ppid % kit->room;
        kit->next[i] = kit->first[bucket];
        kit->first[bucket] = (int)i;
    }
    for (size_t i = 0; i < len; i++) {
        const struct util_seen *parent = &kit->seen[i];
        size_t bucket = (unsigned)parent->pid % kit->room;
        for (int j = kit->first[bucket]; j >= 0; j = kit->next[j]) {
            const struct kinfo_proc *row = &kit->table[j];
            if (kit->known[j] || row->kp_eproc.e_ppid != parent->pid || row->kp_proc.p_stat == SZOMB) continue;
            pid_t pid = row->kp_proc.p_pid;
            if (pid <= 1 || pid == getpid() || row->kp_proc.p_starttime.tv_sec <= 0 || len == kit->room) continue;
            struct util_seen child = { .pid = pid, .started = row->kp_proc.p_starttime };
            struct kinfo_proc now;
            if (darwin_kinfo(pid, &now) || !util_same(&child, &now) || now.kp_proc.p_stat == SZOMB ||
                now.kp_eproc.e_ppid != parent->pid || (now.kp_proc.p_flag & P_TRACED)) continue;
            if (darwin_kinfo(parent->pid, &now) || !util_same(parent, &now)) continue;
            kit->known[j] = 1;
            child.watched = util_watch(kq, pid);
            kit->seen[len++] = child;
            // It could have forked between the snapshot and registration.
            *retry = 1;
        }
    }
    return len;
}

// Take the token first. If the start still matches afterwards it cannot name a
// later process. An exec may invalidate it; retry on the next wake, never by pid.
static void util_end_seen(struct util_seen *seen, size_t len, int sig) {
    while (len) {
        struct util_seen *p = &seen[--len];
        if (p->sent == sig) continue;
        audit_token_t token;
        struct kinfo_proc kp;
        if (!darwin_audit_token(p->pid, &token) || darwin_kinfo(p->pid, &kp) ||
            !util_same(p, &kp) || kp.kp_proc.p_stat == SZOMB) continue;
        if (proc_signal_with_audittoken(&token, sig) == 0) p->sent = sig;
    }
}

// An exit alone needs only waitpid and the live identity checks, not a table scan.
// A working set of watches needs just a slow backup timer. Batch fork bursts and
// impose a pause even on a broken kqueue.
static int util_pause(int kq, int covered, int recheck) {
    // After NOTE_EXIT the process may not be waitable yet. Check once more
    // promptly even if no other event arrives.
    struct timespec tick = { 0, recheck ? 5000000 : 100000000 };
    if (kq >= 0) {
        struct timespec backup = { 1, 0 };
        struct kevent events[64];
        int n = kevent(kq, NULL, 0, events, 64, covered ? &backup : &tick);
        if (!n) return 1;
        if (n > 0) {
            int scan = 0;
            for (int i = 0; i < n; i++) {
                if ((events[i].flags & EV_ERROR) ||
                    (events[i].filter == EVFILT_PROC && (events[i].fflags & NOTE_FORK))) scan = 1;
            }
            if (!scan) return 0;
            tick.tv_nsec = 5000000;
        } else if (errno == EINTR) {
            tick.tv_nsec = 5000000;
        }
    }
    while (nanosleep(&tick, &tick) < 0 && errno == EINTR) {}
    return 1;
}
#endif

// Runs in the forked supervisor, where only async-signal-safe calls are allowed. It starts the
// command, reports the outcome on `report`, reaps whatever becomes its child until nothing is
// left, and ends as the command did.
#if defined(__APPLE__)
static _Noreturn void supervise(const struct plan *plan, int detached, int report, const struct util_kit *kit)
#else
static _Noreturn void supervise(const struct plan *plan, int detached, int report)
#endif
{
    struct sigaction fallback = { .sa_handler = SIG_DFL };
    for (int signal = 1; signal < NSIG; signal++) sigaction(signal, &fallback, NULL);
    sigset_t none;
    sigemptyset(&none);
#if defined(__APPLE__)
    // There is no PR_SET_CHILD_SUBREAPER: orphans go to init. Instead SIGTERM asks the supervisor
    // to end everything it watched below the command before it ends itself.
    struct sigaction ask = { .sa_handler = util_stop_handler };
    sigfillset(&ask.sa_mask);
    int failure = 0;
    if (sigaction(SIGTERM, &ask, NULL) < 0 || sigaction(SIGUSR2, &ask, NULL) < 0 ||
        sigprocmask(SIG_SETMASK, &none, NULL) < 0) failure = errno;
    pid_t command = -1;
#else
    sigprocmask(SIG_SETMASK, &none, NULL);
    prctl(PR_SET_NAME, "omb-subreaper");
    pid_t command = -1;
    int failure = prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) < 0 ? errno : 0;
#endif
    if (!failure && detached && setsid() < 0) failure = errno;
    if (!failure) failure = posix_spawn(&command, plan->path, &plan->actions, &plan->attributes, plan->argv, plan->envp);
#if defined(__APPLE__)
    // Close inherited descriptors before opening the kqueue. A descriptor from
    // the pre-fork list may have been closed by another thread before fork.
    for (size_t i = 0; i < kit->nfds; i++) if (kit->fds[i] != report) close(kit->fds[i]);
    int kq = kqueue();
    int command_watch = 0, signal_watch = 0;
    if (!failure) {
        command_watch = util_watch(kq, command);
        // Also wake if a request arrives between checking the flag and sleeping.
        if (kq >= 0) {
            struct kevent requests[2];
            EV_SET(requests, SIGTERM, EVFILT_SIGNAL, EV_ADD | EV_CLEAR, 0, 0, NULL);
            EV_SET(requests + 1, SIGUSR2, EVFILT_SIGNAL, EV_ADD | EV_CLEAR, 0, 0, NULL);
            int rc;
            do rc = kevent(kq, requests, 2, NULL, 0, NULL); while (rc < 0 && errno == EINTR);
            signal_watch = rc == 0;
        }
    }
    ssize_t sent;
    do sent = write(report, &failure, sizeof failure); while (sent < 0 && errno == EINTR);
    close(report);
    if (failure) _exit(127);
    if (sent != sizeof failure) util_stopped = SIGUSR2;
    size_t len = 0;
    int ending = 1, command_done = 0;
    int scan = 1, retry = 0, previous_request = 0;
    for (;;) {
        if (!command_done) {
            int status;
            pid_t ended;
            do ended = waitpid(command, &status, WNOHANG); while (ended < 0 && errno == EINTR);
            if (ended == command) {
                command_done = 1;
                ending = WIFSIGNALED(status) ? 128 + WTERMSIG(status) : WEXITSTATUS(status);
            } else if (ended < 0 && errno == ECHILD) command_done = 1;
        }
        len = util_live(kit->seen, len);
        if (!command_done && !len) {
            // The command cannot lose its number until we reap it.
            struct kinfo_proc kp;
            if (!darwin_kinfo(command, &kp) && kp.kp_eproc.e_ppid == getpid() &&
                kp.kp_proc.p_starttime.tv_sec > 0 && kp.kp_proc.p_stat != SZOMB)
                kit->seen[len++] = (struct util_seen){ command, kp.kp_proc.p_starttime, 0, command_watch };
            scan = 1;
        }
        if (command_done && !len) {
            if (!util_stopped) _exit(ending);
            int sig = util_stopped == SIGUSR2 ? SIGKILL : SIGTERM;
            if (sig == SIGTERM) sigaction(sig, &fallback, NULL);
            kill(getpid(), sig);
            _exit(128 + sig);
        }
        int request = util_stopped;
        if (len && (scan || request != previous_request)) len = util_scan_descendants(kit, len, kq, &retry);
        // A new request needs its own snapshot before the first signal.
        if (request != util_stopped) continue;
        if (request) util_end_seen(kit->seen, len, request == SIGUSR2 ? SIGKILL : SIGTERM);
        previous_request = request;
        int covered = signal_watch && len && !retry && !request;
        for (size_t i = 0; covered && i < len; i++) covered = kit->seen[i].watched;
        scan = util_pause(kq, covered && scan, !scan);
    }
#else
    while (write(report, &failure, sizeof failure) < 0 && errno == EINTR) {}
    // Holding a copy of a descriptor would keep pipes open and locks held.
    close_range(0, ~0U, 0);
    if (failure) _exit(127);
    int ending = 1;
    for (;;) {
        int status;
        pid_t ended = waitpid(-1, &status, 0);
        if (ended < 0 && errno == EINTR) continue;
        if (ended < 0) _exit(ending);
        if (ended == command) ending = WIFSIGNALED(status) ? 128 + WTERMSIG(status) : WEXITSTATUS(status);
    }
#endif
}

static int start_supervised(const struct plan *plan, int detached, pid_t *pid) {
    int report[2];
    if (util_pipe2(report, O_CLOEXEC) < 0) return errno;
#if defined(__APPLE__)
    struct util_kit kit = { 0 };
    int failure = util_open_fds(&kit);
    if (!failure) failure = util_table_alloc(&kit);
#else
    int failure = 0;
#endif
    // No handler of this process may run in the child before the child resets them.
    sigset_t all, before;
    sigfillset(&all);
#if defined(__APPLE__)
    int masked = pthread_sigmask(SIG_SETMASK, &all, &before);
    if (!failure) failure = masked;
#else
    pthread_sigmask(SIG_SETMASK, &all, &before);
#endif
    pid_t child = failure ? -1 : util_fork();
    if (child < 0 && !failure) failure = errno;
#if defined(__APPLE__)
    if (child == 0) supervise(plan, detached, report[1], &kit);
    free(kit.fds);
    free(kit.table);
    free(kit.first);
    free(kit.next);
    free(kit.known);
    free(kit.seen);
    if (!masked) pthread_sigmask(SIG_SETMASK, &before, NULL);
#else
    if (child == 0) supervise(plan, detached, report[1]);
    pthread_sigmask(SIG_SETMASK, &before, NULL);
#endif
    close(report[1]);
    if (!failure) {
        ssize_t got;
        do got = read(report[0], &failure, sizeof failure);
        while (got < 0 && errno == EINTR);
        if (got != (ssize_t)sizeof failure) failure = ECHILD;
        if (failure)
            while (waitpid(child, NULL, 0) < 0 && errno == EINTR) {}
    }
    close(report[0]);
#if defined(__APPLE__)
    *pid = failure ? -1 : child;
#else
    *pid = child;
#endif
    return failure;
}

// A close-on-exec pipe whose ends are above the standard descriptors, so the child's `dup2` calls
// cannot overwrite one another's sources.
static int high_pipe(int ends[2]) {
    int low[2];
    if (util_pipe2(low, O_CLOEXEC) < 0) return errno;
    int failure = 0;
    for (int i = 0; i < 2; i++) {
        ends[i] = fcntl(low[i], F_DUPFD_CLOEXEC, 3);
        if (ends[i] < 0 && !failure) failure = errno;
        close(low[i]);
    }
    if (failure)
        for (int i = 0; i < 2; i++)
            if (ends[i] >= 0) close(ends[i]);
    return failure;
}

// The NUL-ended strings in `bytes` as an array for `exec`, or NULL without memory.
static char **string_array(const uint8_t *bytes, size_t len) {
    size_t count = 0;
    for (size_t i = 0; i < len; i++) count += bytes[i] == 0;
    char **array = malloc((count + 1) * sizeof *array);
    if (!array) return NULL;
    size_t at = 0;
    for (size_t i = 0; i < count; i++) {
        array[i] = (char *)bytes + at;
        at += strlen(array[i]) + 1;
    }
    array[count] = NULL;
    return array;
}

// Starts `path` with its output on pipes. `out` gets this process's ends: standard input (-1
// without `STDIN_PIPE`, when the child reads /dev/null), output and error, all non-blocking.
int32_t omb_utils_spawn(const uint8_t *path_bytes, const uint8_t *args, size_t args_len, const uint8_t *vars, size_t vars_len,
                        const uint8_t *cwd_bytes, int32_t flags, int32_t *out) {
    const char *path = (const char *)path_bytes, *cwd = (const char *)cwd_bytes;
    char **argv = string_array(args, args_len), **envp = string_array(vars, vars_len);
    int pipes[3][2] = { { -1, -1 }, { -1, -1 }, { -1, -1 } };
    int failure = argv && envp ? 0 : ENOMEM;
    for (int i = flags & STDIN_PIPE ? 0 : 1; i < 3 && !failure; i++) {
        failure = high_pipe(pipes[i]);
        if (failure) pipes[i][0] = pipes[i][1] = -1;
    }
    struct plan plan = { .path = path, .argv = argv, .envp = envp };
#if defined(__APPLE__)
    int actions_error = posix_spawn_file_actions_init(&plan.actions);
    int attr_error = posix_spawnattr_init(&plan.attributes);
    if (!failure) failure = actions_error ? actions_error : attr_error;
#else
    posix_spawn_file_actions_init(&plan.actions);
    posix_spawnattr_init(&plan.attributes);
#endif
    if (!(flags & STDIN_PIPE)) {
        if (!failure) failure = posix_spawn_file_actions_addopen(&plan.actions, 0, "/dev/null", O_RDONLY, 0);
    } else if (!failure) {
        failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[0][0], 0);
    }
    if (!failure) failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[1][1], 1);
    if (!failure) failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[2][1], 2);
#if defined(__APPLE__)
#if __ENVIRONMENT_MAC_OS_X_VERSION_MIN_REQUIRED__ >= 260000
    if (!failure && cwd[0]) failure = posix_spawn_file_actions_addchdir(&plan.actions, cwd);
#else
    if (!failure && cwd[0]) failure = posix_spawn_file_actions_addchdir_np(&plan.actions, cwd);
#endif
    for (int i = 0; i < 3 && !failure; i++) {
        int mine = pipes[i][i == 0 ? 1 : 0];
        if (mine >= 0 && darwin_set_flags(mine, O_NONBLOCK) < 0) failure = errno;
    }
#else
    if (!failure && cwd[0]) failure = posix_spawn_file_actions_addchdir_np(&plan.actions, cwd);
#endif
    sigset_t none, all;
    sigemptyset(&none);
    sigfillset(&all);
#if defined(__APPLE__)
    if (!failure) failure = posix_spawnattr_setsigmask(&plan.attributes, &none);
    if (!failure) failure = posix_spawnattr_setsigdefault(&plan.attributes, &all);
#else
    posix_spawnattr_setsigmask(&plan.attributes, &none);
    posix_spawnattr_setsigdefault(&plan.attributes, &all);
#endif
    short bits = POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF;
    if ((flags & DETACHED) && !(flags & SUBREAPER)) bits |= POSIX_SPAWN_SETSID;
#if defined(__APPLE__)
    if (!failure) failure = posix_spawnattr_setflags(&plan.attributes, bits);
#else
    posix_spawnattr_setflags(&plan.attributes, bits);
#endif
    pid_t pid = -1;
    if (!failure) {
        failure = flags & SUBREAPER ? start_supervised(&plan, flags & DETACHED, &pid)
                                    : posix_spawn(&pid, path, &plan.actions, &plan.attributes, argv, envp);
    }
#if defined(__APPLE__)
    if (!actions_error) posix_spawn_file_actions_destroy(&plan.actions);
    if (!attr_error) posix_spawnattr_destroy(&plan.attributes);
#else
    posix_spawn_file_actions_destroy(&plan.actions);
    posix_spawnattr_destroy(&plan.attributes);
#endif
    free(argv);
    free(envp);
    for (int i = 0; i < 3; i++) {
        int mine = pipes[i][i == 0 ? 1 : 0], theirs = pipes[i][i == 0 ? 0 : 1];
        if (theirs >= 0) close(theirs);
        if (failure && mine >= 0) close(mine);
#if !defined(__APPLE__)
        if (!failure && mine >= 0) fcntl(mine, F_SETFL, O_NONBLOCK);
#endif
        out[i] = failure ? -1 : mine;
    }
    return failure ? -failure : pid;
}

// When the file was created, in nanoseconds since 1970; 0 when the filesystem does not say.
int64_t omb_utils_birth_ns(const char *path) {
#if defined(__APPLE__)
    struct stat st;
    if (stat(path, &st) < 0) return -errno;
    return (int64_t)st.st_birthtimespec.tv_sec * INT64_C(1000000000) + st.st_birthtimespec.tv_nsec;
#else
    struct statx st;
    if (statx(AT_FDCWD, path, 0, STATX_BTIME, &st) < 0) return -errno;
    return st.stx_mask & STATX_BTIME ? st.stx_btime.tv_sec * INT64_C(1000000000) + st.stx_btime.tv_nsec : 0;
#endif
}

// The device of the terminal on standard input, without its NUL.
int64_t omb_utils_input_terminal(uint8_t *out, size_t len) {
    int failed = ttyname_r(0, (char *)out, len);
    return failed ? -failed : (int64_t)strlen((char *)out);
}

// The file of the running program without its NUL, by the name it has now.
int64_t omb_utils_running_image(uint8_t *out, size_t len) {
#if defined(__APPLE__)
    int n = proc_pidpath(getpid(), out, (uint32_t)len);
    return n > 0 ? n : -errno;
#else
    ssize_t n = readlink("/proc/self/exe", (char *)out, len);
    return n < 0 ? -errno : n;
#endif
}

// The release of the kernel as `uname` has it.
int64_t omb_utils_kernel_release(uint8_t *out, size_t len) {
    struct utsname name;
    if (uname(&name) != 0) return -errno;
    size_t used = strlen(name.release);
    if (used > len) return -ERANGE;
    memcpy(out, name.release, used);
    return (int64_t)used;
}

// 1 for the first call with `key` in this process, else 0. It remembers 64 keys; any beyond count as seen.
int32_t omb_utils_first_time(uint64_t key) {
    static _Atomic uint64_t seen[64];
    // 0 marks a free place.
    if (key == 0) key = 1;
    for (int i = 0; i < 64; i++) {
        uint64_t found = 0;
        if (atomic_compare_exchange_strong(&seen[i], &found, key)) return 1;
        if (found == key) return 0;
    }
    return 0;
}
