// The process calls the tests of `omb_shell_base` need: one program with its standard output on a
// pipe, in a process group of its own. Every call answers a result `>= 0`, or `-errno`.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <string.h>
#if defined(__APPLE__)
#include <sys/event.h>
#else
#include <sys/syscall.h>
#endif
#include <sys/wait.h>
#include <unistd.h>

#if defined(__APPLE__)
static int test_pipe2(int ends[2], int flags) {
    int error;
    if (pipe(ends) != 0) return -1;
    for (int i = 0; i < 2; i++) {
        if ((flags & O_CLOEXEC) && fcntl(ends[i], F_SETFD, FD_CLOEXEC) < 0) goto fail;
        if (flags & O_NONBLOCK) {
            int fl = fcntl(ends[i], F_GETFL);
            if (fl < 0 || fcntl(ends[i], F_SETFL, fl | O_NONBLOCK) < 0) goto fail;
        }
    }
    return 0;
fail:
    error = errno;
    close(ends[0]);
    close(ends[1]);
    ends[0] = ends[1] = -1;
    errno = error;
    return -1;
}

static int test_syscall_pidfd(pid_t pid) {
    int kq = kqueue();
    if (kq < 0) return -1;
    int error = 0;
    if (fcntl(kq, F_SETFD, FD_CLOEXEC) < 0) error = errno;
    else {
        struct kevent ev;
        EV_SET(&ev, (uintptr_t)pid, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT, 0, NULL);
        if (kevent(kq, &ev, 1, NULL, 0, NULL) < 0) {
            error = errno;
            // An exit before registration must wake the waiter too.
            if (error == ESRCH) {
                EV_SET(&ev, 1, EVFILT_USER, EV_ADD, NOTE_TRIGGER, 0, NULL);
                error = kevent(kq, &ev, 1, NULL, 0, NULL) < 0 ? errno : 0;
            }
        }
    }
    if (!error) return kq;
    close(kq);
    errno = error;
    return -1;
}
#else
#define test_pipe2 pipe2
static int test_syscall_pidfd(pid_t pid) { return (int)syscall(SYS_pidfd_open, pid, 0); }
#endif

#if defined(__APPLE__)
static int test_signal_to_host(int linux_sig) {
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
}
static int test_signal_from_host(int host_sig) {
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
}
#else
static int test_signal_to_host(int s) { return s; }
static int test_signal_from_host(int s) { return s; }
#endif

enum { MAX_ARGS = 16 };

// `args` holds NUL-terminated words, the program's absolute path first. Answers the pid; `pipe_fd`
// and `pid_fd` are the read end of the program's output and its pidfd.
int64_t omb_shell_base_test_spawn(const char *args, size_t len, int32_t *pipe_fd, int32_t *pid_fd) {
    char *argv[MAX_ARGS + 1];
    size_t n = 0;
    for (size_t at = 0; at < len; at += strlen(args + at) + 1) {
        if (n == MAX_ARGS) return -E2BIG;
        argv[n++] = (char *)args + at;
    }
    argv[n] = NULL;
    if (n == 0) return -EINVAL;
    int ends[2];
    if (test_pipe2(ends, O_CLOEXEC | O_NONBLOCK) != 0) return -errno;
    char *env[] = {"PATH=/usr/bin:/bin", NULL};
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attrs;
    int actions_error = posix_spawn_file_actions_init(&actions);
    int attrs_error = posix_spawnattr_init(&attrs);
    int failed = actions_error ? actions_error : attrs_error;
    if (!failed) failed = posix_spawn_file_actions_adddup2(&actions, ends[1], 1);
    if (!failed) failed = posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETPGROUP);
    if (!failed) failed = posix_spawnattr_setpgroup(&attrs, 0);
    pid_t pid = 0;
    if (!failed) failed = posix_spawn(&pid, argv[0], &actions, &attrs, argv, env);
    if (!actions_error) posix_spawn_file_actions_destroy(&actions);
    if (!attrs_error) posix_spawnattr_destroy(&attrs);
    close(ends[1]);
    if (failed) {
        close(ends[0]);
        return -failed;
    }
    *pid_fd = (int32_t)test_syscall_pidfd(pid);
#if defined(__APPLE__)
    if (*pid_fd < 0) {
        int error = errno;
        close(ends[0]);
        kill(pid, SIGKILL);
        while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
        return -error;
    }
#endif
    *pipe_fd = ends[0];
    return pid;
}

int64_t omb_shell_base_test_read(int32_t fd, char *out, size_t len) {
    ssize_t n = read(fd, out, len);
    return n < 0 ? -errno : n;
}

int64_t omb_shell_base_test_kill(int32_t pgid, int32_t sig) {
    int host = sig == 0 ? 0 : test_signal_to_host(sig);
    if (sig != 0 && host == 0) return -EINVAL;
    return kill(-pgid, host) != 0 ? -errno : 0;
}

// 0 while the program runs, else its wait status with bit 32 set.
int64_t omb_shell_base_test_reap(int32_t pid) {
    int status = 0;
    pid_t got = waitpid(pid, &status, WNOHANG);
    if (got < 0) return -errno;
    if (got > 0) {
        if (WIFSIGNALED(status)) status = (status & ~0x7f) | test_signal_from_host(WTERMSIG(status));
        else if (WIFSTOPPED(status)) status = (status & ~(0xff << 8)) | (test_signal_from_host(WSTOPSIG(status)) << 8);
    }
    return got == 0 ? 0 : ((int64_t)1 << 32) | (uint32_t)status;
}

int64_t omb_shell_base_test_close(int32_t fd) { return close(fd) != 0 ? -errno : 0; }
