// The host calls `process_table`, `ptree` and `file_lock` need that Blood's std does not offer:
// pidfds, process groups, abstract sockets, and starting a command under a supervisor that adopts
// its orphans. `sqlite` needs the birth time of a file. Everything answers `>= 0`, or `-errno`.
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
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <pthread.h>
#include <sys/event.h>
#else
#include <sys/eventfd.h>
#include <sys/pidfd.h>
#include <sys/prctl.h>
#endif

#if defined(__APPLE__)
static pthread_mutex_t util_pidfd_lock = PTHREAD_MUTEX_INITIALIZER;
struct util_pidfd_slot { int fd; pid_t pid; };
static struct util_pidfd_slot util_pidfd_slots[128];

static void util_pidfd_forget(int fd) {
    pthread_mutex_lock(&util_pidfd_lock);
    for (int i = 0; i < 128; i++) if (util_pidfd_slots[i].fd == fd) { util_pidfd_slots[i].fd = -1; break; }
    pthread_mutex_unlock(&util_pidfd_lock);
}

static int util_pipe2(int ends[2], int flags) {
    if (pipe(ends) != 0) return -1;
    for (int i = 0; i < 2; i++) {
        if (flags & O_CLOEXEC) fcntl(ends[i], F_SETFD, FD_CLOEXEC);
        if (flags & O_NONBLOCK) {
            int fl = fcntl(ends[i], F_GETFL, 0);
            if (fl >= 0) fcntl(ends[i], F_SETFL, fl | O_NONBLOCK);
        }
    }
    return 0;
}
#define util_pidfd_open(pid, flags) util_pidfd_open_impl(pid)
static int util_pidfd_open_impl(pid_t pid) {
    int kq = kqueue();
    if (kq < 0) return -1;
    struct kevent ev;
    EV_SET(&ev, (uintptr_t)pid, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT, 0, NULL);
    if (kevent(kq, &ev, 1, NULL, 0, NULL) < 0) { int e = errno; close(kq); errno = e; return -1; }
    fcntl(kq, F_SETFD, FD_CLOEXEC);
    pthread_mutex_lock(&util_pidfd_lock);
    for (int i = 0; i < 128; i++) {
        if (util_pidfd_slots[i].fd <= 0) { util_pidfd_slots[i].fd = kq; util_pidfd_slots[i].pid = pid; break; }
    }
    pthread_mutex_unlock(&util_pidfd_lock);
    return kq;
}
static int util_take_pending(sigset_t *set) {
    int got = 0;
    return sigwait(set, &got);
}
#define util_fork fork
#else
#define util_pipe2 pipe2
#define util_pidfd_open(pid, flags) pidfd_open(pid, flags)
static int util_take_pending(sigset_t *set) {
    struct timespec zero = {0, 0};
    return sigtimedwait(set, NULL, &zero);
}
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
#if defined(__APPLE__)
    pid_t pid = -1;
    pthread_mutex_lock(&util_pidfd_lock);
    for (int i = 0; i < 128; i++) if (util_pidfd_slots[i].fd == fd) { pid = util_pidfd_slots[i].pid; break; }
    pthread_mutex_unlock(&util_pidfd_lock);
    if (pid < 0) return -EBADF;
    int host = signal == 0 ? 0 : util_signal_to_host(signal);
    if (signal != 0 && host == 0) return -EINVAL;
    return kill(pid, host) < 0 ? -errno : 0;
#else
    return pidfd_send_signal(fd, signal, NULL, 0) < 0 ? -errno : 0;
#endif
}

// 1 once the process behind `fd` has exited, 0 while it runs. An unreadable answer counts as
// running, so a caller about to signal it does not give up.
int32_t omb_utils_pidfd_exited(int32_t fd) {
    struct pollfd p = { fd, POLLIN, 0 };
    int ready;
    do ready = poll(&p, 1, 0);
    while (ready < 0 && errno == EINTR);
    return ready > 0 && p.revents != 0;
}

int32_t omb_utils_close(int32_t fd) {
#if defined(__APPLE__)
    util_pidfd_forget(fd);
#endif
    return close(fd) < 0 ? -errno : 0;
}

int32_t omb_utils_getpgid(int32_t pid) {
    pid_t group = getpgid(pid);
    return group < 0 ? -errno : group;
}

int32_t omb_utils_kill(int32_t pid, int32_t signal) {
    int host = signal == 0 ? 0 : util_signal_to_host(signal);
    if (signal != 0 && host == 0) return -EINVAL;
    return kill(pid, host) < 0 ? -errno : 0;
}

// Whether some process has a datagram socket bound to the abstract name `name`.
int32_t omb_utils_abstract_bound(const uint8_t *name, size_t len) {
#if defined(__APPLE__)
    (void)name, (void)len;
    return 0;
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
        while (util_take_pending(&broken) < 0 && errno == EINTR) {}
    }
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    return answer;
}

int32_t omb_utils_eventfd(void) {
#if defined(__APPLE__)
    char name[PATH_MAX];
    const char *dir = getenv("TMPDIR");
    if (!dir || !*dir) dir = "/tmp";
    int written = snprintf(name, sizeof name, "%s/omb-bell-XXXXXX", dir);
    if (written < 0 || (size_t)written >= sizeof name) return -ENAMETOOLONG;
    int fd = mkstemp(name);
    if (fd < 0) return -errno;
    close(fd);
    unlink(name);
    if (mkfifo(name, 0600) != 0) return -errno;
    fd = open(name, O_RDWR | O_NONBLOCK | O_CLOEXEC);
    int failed = errno;
    unlink(name);
    return fd < 0 ? -failed : fd;
#else
    int fd = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
    return fd < 0 ? -errno : fd;
#endif
}

// The child's exit once `pid` has ended: its code, or 256 plus the signal that ended it. `-EAGAIN`
// while it runs.
int32_t omb_utils_reap(int32_t pid) {
    int status;
    pid_t got;
    do got = waitpid(pid, &status, WNOHANG);
    while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    if (got == 0) return -EAGAIN;
    return WIFSIGNALED(status) ? 256 + util_signal_from_host(WTERMSIG(status)) : WEXITSTATUS(status);
}

enum { DETACHED = 1, SUBREAPER = 2, STDIN_PIPE = 4 };

struct plan {
    const char *path;
    char *const *argv;
    char *const *envp;
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attributes;
};

// Runs in the forked supervisor, where only async-signal-safe calls are allowed. It starts the
// command, reports the outcome on `report`, reaps whatever becomes its child until nothing is
// left, and ends as the command did.
static _Noreturn void supervise(const struct plan *plan, int detached, int report) {
    struct sigaction fallback = { .sa_handler = SIG_DFL };
    for (int signal = 1; signal < NSIG; signal++) sigaction(signal, &fallback, NULL);
    sigset_t none;
    sigemptyset(&none);
    sigprocmask(SIG_SETMASK, &none, NULL);
#if defined(__APPLE__)
    pid_t command = -1;
    int failure = 0;
#else
    prctl(PR_SET_NAME, "omb-subreaper");
    pid_t command = -1;
    int failure = prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) < 0 ? errno : 0;
#endif
    if (!failure && detached && setsid() < 0) failure = errno;
    if (!failure) failure = posix_spawn(&command, plan->path, &plan->actions, &plan->attributes, plan->argv, plan->envp);
    while (write(report, &failure, sizeof failure) < 0 && errno == EINTR) {}
    // Holding a copy of a descriptor would keep pipes open and locks held.
#if defined(__APPLE__)
    for (int fd = 0; fd < getdtablesize(); fd++) close(fd);
#else
    close_range(0, ~0U, 0);
#endif
    if (failure) _exit(127);
    int ending = 1;
    for (;;) {
        int status;
        pid_t ended = waitpid(-1, &status, 0);
        if (ended < 0 && errno == EINTR) continue;
        if (ended < 0) _exit(ending);
        if (ended == command) ending = WIFSIGNALED(status) ? 128 + WTERMSIG(status) : WEXITSTATUS(status);
    }
}

static int start_supervised(const struct plan *plan, int detached, pid_t *pid) {
    int report[2];
    if (util_pipe2(report, O_CLOEXEC) < 0) return errno;
    // No handler of this process may run in the child before the child resets them.
    sigset_t all, before;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, &before);
    pid_t child = util_fork();
    int failure = child < 0 ? errno : 0;
    if (child == 0) supervise(plan, detached, report[1]);
    pthread_sigmask(SIG_SETMASK, &before, NULL);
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
    *pid = child;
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
    posix_spawn_file_actions_init(&plan.actions);
    posix_spawnattr_init(&plan.attributes);
    if (!(flags & STDIN_PIPE)) {
        if (!failure) failure = posix_spawn_file_actions_addopen(&plan.actions, 0, "/dev/null", O_RDONLY, 0);
    } else if (!failure) {
        failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[0][0], 0);
    }
    if (!failure) failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[1][1], 1);
    if (!failure) failure = posix_spawn_file_actions_adddup2(&plan.actions, pipes[2][1], 2);
    if (!failure && cwd[0]) failure = posix_spawn_file_actions_addchdir_np(&plan.actions, cwd);
    sigset_t none, all;
    sigemptyset(&none);
    sigfillset(&all);
    posix_spawnattr_setsigmask(&plan.attributes, &none);
    posix_spawnattr_setsigdefault(&plan.attributes, &all);
    short bits = POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF;
    if ((flags & DETACHED) && !(flags & SUBREAPER)) bits |= POSIX_SPAWN_SETSID;
    posix_spawnattr_setflags(&plan.attributes, bits);
    pid_t pid = -1;
    if (!failure) {
        failure = flags & SUBREAPER ? start_supervised(&plan, flags & DETACHED, &pid)
                                    : posix_spawn(&pid, path, &plan.actions, &plan.attributes, argv, envp);
    }
    posix_spawn_file_actions_destroy(&plan.actions);
    posix_spawnattr_destroy(&plan.attributes);
    free(argv);
    free(envp);
    for (int i = 0; i < 3; i++) {
        int mine = pipes[i][i == 0 ? 1 : 0], theirs = pipes[i][i == 0 ? 0 : 1];
        if (theirs >= 0) close(theirs);
        if (failure && mine >= 0) close(mine);
        if (!failure && mine >= 0) fcntl(mine, F_SETFL, O_NONBLOCK);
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
