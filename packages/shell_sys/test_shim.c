// Children for the tests: one program in a session or group of its own, with its standard output on
// a pipe. The tests signal and reap only what these calls started.
#include "shim.h"

#include <fcntl.h>
#include <signal.h>
#include <pthread.h>
#include <spawn.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <unistd.h>
#if defined(__APPLE__)
pid_t omb_shell_sys_fork_exec(int floor, int *writer, int *own_group);
_Noreturn void omb_shell_sys_exec_failed(int writer, int error);
#else
#include <sys/syscall.h>
#endif

enum { MAX_ARGS = 16 };

// `args` holds NUL-terminated words, the program's absolute path first. `group` is 0 for this
// process's group, 1 for a group of its own, 2 for a session of its own. Answers the pid;
// `out_fd` is the read end of its standard output.
int64_t omb_shell_sys_test_spawn(const char *args, size_t len, int32_t group, int32_t *out_fd) {
    char *argv[MAX_ARGS + 1];
    size_t n = 0;
    for (size_t at = 0; at < len; at += strlen(args + at) + 1) {
        if (n == MAX_ARGS) return -E2BIG;
        argv[n++] = (char *)args + at;
    }
    argv[n] = NULL;
    if (n == 0) return -EINVAL;
    int ends[2];
    if (shim_pipe2(ends, O_CLOEXEC) != 0) return -errno;
    char *env[] = {"PATH=/usr/bin:/bin", NULL};
#if defined(__APPLE__)
    // macOS posix_spawn has no POSIX_SPAWN_SETSID. Wait for exec here too.
    int writer, own_group = 0;
    pid_t pid = omb_shell_sys_fork_exec(3, &writer, &own_group);
    if (pid == 0) {
        if (group == 2 && setsid() < 0) omb_shell_sys_exec_failed(writer, errno);
        if (group == 1 && setpgid(0, 0) < 0) omb_shell_sys_exec_failed(writer, errno);
        close(ends[0]);
        if (ends[1] == STDOUT_FILENO) {
            if (fcntl(STDOUT_FILENO, F_SETFD, 0) < 0) omb_shell_sys_exec_failed(writer, errno);
        } else {
            if (dup2(ends[1], STDOUT_FILENO) < 0) omb_shell_sys_exec_failed(writer, errno);
            close(ends[1]);
        }
        execve(argv[0], argv, env);
        omb_shell_sys_exec_failed(writer, errno);
    }
    int failed = pid < 0 ? -pid : 0;
#else
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attrs;
    posix_spawn_file_actions_init(&actions);
    posix_spawnattr_init(&attrs);
    posix_spawn_file_actions_adddup2(&actions, ends[1], 1);
    posix_spawnattr_setflags(&attrs, group == 1 ? POSIX_SPAWN_SETPGROUP : group == 2 ? POSIX_SPAWN_SETSID : 0);
    pid_t pid = 0;
    int failed = posix_spawn(&pid, argv[0], &actions, &attrs, argv, env);
    posix_spawn_file_actions_destroy(&actions);
    posix_spawnattr_destroy(&attrs);
#endif
    close(ends[1]);
    if (failed) {
        close(ends[0]);
        return -failed;
    }
    *out_fd = ends[0];
    return pid;
}

// The wait status of a child, with bit 32 set; 0 without `block` while it runs.
int64_t omb_shell_sys_test_reap(int32_t pid, int32_t block) {
    int status = 0;
    pid_t got;
    do { got = waitpid(pid, &status, block ? 0 : WNOHANG); } while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    if (got > 0) {
        if (WIFSIGNALED(status)) status = (status & ~0x7f) | shim_signal_from_host(WTERMSIG(status));
        else if (WIFSTOPPED(status)) status = (status & ~(0xff << 8)) | (shim_signal_from_host(WSTOPSIG(status)) << 8);
    }
    return got == 0 ? 0 : ((int64_t)1 << 32) | (uint32_t)status;
}

int64_t omb_shell_sys_test_read(int32_t fd, uint8_t *out, size_t len) {
    ssize_t n = read(fd, out, len);
    return n < 0 ? -errno : n;
}

int64_t omb_shell_sys_test_unlink(const uint8_t *path, size_t len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, len);
    return bad ? bad : RESULT(unlink(name));
}

// A descriptor that programs inherit, as this process may have one from whoever started it.
int64_t omb_shell_sys_test_heirloom(void) {
    int fd = open("/dev/null", O_RDONLY);
    return fd < 0 ? -errno : fd;
}

int64_t omb_shell_sys_test_gettid(void) {
#if defined(__APPLE__)
    uint64_t tid = 0;
    pthread_threadid_np(NULL, &tid);
    return (int64_t)tid;
#else
    return syscall(SYS_gettid);
#endif
}

// Makes this process the leader of a session with controlling terminal `tty`, as a shell in a terminal
// is. Each test has a process of its own, which leads a group. It has to leave that first, for the group
// of a child that only waits.
int64_t omb_shell_sys_test_take_tty(int32_t tty) {
    pid_t other = fork();
    if (other < 0) return -errno;
    if (other == 0) for (;;) pause();
    int moved = setpgid(other, other) == 0 && setpgid(0, other) == 0 && setsid() >= 0;
    int error = errno;
    kill(other, SIGKILL);
    waitpid(other, NULL, 0);
    if (!moved) return -error;
    // The end of the terminal hangs up its session.
    signal(SIGHUP, SIG_IGN);
    return ioctl(tty, TIOCSCTTY, 0) < 0 ? -errno : 0;
}
