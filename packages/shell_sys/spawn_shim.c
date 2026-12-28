// Starting programs, and what becomes of them.
//
// The child is made with `clone(CLONE_VM | CLONE_VFORK)`: it runs on a stack of its own in this
// process's memory while the calling thread waits for its exec, so nothing is copied however large
// this process is, and a failure is written straight into the caller's record. A child that opens
// its redirections itself may wait for another program there, so it is made with `_Fork` and
// reports on its own standard error instead.
//
// Between the two, `child_main` calls only async-signal-safe functions, takes no lock and allocates
// nothing: everything it needs is laid out before.
#include "shim.h"

#include <dirent.h>
#include <fcntl.h>
#include <pthread.h>
#if !defined(__APPLE__)
#include <sched.h>
#endif
#include <signal.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

void omb_shell_sys_install_filter(int sock);

enum { PLACE_INHERIT = 0, PLACE_GROUP = 1, PLACE_SESSION = 2 };
enum { STEP_OPEN = 0, STEP_DUP = 1, STEP_CLOSE = 2 };
enum { STACK = 64 * 1024 };

// The numbers of a spawn, in this order, before the lists.
struct plan {
    int32_t argc, envc;
    int32_t place, pgid;     // where the child goes; group 0 is one of its own
    int32_t umask;
    int32_t tty;             // the terminal its group takes, or -1
    int32_t raise_oom;       // whether to make it the out-of-memory killer's first pick
    int32_t filter_sock;     // where to send the listener of the change filter, or -1
    int32_t ignored_low, ignored_high;  // signals to ignore: bit n - 1 for signal n
    int32_t fds, closed, limits, steps;  // how many of each follow
    int32_t forked;          // whether it opens redirections itself
};

struct child {
    const struct plan *plan;
    const int32_t *lists;    // (target, source).., closed.., (resource, soft, hard).., steps..
    const char *path, *cwd;
    char **argv, **envp;
    const char *step_text;   // for each step what its messages begin with, an open's path before it
    const char *exec_diag;
    int error;               // set by a child that shares this memory
    int own_group;           // it could not join the group and leads one
    int report_fd;           // on macOS a forked child reports its error here
};

static size_t length(const char *text) {
    size_t n = 0;
    while (text[n] != 0) n++;
    return n;
}

static void say(const char *text) {
    size_t left = length(text);
    while (left > 0) {
        ssize_t n = write(2, text, left);
        if (n <= 0) return;
        text += n;
        left -= (size_t)n;
    }
}

// Ends a child that failed with `errno`. The caller of a spawn reads the error; a child on its own
// says it, behind `diag`, and exits with `status`.
static void __attribute__((noreturn)) fail(struct child *c, const char *diag, int status) {
    int error = errno;
    if (c->plan->forked) {
#if defined(__APPLE__)
        const char *text = strerror(error);
#else
        const char *text = strerrordesc_np(error);
#endif
        say(diag);
        say(text != NULL ? text : "Unknown error");
        say("\n");
        _exit(status);
    }
    c->error = error;
#if defined(__APPLE__)
    if (c->report_fd >= 0) {
        int32_t code = error;
        ssize_t ignored = write(c->report_fd, &code, sizeof code);
        (void)ignored;
    }
#endif
    _exit(127);
}

static void take_terminal(int tty) {
    sigset_t ttou, old;
    sigemptyset(&ttou);
    sigaddset(&ttou, SIGTTOU);
    sigprocmask(SIG_BLOCK, &ttou, &old);
    tcsetpgrp(tty, getpgrp());
    sigprocmask(SIG_SETMASK, &old, NULL);
}

// The first pick, by the largest value there is. The program's own children inherit it.
static void raise_oom_score(void) {
    int fd = open("/proc/self/oom_score_adj", O_WRONLY | O_CLOEXEC);
    if (fd < 0) return;
    ssize_t ignored = write(fd, "1000", 4);
    (void)ignored;
    close(fd);
}

static void place_child(struct child *c) {
    const struct plan *p = c->plan;
    if (p->place == PLACE_SESSION) {
        if (setsid() < 0) fail(c, c->exec_diag, 126);
    } else if (p->place == PLACE_GROUP && setpgid(0, p->pgid) != 0) {
        // The group emptied since the caller looked: lead one.
        if (p->pgid == 0 || errno != EPERM || setpgid(0, 0) != 0) fail(c, c->exec_diag, 126);
        c->own_group = 1;
    }
    if (p->tty >= 0) take_terminal(p->tty);
}

// Marks every descriptor above the standard three to be closed by the exec. This process may have been started with some
// that are not its own, such as the lock of a script: a program of the shell gets only what the shell gives it, and one
// that a waiting interpreter runs gets the same.
static void seal(void) {
#if defined(__APPLE__)
    DIR *dir = opendir("/dev/fd");
    if (dir == NULL) return;
    for (;;) {
        struct dirent *entry = readdir(dir);
        if (entry == NULL) break;
        const char *name = entry->d_name;
        if (*name < '0' || *name > '9') continue;
        int fd = 0;
        while (*name >= '0' && *name <= '9') fd = fd * 10 + (*name++ - '0');
        if (fd > 2) fcntl(fd, F_SETFD, FD_CLOEXEC);
    }
    closedir(dir);
#else
    if (syscall(SYS_close_range, 3u, ~0u, 4u /* CLOSE_RANGE_CLOEXEC */) == 0) return;
    int dir = open("/proc/self/fd", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (dir < 0) return;
    _Alignas(8) char room[4096];
    for (;;) {
        long n = syscall(SYS_getdents64, dir, room, sizeof room);
        if (n <= 0) break;
        for (long at = 0; at < n;) {
            unsigned short size;
            memcpy(&size, room + at + 16, sizeof size);
            const char *name = room + at + 19;
            if (*name >= '0' && *name <= '9') {
                int fd = 0;
                while (*name >= '0' && *name <= '9') fd = fd * 10 + (*name++ - '0');
                if (fd > 2) fcntl(fd, F_SETFD, FD_CLOEXEC);
            }
            at += size;
        }
    }
    close(dir);
#endif
}

// Puts each descriptor where the program wants it. Sources first move above every target, so no
// `dup2` overwrites one that is still to come.
static void install_fds(struct child *c, const int32_t *pairs) {
    const struct plan *p = c->plan;
    int floor = 3;
    for (int i = 0; i < p->fds; i++) if (pairs[2 * i] >= floor) floor = pairs[2 * i] + 1;
    int lifted[p->fds + 1];
    for (int i = 0; i < p->fds; i++) {
        lifted[i] = pairs[2 * i + 1];
        if (lifted[i] >= floor) continue;
        lifted[i] = fcntl(lifted[i], F_DUPFD_CLOEXEC, floor);
        if (lifted[i] < 0) fail(c, c->exec_diag, 126);
    }
    for (int i = 0; i < p->fds; i++) {
        if (dup2(lifted[i], pairs[2 * i]) < 0) fail(c, c->exec_diag, 126);
    }
}

static void set_signals(const struct plan *p) {
    uint64_t ignored = (uint32_t)p->ignored_low | (uint64_t)(uint32_t)p->ignored_high << 32;
    for (int n = 1; n <= 64; n++) {
        int host = shim_signal_to_host(n);
        if (host <= 0 || host == SIGKILL || host == SIGSTOP) continue;
        struct sigaction act;
        memset(&act, 0, sizeof act);
        act.sa_handler = (ignored >> (n - 1)) & 1 ? SIG_IGN : SIG_DFL;
        sigaction(host, &act, NULL);
    }
    // Only now may a signal that came meanwhile act, and it acts as on the program.
    sigset_t none;
    sigemptyset(&none);
    sigprocmask(SIG_SETMASK, &none, NULL);
}

static void apply_steps(struct child *c, const int32_t *step) {
    const char *text = c->step_text;
    for (int i = 0; i < c->plan->steps; i++) {
        switch (*step++) {
        case STEP_OPEN: {
            int flags = step[0], mode = step[1], count = step[2];
            const int32_t *targets = step + 3;
            const char *path = text;
            const char *diag = path + length(path) + 1;
            text = diag + length(diag) + 1;
            step += 3 + count;
            int fd = open(path, flags, (mode_t)mode);
            if (fd < 0) fail(c, diag, 1);
            int kept = 0;
            for (int t = 0; t < count; t++) {
                if (targets[t] == fd) kept = 1;
                else if (dup2(fd, targets[t]) < 0) fail(c, diag, 1);
            }
            if (!kept) close(fd);
            break;
        }
        case STEP_DUP:
            if (dup2(step[1], step[0]) < 0) fail(c, text, 1);
            text += length(text) + 1;
            step += 2;
            break;
        default:
            close(*step++);
        }
    }
}

static int child_main(void *arg) {
    struct child *c = arg;
    const struct plan *p = c->plan;
    const int32_t *pairs = c->lists;
    const int32_t *closed = pairs + 2 * p->fds;
    const int32_t *limits = closed + p->closed;
    place_child(c);
    if (chdir(c->cwd) != 0) fail(c, c->exec_diag, 126);
    seal();
    install_fds(c, pairs);
    for (int i = 0; i < p->closed; i++) close(closed[i]);
    umask((mode_t)p->umask);
    if (p->raise_oom) raise_oom_score();
    set_signals(p);
    for (int i = 0; i < p->limits; i++) {
        const int32_t *l = limits + 5 * i;
        struct rlimit limit = {
            .rlim_cur = (uint32_t)l[1] | (uint64_t)(uint32_t)l[2] << 32,
            .rlim_max = (uint32_t)l[3] | (uint64_t)(uint32_t)l[4] << 32,
        };
        if (setrlimit((int)l[0], &limit) != 0) fail(c, c->exec_diag, 126);
    }
    apply_steps(c, limits + 5 * p->limits);
    // Last, because the filter would see everything above.
    if (p->filter_sock >= 0) omb_shell_sys_install_filter(p->filter_sock);
    execve(c->path, c->argv, c->envp);
    fail(c, c->exec_diag, errno == ENOENT ? 127 : 126);
}

// Starts a program. `nums` is a `struct plan` and its lists; `text` holds, each ended by a NUL, the
// path, the working directory, the arguments, the environment, what an exec failure's message begins
// with, and the texts of the steps. Answers the pid; `own_group` tells that the child could not join
// its group and leads one.
int64_t omb_shell_sys_spawn(const int32_t *nums, size_t count, const uint8_t *text, size_t len, int32_t *own_group) {
    const struct plan *plan = (const struct plan *)nums;
    if (count < sizeof *plan / sizeof *nums || len == 0 || text[len - 1] != 0) return -EINVAL;
    size_t words = (size_t)plan->argc + (size_t)plan->envc + 2;
    char **pointers = malloc(words * sizeof *pointers);
    if (pointers == NULL) return -ENOMEM;
    struct child c = {.plan = plan, .lists = nums + sizeof *plan / sizeof *nums};
    const char *at = (const char *)text;
    c.path = at;
    at += length(at) + 1;
    c.cwd = at;
    at += length(at) + 1;
    c.argv = pointers;
    for (int i = 0; i < plan->argc; i++, at += length(at) + 1) c.argv[i] = (char *)at;
    c.argv[plan->argc] = NULL;
    c.envp = pointers + plan->argc + 1;
    for (int i = 0; i < plan->envc; i++, at += length(at) + 1) c.envp[i] = (char *)at;
    c.envp[plan->envc] = NULL;
    c.exec_diag = at;
    c.step_text = at + length(at) + 1;

    void *stack = MAP_FAILED;
    c.report_fd = -1;
#if !defined(__APPLE__)
    if (!plan->forked) {
        stack = mmap(NULL, STACK, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_STACK, -1, 0);
        if (stack == MAP_FAILED) {
            free(pointers);
            return -ENOMEM;
        }
    }
#endif
    // No handler of this process may run in the child, and no signal sent to it may get lost.
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_BLOCK, &all, &old);
    pid_t pid;
#if defined(__APPLE__)
    int report[2] = {-1, -1};
    if (!plan->forked && pipe(report) != 0) {
        int why = errno;
        pthread_sigmask(SIG_SETMASK, &old, NULL);
        free(pointers);
        return -why;
    }
    if (report[0] >= 0) {
        fcntl(report[0], F_SETFD, FD_CLOEXEC);
        fcntl(report[1], F_SETFD, FD_CLOEXEC);
    }
#endif
    if (plan->forked) {
        pid = shim_fork();
        if (pid == 0) child_main(&c);
    } else {
#if defined(__APPLE__)
        pid = fork();
        if (pid == 0) {
            close(report[0]);
            c.report_fd = report[1];
            child_main(&c);
        }
        if (pid >= 0) close(report[1]);
#else
        pid = clone(child_main, (char *)stack + STACK, CLONE_VM | CLONE_VFORK | SIGCHLD, &c);
#endif
    }
    int error = pid < 0 ? errno : c.error;
#if defined(__APPLE__)
    if (!plan->forked) {
        if (pid < 0) {
            if (report[0] >= 0) close(report[0]);
            error = errno;
        } else {
            int32_t reported = 0;
            ssize_t got;
            do { got = read(report[0], &reported, sizeof reported); } while (got < 0 && errno == EINTR);
            if (got == (ssize_t)sizeof reported) error = reported;
            close(report[0]);
        }
    }
#endif
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    if (stack != MAP_FAILED) munmap(stack, STACK);
    free(pointers);
    if (pid < 0) return -error;
    if (error) {
        while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
        return -error;
    }
    if (plan->place == PLACE_GROUP && plan->forked) {
        // Placed here too, so that a signal to the group cannot come before the child is in it.
        // Whichever of the two is first decides.
        if (setpgid(pid, plan->pgid) != 0 && plan->pgid != 0) setpgid(pid, 0);
        c.own_group = plan->pgid != 0 && getpgid(pid) == pid;
    }
#if defined(__APPLE__)
    if (!plan->forked && plan->place == PLACE_GROUP && plan->pgid != 0) {
        // The child has placed itself before it reported success; a join that failed left it
        // leading its own group, which the parent must know to signal it.
        if (getpgid(pid) == pid) c.own_group = 1;
    }
#endif
    *own_group = c.own_group;
    return pid;
}

// A state change as a number: what happened in the upper half (1 exited, 2 killed by a signal,
// 3 stopped, 4 continued), and the exit code or signal in the lower.
static int64_t change_of(const siginfo_t *info) {
    int64_t kind;
    switch (info->si_code) {
    case CLD_EXITED: kind = 1; break;
    case CLD_KILLED: case CLD_DUMPED: kind = 2; break;
    case CLD_STOPPED: kind = 3; break;
    case CLD_CONTINUED: kind = 4; break;
    default: return 0;
    }
    int status = info->si_status;
    if (kind == 2 || kind == 3 || kind == 4) status = shim_signal_from_host(status);
    return kind << 32 | (uint32_t)status;
}

// How child `pid` ended, leaving it to be reaped; 0 while it runs. A child someone else reaped has
// lost its status, and counts as exited with 127.
int64_t omb_shell_sys_exit_state(int32_t pid) {
    siginfo_t info;
    memset(&info, 0, sizeof info);
    while (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) != 0) {
        if (errno != EINTR) return (int64_t)1 << 32 | 127;
    }
    return info.si_pid == 0 ? 0 : change_of(&info);
}

struct watched { pid_t pid; int out; };

// Writes each stop and continue of a child into a pipe, which ends when the child has. A pidfd tells
// of exits only, and `SIGCHLD` belongs to the program around this library.
static void *watch_main(void *arg) {
    struct watched w = *(struct watched *)arg;
    free(arg);
#if defined(__APPLE__)
    // macOS waitid(WNOWAIT) reports the current state each time it is polled; remember the
    // last one reported so each stop and continue is written once.
    int last_code = 0;
    int last_status = 0;
    for (;;) {
        siginfo_t info;
        memset(&info, 0, sizeof info);
        if (waitid(P_PID, (id_t)w.pid, &info, WEXITED | WSTOPPED | WCONTINUED | WNOWAIT | WNOHANG) != 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (info.si_pid == 0) { usleep(10000); continue; }
        if (info.si_code == CLD_EXITED || info.si_code == CLD_KILLED || info.si_code == CLD_DUMPED) break;
        if (info.si_code == last_code && info.si_status == last_status) { usleep(10000); continue; }
        last_code = info.si_code;
        last_status = info.si_status;
        int64_t change = change_of(&info);
        ssize_t ignored = write(w.out, &change, sizeof change);
        (void)ignored;
    }
#else
    for (;;) {
        siginfo_t info;
        memset(&info, 0, sizeof info);
        if (waitid(P_PID, (id_t)w.pid, &info, WEXITED | WSTOPPED | WCONTINUED | WNOWAIT) != 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (info.si_code == CLD_EXITED || info.si_code == CLD_KILLED || info.si_code == CLD_DUMPED) break;
        // Take the report, which would come again otherwise. This never reaps.
        memset(&info, 0, sizeof info);
        if (waitid(P_PID, (id_t)w.pid, &info, WSTOPPED | WCONTINUED | WNOHANG) != 0 || info.si_pid == 0) {
            usleep(10000);
            continue;
        }
        int64_t change = change_of(&info);
        ssize_t ignored = write(w.out, &change, sizeof change);
        (void)ignored;
    }
#endif
    close(w.out);
    return NULL;
}

// Watches the stops of child `pid`; answers the read end of the pipe, which does not block. The
// child must not be reaped before the pipe has ended.
int64_t omb_shell_sys_watch_child(int32_t pid) {
    int ends[2];
    if (shim_pipe2(ends, O_CLOEXEC | O_NONBLOCK) != 0) return -errno;
    struct watched *w = malloc(sizeof *w);
    int failed = w == NULL ? ENOMEM : 0;
    if (!failed) {
        *w = (struct watched){pid, ends[1]};
        pthread_attr_t attr;
        pthread_t thread;
        pthread_attr_init(&attr);
        pthread_attr_setstacksize(&attr, 64 * 1024);
        pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
        // The thread takes no signal of this process.
        sigset_t all, old;
        sigfillset(&all);
        pthread_sigmask(SIG_BLOCK, &all, &old);
        failed = pthread_create(&thread, &attr, watch_main, w);
        pthread_sigmask(SIG_SETMASK, &old, NULL);
        pthread_attr_destroy(&attr);
    }
    if (failed) {
        free(w);
        close(ends[0]);
        close(ends[1]);
        return -failed;
    }
    return ends[0];
}

// The next change `watch_child` saw, 0 when there is none now, 1 when the child has ended.
int64_t omb_shell_sys_next_change(int32_t fd) {
    int64_t change;
    ssize_t n;
    do { n = read(fd, &change, sizeof change); } while (n < 0 && errno == EINTR);
    if (n == sizeof change) return change;
    return n < 0 && errno == EAGAIN ? 0 : 1;
}

// Reaps a child that has ended, or that `KILL` was sent to. `usage` gets its `struct rusage`.
int64_t omb_shell_sys_reap(int32_t pid, uint8_t *usage) {
    struct rusage ru;
    memset(&ru, 0, sizeof ru);
    int status = 0;
    pid_t got;
    do { got = wait4(pid, &status, 0, &ru); } while (got < 0 && errno == EINTR);
    memcpy(usage, &ru, sizeof ru);
    if (got >= 0) {
        if (WIFSIGNALED(status)) status = (status & ~0x7f) | shim_signal_from_host(WTERMSIG(status));
        else if (WIFSTOPPED(status)) status = (status & ~(0xff << 8)) | (shim_signal_from_host(WSTOPSIG(status)) << 8);
    }
    return got < 0 ? -errno : status;
}

_Static_assert(sizeof(struct rusage) == 144, "spawn.blood reads the fields of rusage at fixed places");

// A pipe closed on exec: the read end in the upper half, the write end in the lower. `ours` is the
// end that never blocks: 0 the read end, 1 the write end, 2 neither.
int64_t omb_shell_sys_pipe(int32_t ours) {
    int ends[2];
    if (shim_pipe2(ends, O_CLOEXEC) != 0) return -errno;
    if (ours != 2) fcntl(ends[ours], F_SETFL, fcntl(ends[ours], F_GETFL) | O_NONBLOCK);
    return (int64_t)ends[0] << 32 | ends[1];
}

// A pair of connected stream sockets closed on exec; the one in the upper half never blocks.
int64_t omb_shell_sys_socket_pair(void) {
    int ends[2];
#if defined(__APPLE__)
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, ends) != 0) return -errno;
    fcntl(ends[0], F_SETFD, FD_CLOEXEC);
    fcntl(ends[1], F_SETFD, FD_CLOEXEC);
#else
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, ends) != 0) return -errno;
#endif
    fcntl(ends[0], F_SETFL, fcntl(ends[0], F_GETFL) | O_NONBLOCK);
    return (int64_t)ends[0] << 32 | ends[1];
}

// `how` is 0 for reading, 1 for writing.
int64_t omb_shell_sys_shutdown(int32_t fd, int32_t how) { return RESULT(shutdown(fd, how)); }

int64_t omb_shell_sys_read(int32_t fd, uint8_t *out, size_t len) {
    ssize_t n;
    do { n = read(fd, out, len); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
}

// Writes a prefix. A pipe or socket whose reader is gone answers `EPIPE`, without the signal.
int64_t omb_shell_sys_write(int32_t fd, const uint8_t *from, size_t len) {
    sigset_t pipe_signal, old, pending;
    sigemptyset(&pipe_signal);
    sigaddset(&pipe_signal, SIGPIPE);
    ssize_t n;
    pthread_sigmask(SIG_BLOCK, &pipe_signal, &old);
    do { n = write(fd, from, len); } while (n < 0 && errno == EINTR);
    int64_t result = n < 0 ? -errno : n;
    if (result == -EPIPE && !sigismember(&old, SIGPIPE)) {
        // `write` sends the signal to this thread: take it back before it is unblocked.
        const struct timespec now = {0, 0};
        if (sigpending(&pending) == 0 && sigismember(&pending, SIGPIPE)) (void)shim_take_signal(&pipe_signal);
    }
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    return result;
}

// How many bytes wait in a pipe or socket.
int64_t omb_shell_sys_available(int32_t fd) {
    int n = 0;
    return ioctl(fd, FIONREAD, &n) != 0 ? -errno : n;
}

int64_t omb_shell_sys_dup(int32_t fd) {
    int copy = fcntl(fd, F_DUPFD_CLOEXEC, 0);
    return copy < 0 ? -errno : copy;
}

// Opens a file, closed on exec.
int64_t omb_shell_sys_open(const uint8_t *path, size_t path_len, int32_t flags, int32_t mode) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    int fd = open(name, flags | O_CLOEXEC, (mode_t)mode);
    return fd < 0 ? -errno : fd;
}

// The first bytes of a regular file; `-EINVAL` for anything else.
int64_t omb_shell_sys_file_head(const uint8_t *path, size_t path_len, uint8_t *out, size_t len) {
    int64_t fd = omb_shell_sys_open(path, path_len, O_RDONLY | O_NONBLOCK, 0);
    if (fd < 0) return fd;
    struct stat st;
    int64_t n = fstat((int)fd, &st) == 0 && S_ISREG(st.st_mode) ? omb_shell_sys_read((int)fd, out, len) : -EINVAL;
    close((int)fd);
    return n;
}

int64_t omb_shell_sys_getrlimit(int32_t resource, uint64_t *soft, uint64_t *hard) {
    struct rlimit limit;
    if (getrlimit((int)resource, &limit) != 0) return -errno;
    *soft = limit.rlim_cur;
    *hard = limit.rlim_max;
    return 0;
}
