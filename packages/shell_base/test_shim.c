// The process calls the tests of `omb_shell_base` need: one program with its standard output on a
// pipe, in a process group of its own. Every call answers a result `>= 0`, or `-errno`.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <string.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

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
    if (pipe2(ends, O_CLOEXEC | O_NONBLOCK) != 0) return -errno;
    char *env[] = {"PATH=/usr/bin:/bin", NULL};
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attrs;
    posix_spawn_file_actions_init(&actions);
    posix_spawnattr_init(&attrs);
    posix_spawn_file_actions_adddup2(&actions, ends[1], 1);
    posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETPGROUP);
    posix_spawnattr_setpgroup(&attrs, 0);
    pid_t pid = 0;
    int failed = posix_spawn(&pid, argv[0], &actions, &attrs, argv, env);
    posix_spawn_file_actions_destroy(&actions);
    posix_spawnattr_destroy(&attrs);
    close(ends[1]);
    if (failed) {
        close(ends[0]);
        return -failed;
    }
    *pid_fd = (int32_t)syscall(SYS_pidfd_open, pid, 0);
    *pipe_fd = ends[0];
    return pid;
}

int64_t omb_shell_base_test_read(int32_t fd, char *out, size_t len) {
    ssize_t n = read(fd, out, len);
    return n < 0 ? -errno : n;
}

int64_t omb_shell_base_test_kill(int32_t pgid, int32_t sig) { return kill(-pgid, sig) != 0 ? -errno : 0; }

// 0 while the program runs, else its wait status with bit 32 set.
int64_t omb_shell_base_test_reap(int32_t pid) {
    int status = 0;
    pid_t got = waitpid(pid, &status, WNOHANG);
    if (got < 0) return -errno;
    return got == 0 ? 0 : ((int64_t)1 << 32) | (uint32_t)status;
}

int64_t omb_shell_base_test_close(int32_t fd) { return close(fd) != 0 ? -errno : 0; }
