// Starting programs the ways the daemon, the terminals and new plugins need, and replacing this one.
//
// On macOS a forked child reports errors through a pipe that closes on exec.
// On Linux `clone(CLONE_VM | CLONE_VFORK)` runs the child on a stack of its own in this
// process's memory while the calling thread waits for its exec. Nothing is copied however large this
// process is, and a failure is written straight into the caller's record. Between the two, the child
// calls only async-signal-safe functions, takes no lock and allocates nothing.
#include "shim.h"

#include <fcntl.h>
#include <pthread.h>
#if !defined(__APPLE__)
#include <sched.h>
#endif
#include <signal.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <unistd.h>
#include <sys/mman.h>
#if defined(__APPLE__)
#include <sys/proc.h>
#include <sys/sysctl.h>
#else
#include <sys/syscall.h>
#endif

enum {
    KIND_PTY = 0,        // leads a session whose terminal is descriptor 0
    KIND_GROUP = 1,      // leads a process group
    KIND_BREAKAWAY = 2,  // leaves this process's tree: its parent is gone when the call returns
    KIND_SESSION = 3,    // leads a session without a terminal, and with it a process group
};
enum { STACK = 64 * 1024 };

struct start {
    int kind;
    int fds[3];
    int raise_oom;
    const char *cwd;   // or NULL
    const char *file;
    char **argv;       // with room for one more word in front
    char **envp;
    const char *path;  // where to look for a file without a slash
    char *candidate;   // room for the longest path to try
    void *stack;       // of the second process of a breakaway
    sigset_t none;
    int error;
    pid_t inner;
#if defined(__APPLE__)
    int status_fd;
    int fd_limit;
#endif
};

#if !defined(__APPLE__)
// The first pick of the out-of-memory killer, by the largest value there is. Children inherit it.
static void raise_oom_score(void) {
    int fd = open("/proc/self/oom_score_adj", O_WRONLY | O_CLOEXEC);
    if (fd < 0) return;
    ssize_t ignored = write(fd, "1000", 4);
    (void)ignored;
    close(fd);
}
#endif

// Puts the three streams at 0 to 2, through copies above them so that none is overwritten.
static int install_streams(const int fds[3]) {
    int lifted[3];
    for (int i = 0; i < 3; i++) {
        lifted[i] = fcntl(fds[i], F_DUPFD_CLOEXEC, 3);
        if (lifted[i] < 0) return -1;
    }
    for (int i = 0; i < 3; i++) {
        if (dup2(lifted[i], i) < 0) return -1;
    }
    return 0;
}

#if defined(__APPLE__)
// Each report fits in one atomic pipe write. A partial word tells the reader the pipe failed.
// No bytes would look like a successful exec, so try to report the write error itself once.
static void report(int fd, int32_t word) {
    for (int attempt = 0; attempt < 2; attempt++) {
        ssize_t n;
        do { n = write(fd, &word, sizeof word); } while (n < 0 && errno == EINTR);
        if (n == sizeof word) return;
        if (n > 0 || (n < 0 && errno == EPIPE)) break;
        word = n < 0 ? -errno : -EIO;
    }
    _exit(126);
}
#else
// Marks every descriptor above the standard three to be closed by the exec.
static void seal(void) {
    if (syscall(SYS_close_range, 3u, ~0u, 4u /* CLOSE_RANGE_CLOEXEC */) == 0) return;
    int dir = open("/proc/self/fd", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (dir < 0) return;
    _Alignas(8) char room[4096];
    for (;;) {
        long n = syscall(SYS_getdents64, dir, room, sizeof room);
        if (n <= 0) break;
        for (long at = 0; at < n;) {
            unsigned short length;
            memcpy(&length, room + at + 16, sizeof length);
            int fd = 0;
            const char *name = room + at + 19;
            if (*name >= '0' && *name <= '9') {
                while (*name >= '0' && *name <= '9') fd = fd * 10 + (*name++ - '0');
                if (fd > 2) fcntl(fd, F_SETFD, FD_CLOEXEC);
            }
            at += length;
        }
    }
    close(dir);
}
#endif

static size_t length_of(const char *text) {
    size_t n = 0;
    while (text[n] != 0) n++;
    return n;
}

// `execve`, with `sh` for a file the kernel does not know how to run, as `execvp` does it.
static void run_file(struct start *s, const char *file) {
    execve(file, s->argv, s->envp);
    if (errno != ENOEXEC) return;
    char **words = s->argv - 1;
    char *name = s->argv[0];
    words[0] = "/bin/sh";
    s->argv[0] = (char *)file;
    execve(words[0], words, s->envp);
    s->argv[0] = name;
}

// Runs the program, looked for on the path of its own environment. Returns only on failure.
static void run_program(struct start *s) {
    const char *file = s->file;
    size_t name = length_of(file);
    if (name == 0) {
        errno = ENOENT;
        return;
    }
    for (size_t i = 0; i < name; i++) {
        if (file[i] == '/') {
            run_file(s, file);
            return;
        }
    }
    int refused = 0;
    const char *from = s->path;
    for (;;) {
        const char *to = from;
        while (*to != 0 && *to != ':') to++;
        size_t n = (size_t)(to - from);
        // An empty entry is the working directory.
        for (size_t i = 0; i < n; i++) s->candidate[i] = from[i];
        if (n > 0) s->candidate[n++] = '/';
        for (size_t i = 0; i <= name; i++) s->candidate[n + i] = file[i];
        run_file(s, s->candidate);
        switch (errno) {
        case EACCES: refused = 1; break;
        case ENOENT: case ENOTDIR: case ESTALE: case ENODEV: case ETIMEDOUT: break;
        default: return;
        }
        if (*to == 0) break;
        from = to + 1;
    }
    errno = refused ? EACCES : ENOENT;
}

static void __attribute__((noreturn)) give_up(struct start *s) {
    s->error = errno;
#if defined(__APPLE__)
    report(s->status_fd, -s->error);
#endif
    _exit(127);
}

static void start_program(struct start *s) {
    if (install_streams(s->fds) != 0) give_up(s);
    if (s->kind == KIND_PTY) {
        if (setsid() < 0 || ioctl(0, TIOCSCTTY, 0) != 0) give_up(s);
    } else if (s->kind == KIND_SESSION) {
        if (setsid() < 0) give_up(s);
    } else if (s->kind == KIND_GROUP && setpgid(0, 0) != 0) give_up(s);
    if (s->cwd != NULL && chdir(s->cwd) != 0) give_up(s);
#if defined(__APPLE__)
    // No directory streams or allocation after fork. The writer closes on exec.
    for (int fd = 3; fd < s->fd_limit; fd++) {
        if (fd != s->status_fd && close(fd) < 0 && errno != EBADF) give_up(s);
    }
#else
    if (s->raise_oom) raise_oom_score();
    seal();
#endif
    struct sigaction plain;
    memset(&plain, 0, sizeof plain);
    plain.sa_handler = SIG_DFL;
    // A handler of this process must not run here: each goes back to its default before the mask
    // opens. A program on a terminal gets no ignored signal either.
    for (int sig = 1; sig < NSIG; sig++) {
        struct sigaction now;
        if (s->kind != KIND_PTY && sig != SIGPIPE && sigaction(sig, NULL, &now) == 0 && now.sa_handler == SIG_IGN) continue;
        sigaction(sig, &plain, NULL);
    }
    sigprocmask(SIG_SETMASK, &s->none, NULL);
    run_program(s);
    give_up(s);
}

#if !defined(__APPLE__)
static int program_main(void *arg) {
    start_program(arg);
    return 127;
}

static int child_main(void *arg) {
    struct start *s = arg;
    if (s->kind != KIND_BREAKAWAY) start_program(s);
    if (setsid() < 0) give_up(s);
    s->inner = clone(program_main, (char *)s->stack + STACK, CLONE_VM | CLONE_VFORK | SIGCHLD, s);
    if (s->inner < 0) give_up(s);
    _exit(0);
}
#endif

static void reap(pid_t pid) {
    while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
}

#if defined(__APPLE__)
static void __attribute__((noreturn)) start_child(struct start *s, int reader) {
    if (close(reader) < 0) give_up(s);
    if (s->kind == KIND_BREAKAWAY) {
        if (setsid() < 0) give_up(s);
        pid_t inner = fork();
        if (inner < 0) give_up(s);
        if (inner > 0) {
            report(s->status_fd, inner);
            _exit(0);
        }
    }
    start_program(s);
    _exit(127);
}

// The middle process sends the pid. Either process can send a negative errno, in either order.
static int64_t read_reports(int fd, pid_t pid, int breakaway, int *child_error) {
    pid_t inner = 0;
    for (;;) {
        int32_t word;
        ssize_t n = read(fd, &word, sizeof word);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) return -errno;
        if (n == 0) break;
        if (n != sizeof word || word == 0) return -EIO;
        if (word < 0) {
            *child_error = 1;
            return word;
        }
        if (!breakaway || inner) return -EIO;
        inner = word;
    }
    if (!breakaway) return pid;
    return inner ? inner : -ECHILD;
}

static int64_t fork_program(struct start *s) {
    // The caller may have lowered its soft limit with descriptors still open above it.
    int mib[] = {CTL_KERN, KERN_MAXFILESPERPROC};
    size_t len = sizeof s->fd_limit;
    if (sysctl(mib, 2, &s->fd_limit, &len, NULL, 0) < 0) return -errno;
    if (len != sizeof s->fd_limit || s->fd_limit < 3) return -EIO;
    for (int i = 0; i < 3; i++) if (fcntl(s->fds[i], F_GETFD) < 0) return -errno;
    int status[2];
    if (shim_pipe2(status, O_CLOEXEC) < 0) return -errno;
    int64_t result;
    // Both children can write at once. Set the flag once on their private pipe.
    if (fcntl(status[1], F_SETNOSIGPIPE, 1) < 0) { result = -errno; goto done; }
    // install_streams replaces exactly 0, 1 and 2, even if they were closed in the caller.
    if (status[1] < 3) {
        int high = fcntl(status[1], F_DUPFD_CLOEXEC, 3);
        if (high < 0) { result = -errno; goto done; }
        int low = status[1];
        status[1] = high;
        if (close(low) < 0) { result = -errno; goto done; }
    }
    sigset_t all, old;
    sigfillset(&all);
    s->status_fd = status[1];
    int failed = pthread_sigmask(SIG_BLOCK, &all, &old);
    if (failed) { result = -failed; goto done; }
    pid_t pid = fork();
    if (pid == 0) start_child(s, status[0]);
    failed = pid < 0 ? errno : 0;
    int restored = pthread_sigmask(SIG_SETMASK, &old, NULL);
    if (failed) { result = -failed; goto done; }
    int child_error = 0;
    int closed = close(status[1]);
    status[1] = -1;
    if (restored) result = -restored;
    else if (closed < 0) result = -errno;
    else result = read_reports(status[0], pid, s->kind == KIND_BREAKAWAY, &child_error);
    // A broken report pipe does not mean the program stopped. Do not wait for it to finish.
    if (result < 0 && !child_error) kill(pid, SIGKILL);
    if (result < 0 || s->kind == KIND_BREAKAWAY) reap(pid);
done:
    if (status[1] >= 0) close(status[1]);
    close(status[0]);
    return result;
}
#endif

// Starts a program. `text` holds, each ended by a NUL, the working directory (empty for none), the
// `argc` arguments, of which the first names the program, and the `envc` variables of its whole
// environment. Answers its pid; it is a child of this process unless it broke away.
int64_t omb_natives_sys_spawn(int32_t kind, int32_t in, int32_t out, int32_t err, int32_t raise_oom, int32_t argc, int32_t envc,
                              const uint8_t *text, size_t len) {
    if (argc < 1 || envc < 0 || len == 0 || text[len - 1] != 0) return -EINVAL;
    size_t words = 1 + (size_t)argc + 1 + (size_t)envc + 1;
    char **pointers = malloc(words * sizeof *pointers);
    if (pointers == NULL) return -ENOMEM;
    struct start s = {.kind = kind, .fds = {in, out, err}, .raise_oom = raise_oom, .stack = MAP_FAILED};
    const char *at = (const char *)text;
    s.cwd = *at == 0 ? NULL : at;
    at += strlen(at) + 1;
    s.argv = pointers + 1;
    for (int i = 0; i < argc; i++, at += strlen(at) + 1) s.argv[i] = (char *)at;
    s.argv[argc] = NULL;
    s.file = s.argv[0];
    s.envp = s.argv + argc + 1;
    s.path = "/bin:/usr/bin";
    for (int i = 0; i < envc; i++, at += strlen(at) + 1) {
        s.envp[i] = (char *)at;
        if (strncmp(at, "PATH=", 5) == 0) s.path = at + 5;
    }
    s.envp[envc] = NULL;
    sigemptyset(&s.none);

    int64_t result = -ENOMEM;
#if !defined(__APPLE__)
    void *stacks = mmap(NULL, 2 * STACK, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_STACK, -1, 0);
#endif
    s.candidate = malloc(strlen(s.path) + strlen(s.file) + 2);
#if defined(__APPLE__)
    if (s.candidate != NULL) result = fork_program(&s);
#else
    if (stacks != MAP_FAILED && s.candidate != NULL) {
        s.stack = stacks;
        // No handler of this process may run in the child, and no signal sent to it may get lost.
        sigset_t all, old;
        sigfillset(&all);
        pthread_sigmask(SIG_BLOCK, &all, &old);
        pid_t pid = clone(child_main, (char *)stacks + 2 * STACK, CLONE_VM | CLONE_VFORK | SIGCHLD, &s);
        int failed = pid < 0 ? errno : s.error;
        if (pid > 0 && (failed || kind == KIND_BREAKAWAY)) reap(pid);
        pthread_sigmask(SIG_SETMASK, &old, NULL);
        result = failed ? -failed : kind == KIND_BREAKAWAY ? s.inner : pid;
    }
    if (stacks != MAP_FAILED) munmap(stacks, 2 * STACK);
#endif
    free(s.candidate);
    free(pointers);
    return result;
}

// Whether `pid` is a child of this process that has ended (1) or runs (0). Does not reap it.
int64_t omb_natives_sys_child_ended(int32_t pid) {
    siginfo_t info;
    memset(&info, 0, sizeof info);
    while (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) != 0) {
        if (errno != EINTR) return -errno;
    }
#if defined(__APPLE__)
    // NOTE_EXIT comes shortly before the status can be had. Not to be waited for without a limit:
    // on a terminal the exit itself waits until this process has read the output.
    for (int i = 0; i < 20 && info.si_pid == 0; i++) {
        int mib[] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
        struct kinfo_proc kp;
        size_t size = sizeof kp;
        if (sysctl(mib, 4, &kp, &size, NULL, 0) != 0 || size != sizeof kp || kp.kp_proc.p_pid != pid ||
            !(kp.kp_proc.p_flag & P_WEXIT)) break;
        usleep(250);
        if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) != 0 && errno != EINTR) return -errno;
    }
#endif
    return info.si_pid != 0;
}

static void *reap_main(void *arg) {
    reap((pid_t)(intptr_t)arg);
    return NULL;
}

// Reaps child `pid` whenever it ends, in a thread that waits for nothing else.
int64_t omb_natives_sys_reap_later(int32_t pid) {
    if (pid <= 1) return -EINVAL;
    pthread_attr_t attr;
    pthread_t thread;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 64 * 1024);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_BLOCK, &all, &old);
    int failed = pthread_create(&thread, &attr, reap_main, (void *)(intptr_t)pid);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    return -(int64_t)failed;
}

// Runs `path` in place of this process, which keeps its pid. `text` holds the arguments and then the
// environment as in `omb_natives_sys_spawn`, without a directory. The descriptors of `keep` stay
// open in it. Answers only a failure, with everything as before; `bad_fd` is then the descriptor at
// fault, or -1.
int64_t omb_natives_sys_exec_replace(const uint8_t *path, size_t path_len, int32_t argc, int32_t envc, const uint8_t *text, size_t len,
                                     const int32_t *keep, size_t keep_len, int32_t *bad_fd) {
    char file[PATH_MAX];
    *bad_fd = -1;
    int64_t bad = shim_path(file, path, path_len);
    if (bad) return bad;
    if (argc < 0 || envc < 0 || (len > 0 && text[len - 1] != 0)) return -EINVAL;
    char **pointers = malloc(((size_t)argc + (size_t)envc + 2) * sizeof *pointers);
    int *flags = malloc((keep_len + 1) * sizeof *flags);
    if (pointers == NULL || flags == NULL) {
        free(pointers);
        free(flags);
        return -ENOMEM;
    }
    const char *at = (const char *)text;
    for (int i = 0; i < argc; i++, at += strlen(at) + 1) pointers[i] = (char *)at;
    pointers[argc] = NULL;
    for (int i = 0; i < envc; i++, at += strlen(at) + 1) pointers[argc + 1 + i] = (char *)at;
    pointers[argc + 1 + envc] = NULL;
    size_t cleared = 0;
    int failed = 0;
    for (; cleared < keep_len; cleared++) {
        flags[cleared] = fcntl(keep[cleared], F_GETFD);
        if (flags[cleared] < 0 || fcntl(keep[cleared], F_SETFD, flags[cleared] & ~FD_CLOEXEC) != 0) {
            failed = errno;
            *bad_fd = keep[cleared];
            break;
        }
    }
    if (!failed) {
        // The new program would otherwise keep whatever this thread blocks.
        sigset_t none, old;
        sigemptyset(&none);
        pthread_sigmask(SIG_SETMASK, &none, &old);
        execve(file, pointers, pointers + argc + 1);
        failed = errno;
        pthread_sigmask(SIG_SETMASK, &old, NULL);
    }
    while (cleared > 0) {
        cleared--;
        fcntl(keep[cleared], F_SETFD, flags[cleared]);
    }
    free(pointers);
    free(flags);
    return -failed;
}
