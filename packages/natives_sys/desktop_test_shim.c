// What the desktop tests need beside the calls of the package: listeners for fake servers, and
// children. The tests signal and reap only what `omb_natives_sys_desk_test_spawn` started.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include "shim.h"
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#if defined(__APPLE__)
#include <sys/event.h>
#endif
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

#if defined(__APPLE__)
int64_t omb_natives_sys_child_ended(int32_t pid);
#endif

// A listener on a path, or with `is_abstract` on a name in the abstract namespace. Never blocks.
int64_t omb_natives_sys_desk_test_listen(const uint8_t *name, size_t name_len, int32_t is_abstract) {
#if defined(__APPLE__)
    if (is_abstract) return -ENOTSUP;
#endif
    struct sockaddr_un un;
    memset(&un, 0, sizeof un);
    un.sun_family = AF_UNIX;
    if (name_len == 0 || name_len >= sizeof un.sun_path) return -EINVAL;
    memcpy(un.sun_path + (is_abstract ? 1 : 0), name, name_len);
    socklen_t len = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + name_len + 1);
    int fd = shim_socket(AF_UNIX, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    int bound = bind(fd, (struct sockaddr *)&un, len) == 0;
    if (!bound || listen(fd, 8) != 0) {
        int64_t failed = -errno;
#if defined(__APPLE__)
        // Keep the listen error even if cleanup also fails.
        if (bound) {
            while (unlink(un.sun_path) != 0 && errno == EINTR) {}
        }
#endif
        close(fd);
        return failed;
    }
    return fd;
}

int64_t omb_natives_sys_desk_test_accept(int32_t listener) {
    int fd = shim_accept(listener, NULL, NULL, O_CLOEXEC | O_NONBLOCK);
    return fd < 0 ? -errno : fd;
}

int64_t omb_natives_sys_desk_test_cloexec(int32_t fd) {
    int flags = fcntl(fd, F_GETFD);
    return flags < 0 ? -errno : (flags & FD_CLOEXEC) != 0;
}

enum { DESK_TEST_WORDS = 32 };

static size_t desk_test_words(char **out, const char *text, size_t len) {
    size_t n = 0;
    for (size_t at = 0; at < len && n < DESK_TEST_WORDS; at += strlen(text + at) + 1) out[n++] = (char *)text + at;
    out[n] = NULL;
    return n;
}

// Ends the child when this process ends, however that happens: a process that waits for the end of a
// pipe whose other side only this process has. Only calls that are safe after `fork`. `target` is a
// pidfd on Linux. On macOS it is the child's number, and a watch made while the child cannot have been
// reaped tells whether that number is still the child's.
static int64_t desk_test_guard(int target) {
    int ends[2];
    if (shim_pipe2(ends, O_CLOEXEC) != 0) return -errno;
    pid_t pid = fork();
    if (pid < 0) {
        int64_t failed = -errno;
        close(ends[0]);
        close(ends[1]);
        return failed;
    }
    if (pid == 0) {
        setsid();
#if defined(__APPLE__)
        if (dup2(ends[0], 0) != 0) _exit(1);
        for (int fd = 3; fd < getdtablesize(); fd++) close(fd);
        int watch = kqueue();
        struct kevent ended;
        EV_SET(&ended, (uintptr_t)target, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
        if (watch < 0 || kevent(watch, &ended, 1, NULL, 0, NULL) != 0) _exit(1);
#else
        if (dup2(ends[0], 0) != 0 || dup2(target, 1) != 1) _exit(1);
        syscall(SYS_close_range, 2u, ~0u, 0u);
#endif
        char byte;
        ssize_t n;
        do { n = read(0, &byte, 1); } while (n > 0 || (n < 0 && errno == EINTR));
        // An X server removes its socket when it is asked to end.
#if defined(__APPLE__)
        struct timespec now = {0, 0}, grace = {10, 0};
        if (kevent(watch, NULL, 0, &ended, 1, &now) != 0) _exit(0);
        kill(target, SIGTERM);
        if (kevent(watch, NULL, 0, &ended, 1, &grace) == 0) kill(target, SIGKILL);
#else
        syscall(SYS_pidfd_send_signal, 1, SIGTERM, NULL, 0);
        struct pollfd ended = {.fd = 1, .events = POLLIN};
        if (poll(&ended, 1, 10000) != 1) syscall(SYS_pidfd_send_signal, 1, SIGKILL, NULL, 0);
#endif
        _exit(0);
    }
    close(ends[0]);
    // `ends[1]` stays open until this process ends.
    return 0;
}

// Starts a program with `args` and `env`, both NUL-terminated words, in a group of its own. Its
// standard input and output are the descriptors given, or the null device for -1; its errors go to the
// null device. Answers the pid. It does not outlive this process.
int64_t omb_natives_sys_desk_test_spawn(const char *args, size_t args_len, const char *env, size_t env_len, int32_t in, int32_t out) {
    char *argv[DESK_TEST_WORDS + 1], *envp[DESK_TEST_WORDS + 1];
    if (desk_test_words(argv, args, args_len) == 0) return -EINVAL;
    desk_test_words(envp, env, env_len);
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attrs;
    posix_spawn_file_actions_init(&actions);
    posix_spawnattr_init(&attrs);
    if (in >= 0) posix_spawn_file_actions_adddup2(&actions, in, 0);
    else posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0);
    if (out >= 0) posix_spawn_file_actions_adddup2(&actions, out, 1);
    else posix_spawn_file_actions_addopen(&actions, 1, "/dev/null", O_WRONLY, 0);
    posix_spawn_file_actions_addopen(&actions, 2, "/dev/null", O_WRONLY, 0);
    posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETPGROUP);
    pid_t pid = 0;
    int failed = posix_spawn(&pid, argv[0], &actions, &attrs, argv, envp);
    posix_spawn_file_actions_destroy(&actions);
    posix_spawnattr_destroy(&attrs);
    if (failed) return -failed;
#if defined(__APPLE__)
    int64_t guarded = desk_test_guard(pid);
#else
    int pidfd = (int)syscall(SYS_pidfd_open, pid, 0);
    int64_t guarded = pidfd < 0 ? -errno : desk_test_guard(pidfd);
    if (pidfd >= 0) close(pidfd);
#endif
    if (guarded < 0) {
        kill(pid, SIGKILL);
        waitpid(pid, NULL, 0);
        return guarded;
    }
    return pid;
}

// The wait status of a child with bit 32 set; 0 while it runs and `block` is 0.
int64_t omb_natives_sys_desk_test_reap(int32_t pid, int32_t block) {
    int status = 0;
    pid_t got;
    if (pid <= 1) return -EINVAL;
    do { got = waitpid(pid, &status, block ? 0 : WNOHANG); } while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    return got == 0 ? 0 : ((int64_t)1 << 32) | (uint32_t)status;
}

// Signals a child of this process that was not reaped yet, so its number is still its own.
int64_t omb_natives_sys_desk_test_kill(int32_t pid, int32_t sig) {
    if (pid <= 1) return -EINVAL;
#if defined(__APPLE__)
    int64_t ended = omb_natives_sys_child_ended(pid);
    if (ended < 0) return ended;
#else
    siginfo_t info;
    if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) != 0) return -errno;
#endif
    return kill(pid, sig) != 0 ? -errno : 0;
}
