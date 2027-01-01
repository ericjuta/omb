// Starting programs, and what becomes of them.
//
// On Linux the child is made with `clone(CLONE_VM | CLONE_VFORK)`: it runs on a stack of its own in this
// process's memory while the calling thread waits for its exec, so nothing is copied however large
// this process is, and a failure is written straight into the caller's record. A child that opens
// its redirections itself may wait for another program there, so it is made with `_Fork` and
// reports on its own standard error instead.
//
// On macOS both use fork. A pipe tells of placement and exec failures.
// `child_main` calls only async-signal-safe functions, takes no lock and allocates
// nothing: everything it needs is laid out before.
#include "shim.h"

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
void omb_shell_sys_own_exec(const char *path, char *const *argv, char *const *envp);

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
    int32_t nice;            // added to its niceness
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
#if defined(__APPLE__)
    int report_fd;           // closed by exec or before opening redirections
#endif
};

#if defined(__APPLE__)
// A positive word is an errno. A failed group join is not an error: the child leads a
// group instead. Ask it, not getpgid, which can no longer tell once the child exits.
enum { OWN_GROUP = -1 };

static int send_word(int fd, int word) {
    const char *at = (const char *)&word;
    size_t left = sizeof word;
    while (left) {
        ssize_t n = write(fd, at, left);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return n < 0 ? errno : EIO;
        at += n;
        left -= (size_t)n;
    }
    return 0;
}

// 1 for a word, 0 for clean EOF, or -errno. EOF within a word is never success.
static int read_word(int fd, int *word) {
    char *at = (char *)word;
    size_t left = sizeof *word;
    while (left) {
        ssize_t n = read(fd, at, left);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) return -errno;
        if (n == 0) return left == sizeof *word ? 0 : -EIO;
        at += n;
        left -= (size_t)n;
    }
    return 1;
}

_Noreturn void omb_shell_sys_exec_failed(int writer, int error) {
    if (send_word(writer, error)) _exit(126);
    _exit(127);
}

// The parent inspects the child's frozen table, not its own changing one. Only the
// bound crosses the pipe. If the list is unavailable or truncated, scan the table.
static int seal_bound(pid_t pid, int writer) {
    struct proc_fdinfo list[256];
    int n = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, list, sizeof list);
    if (n <= 0 || n % sizeof *list != 0) return getdtablesize();
    if (n >= (int)sizeof list) {
        // A size query includes the whole allocated table, even above a lowered limit.
        int size = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, NULL, 0);
        return size > 0 ? size / (int)sizeof *list : getdtablesize();
    }
    int bound = 3;
    for (size_t i = 0; i < (size_t)n / sizeof *list; i++) {
        int fd = list[i].proc_fd;
        if (fd != writer && fd >= bound) bound = fd + 1;
    }
    return bound;
}

static void seal(int bound, int writer) {
    for (int fd = 3; fd < bound; fd++) {
        if (fd == writer) continue;
        if (fcntl(fd, F_SETFD, FD_CLOEXEC) < 0 && errno != EBADF) omb_shell_sys_exec_failed(writer, errno);
    }
}

// A concurrent fork must not inherit another launch's writer. In particular,
// it may wait indefinitely opening a FIFO before it reaches exec.
static pthread_mutex_t fork_lock = PTHREAD_MUTEX_INITIALIZER;

static int report_pipe(int report[2], int floor) {
    if (darwin_pipe2(report, O_CLOEXEC) < 0) return errno;
    int high = fcntl(report[1], F_DUPFD_CLOEXEC, floor);
    int error = high < 0 ? errno : 0;
    close(report[1]);
    if (error) close(report[0]);
    else report[1] = high;
    return error;
}

// Used by the test spawner too. In the child return the report writer. In the
// parent wait for exec (or placement for a child that opens its own files).
pid_t omb_shell_sys_fork_exec(int floor, int *writer, int *own_group) {
    int report[2], bounds[2];
    if (darwin_pipe2(bounds, O_CLOEXEC) < 0) return -errno;
    // A child killed before reading the bound must not send SIGPIPE to the parent.
    int error = fcntl(bounds[1], F_SETNOSIGPIPE, 1) < 0 ? errno : pthread_mutex_lock(&fork_lock);
    if (!error) {
        error = report_pipe(report, floor);
        if (error) pthread_mutex_unlock(&fork_lock);
    }
    if (error) {
        close(bounds[0]);
        close(bounds[1]);
        return -error;
    }
    pid_t pid = fork();
    if (pid == 0) {
        close(report[0]);
        close(bounds[1]);
        int bound;
        int got = read_word(bounds[0], &bound);
        close(bounds[0]);
        if (got != 1 || bound < 3) omb_shell_sys_exec_failed(report[1], got < 0 ? -got : EIO);
        seal(bound, report[1]);
        *writer = report[1];
        return 0;
    }
    if (pid < 0) error = errno;
    close(report[1]);
    pthread_mutex_unlock(&fork_lock);
    close(bounds[0]);
    if (!error) error = send_word(bounds[1], seal_bound(pid, report[1]));
    close(bounds[1]);
    int reported = 0;
    while (!error) {
        int code;
        int got = read_word(report[0], &code);
        if (got == 0) break;
        if (got < 0) error = -got;
        else if (code == OWN_GROUP && !*own_group) *own_group = 1;
        else if (code > 0) { reported = code; break; }
        else error = EIO;
    }
    close(report[0]);
    if (pid < 0) return -error;
    if (!error && !reported) return pid;
    if (error) kill(pid, SIGKILL);
    while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
    return error ? -error : -reported;
}

// strerror may take locks. Prepare the diagnostics for redirections before fork.
static char messages[ELAST + 1][128];
static pthread_once_t messages_once = PTHREAD_ONCE_INIT;
static void prepare_messages(void) {
    for (int i = 1; i <= ELAST; i++) {
        if (strerror_r(i, messages[i], sizeof messages[i]) != 0) messages[i][0] = 0;
    }
}
#endif

static size_t length(const char *text) {
    size_t n = 0;
    while (text[n] != 0) n++;
    return n;
}

static void say(const char *text) {
    size_t left = length(text);
    while (left > 0) {
        ssize_t n = write(2, text, left);
#if defined(__APPLE__)
        if (n < 0 && errno == EINTR) continue;
#endif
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
        const char *text = error > 0 && error <= ELAST && messages[error][0] ? messages[error] : NULL;
#else
        const char *text = strerrordesc_np(error);
#endif
        say(diag);
        say(text != NULL ? text : "Unknown error");
        say("\n");
        _exit(status);
    }
#if defined(__APPLE__)
    omb_shell_sys_exec_failed(c->report_fd, error);
#else
    c->error = error;
    _exit(127);
#endif
}

static void take_terminal(int tty) {
    sigset_t ttou, old;
    sigemptyset(&ttou);
    sigaddset(&ttou, SIGTTOU);
    sigprocmask(SIG_BLOCK, &ttou, &old);
    tcsetpgrp(tty, getpgrp());
    sigprocmask(SIG_SETMASK, &old, NULL);
}

#if !defined(__APPLE__)
// The first pick, by the largest value there is. The program's own children inherit it.
static void raise_oom_score(void) {
    int fd = open("/proc/self/oom_score_adj", O_WRONLY | O_CLOEXEC);
    if (fd < 0) return;
    ssize_t ignored = write(fd, "1000", 4);
    (void)ignored;
    close(fd);
}
#endif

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

#if !defined(__APPLE__)
// Marks every descriptor above the standard three to be closed by the exec. This process may have been started with some
// that are not its own, such as the lock of a script: a program of the shell gets only what the shell gives it, and one
// that a waiting interpreter runs gets the same.
static void seal(void) {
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
}
#endif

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
#if defined(__APPLE__)
    if (c->own_group && send_word(c->report_fd, OWN_GROUP)) _exit(126);
    // The parent must not wait for a redirection that may block on a FIFO.
    if (p->forked) close(c->report_fd);
#endif
    if (chdir(c->cwd) != 0) fail(c, c->exec_diag, 126);
#if !defined(__APPLE__)
    seal();
#endif
    install_fds(c, pairs);
    for (int i = 0; i < p->closed; i++) close(closed[i]);
    umask((mode_t)p->umask);
    // Without the right to a higher priority it keeps the one it has, as behind GNU's `nice`.
    if (p->nice != 0) (void)!nice(p->nice);
#if !defined(__APPLE__)
    if (p->raise_oom) raise_oom_score();
#endif
    set_signals(p);
    for (int i = 0; i < p->limits; i++) {
        const int32_t *l = limits + 5 * i;
        struct rlimit limit = {
            .rlim_cur = (uint32_t)l[1] | (uint64_t)(uint32_t)l[2] << 32,
            .rlim_max = (uint32_t)l[3] | (uint64_t)(uint32_t)l[4] << 32,
        };
#if defined(__APPLE__)
        if (limit.rlim_cur == UINT64_MAX) limit.rlim_cur = RLIM_INFINITY;
        if (limit.rlim_max == UINT64_MAX) limit.rlim_max = RLIM_INFINITY;
#endif
        if (setrlimit((int)l[0], &limit) != 0) fail(c, c->exec_diag, 126);
    }
    apply_steps(c, limits + 5 * p->limits);
    // Last, because the filter would see everything above.
    if (p->filter_sock >= 0) omb_shell_sys_install_filter(p->filter_sock);
    omb_shell_sys_own_exec(c->path, c->argv, c->envp);
    fail(c, c->exec_diag, errno == ENOENT ? 127 : 126);
}

// Starts a program. `nums` is a `struct plan` and its lists; `text` holds, each ended by a NUL, the
// path, the working directory, the arguments, the environment, what an exec failure's message begins
// with, and the texts of the steps. Answers the pid; `own_group` tells that the child could not join
// its group and leads one.
int64_t omb_shell_sys_spawn(const int32_t *nums, size_t count, const uint8_t *text, size_t len, int32_t *own_group) {
    const struct plan *plan = (const struct plan *)nums;
    if (count < sizeof *plan / sizeof *nums || len == 0 || text[len - 1] != 0) return -EINVAL;
#if defined(__APPLE__)
    if (plan->raise_oom) return -ENOTSUP;
#endif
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

#if defined(__APPLE__)
    size_t nfds = 2 * (size_t)plan->fds + (size_t)plan->closed;
    if (plan->fds < 0 || plan->closed < 0 || nfds > count - sizeof *plan / sizeof *nums) {
        free(pointers);
        return -EINVAL;
    }
    int floor = 3;
    for (size_t i = 0; i < nfds; i++) {
        if (c.lists[i] == INT_MAX) {
            free(pointers);
            return -EINVAL;
        }
        if (c.lists[i] >= floor) floor = c.lists[i] + 1;
    }
    if (plan->forked) pthread_once(&messages_once, prepare_messages);
#else
    void *stack = MAP_FAILED;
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
    pid = omb_shell_sys_fork_exec(floor, &c.report_fd, &c.own_group);
    if (pid == 0) child_main(&c);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    free(pointers);
    if (pid < 0) return pid;
#else
    if (plan->forked) {
        pid = shim_fork();
        if (pid == 0) child_main(&c);
    } else {
        pid = clone(child_main, (char *)stack + STACK, CLONE_VM | CLONE_VFORK | SIGCHLD, &c);
    }
    int error = pid < 0 ? errno : c.error;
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
#if defined(__APPLE__)
    // A handle tells of the end shortly before the status can be had. Not to be waited for without
    // a limit: on a terminal the exit itself waits until this process has read the output.
    for (int i = 0; i < 20 && info.si_pid == 0; i++) {
        struct kinfo_proc kp;
        if (darwin_kinfo(pid, &kp) != 0 || !(kp.kp_proc.p_flag & P_WEXIT)) break;
        usleep(250);
        if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) != 0 && errno != EINTR) return (int64_t)1 << 32 | 127;
    }
#endif
    return info.si_pid == 0 ? 0 : change_of(&info);
}

struct watched { pid_t pid; int out; };

// Writes each stop and continue of a child into a pipe, which ends when the child has. A pidfd tells
// of exits only, and `SIGCHLD` belongs to the program around this library.
static void *watch_main(void *arg) {
    struct watched w = *(struct watched *)arg;
    free(arg);
#if defined(__APPLE__)
    // Darwin wakes a blocked waiter on stop or exit, but not on continue. Only
    // poll while stopped. Consume each change so a second stop with the same
    // signal still counts even when the intervening continue was coalesced.
    int stopped = 0;
    for (;;) {
        siginfo_t info = {0};
        if (!stopped) {
            if (waitid(P_PID, w.pid, &info, WEXITED | WSTOPPED | WNOWAIT) < 0) {
                if (errno == EINTR) continue;
                break;
            }
            if (info.si_code != CLD_STOPPED) break;
        }
        // Never take an exit: that belongs to wait4, along with the usage.
        memset(&info, 0, sizeof info);
        if (waitid(P_PID, w.pid, &info, WSTOPPED | WCONTINUED | WNOHANG) < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (!info.si_pid) {
            if (omb_shell_sys_exit_state(w.pid)) break;
            usleep(10000);
            continue;
        }
        stopped = info.si_code == CLD_STOPPED;
        int64_t change = change_of(&info);
        for (;;) {
            ssize_t n = shim_write_quiet(w.out, &change, sizeof change);
            if (n == sizeof change) break;
            if (n < 0 && errno == EINTR) continue;
            if (n >= 0 || errno != EAGAIN || omb_shell_sys_exit_state(w.pid)) {
                close(w.out);
                return NULL;
            }
            usleep(10000);
        }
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
#if defined(__APPLE__)
    if (ours != 2 && darwin_set_flags(ends[ours], O_NONBLOCK) < 0) {
        int error = errno;
        close(ends[0]);
        close(ends[1]);
        return -error;
    }
#else
    if (ours != 2) fcntl(ends[ours], F_SETFL, fcntl(ends[ours], F_GETFL) | O_NONBLOCK);
#endif
    return (int64_t)ends[0] << 32 | ends[1];
}

// A pair of connected stream sockets closed on exec; the one in the upper half never blocks.
int64_t omb_shell_sys_socket_pair(void) {
    int ends[2];
#if defined(__APPLE__)
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, ends) != 0) return -errno;
    if (darwin_set_flags(ends[0], O_CLOEXEC | O_NONBLOCK) < 0 || darwin_set_flags(ends[1], O_CLOEXEC) < 0) {
        int error = errno;
        close(ends[0]);
        close(ends[1]);
        return -error;
    }
#else
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, ends) != 0) return -errno;
    fcntl(ends[0], F_SETFL, fcntl(ends[0], F_GETFL) | O_NONBLOCK);
#endif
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
    ssize_t n;
    do { n = shim_write_quiet(fd, from, len); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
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
    *soft = limit.rlim_cur == RLIM_INFINITY ? UINT64_MAX : limit.rlim_cur;
    *hard = limit.rlim_max == RLIM_INFINITY ? UINT64_MAX : limit.rlim_max;
    return 0;
}
