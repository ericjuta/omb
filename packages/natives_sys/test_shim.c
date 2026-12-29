// What the tests need and the package does not.
#include "shim.h"

#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <sys/resource.h>
#include <stdlib.h>
#include <sys/wait.h>
#include <unistd.h>

int64_t omb_natives_sys_install_crash_reports(const uint8_t *dir, size_t len);

// Crashes a copy of this process, by signal `sig` or, for 0, as a failed check of Blood's does, and
// answers its wait status. Its stderr goes to `err`.
int64_t omb_natives_sys_test_crash(const uint8_t *dir, size_t len, int32_t sig, int32_t err) {
    pid_t pid = fork();
    if (pid < 0) return -errno;
    if (pid == 0) {
        dup2(err, 2);
        signal(SIGABRT, SIG_DFL);
        signal(SIGSEGV, SIG_DFL);
#if defined(__APPLE__)
        signal(SIGPIPE, SIG_DFL);
        sigset_t pipe_signal;
        sigemptyset(&pipe_signal);
        sigaddset(&pipe_signal, SIGPIPE);
        if (sigprocmask(SIG_UNBLOCK, &pipe_signal, NULL) != 0) _exit(125);
        if (pthread_setname_np(sig == 0 ? "" : "named crash worker") != 0) _exit(125);
#endif
        omb_natives_sys_install_crash_reports(dir, len);
        if (sig != 0) raise(sig);
        _exit(101);
    }
    int status = 0;
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    return (int64_t)pid << 32 | (uint32_t)status;
}

int64_t omb_natives_sys_spawn(int32_t kind, int32_t in, int32_t out, int32_t err, int32_t raise_oom, int32_t argc, int32_t envc,
                              const uint8_t *text, size_t len);

// A process group leader cannot start a session. The hook belongs to the test copy only.
static void lead_group(void) {
    if (setpgid(0, 0) < 0) _exit(125);
}

// Change the caller's descriptors or fork hooks in a copy, never in the test runner. The copy
// returns the spawn errno by exit code. Fixture errors and unexpected success have separate codes.
int64_t omb_natives_sys_test_start(int32_t which) {
    pid_t pid = fork();
    if (pid < 0) return -errno;
    if (pid == 0) {
        int fd = open("/dev/null", O_RDWR);
        if (fd < 0 || dup2(fd, 3) < 0) _exit(125);
        if (fd != 3 && close(fd) < 0) _exit(125);
        if (which == 0) {
            if (pthread_atfork(NULL, NULL, lead_group) != 0) _exit(125);
        } else if (which == 1) {
            // The pipe can land at 0 and 1. Both are targets of dup2.
            for (int i = 0; i < 3; i++) if (close(i) < 0 && errno != EBADF) _exit(125);
        } else {
            // Leave room for the report writer and the three lifted streams, but not a directory.
            struct rlimit limit = {12, 12};
            for (int i = 0; i < 8; i++) if (dup2(3, i) < 0) _exit(125);
            for (int i = 8; i < 12; i++) if (close(i) < 0 && errno != EBADF) _exit(125);
            if (setrlimit(RLIMIT_NOFILE, &limit) < 0) _exit(125);
        }
        const uint8_t missing[] = "\0/no/such/program";
        const uint8_t check[] = "\0/bin/sh\0-c\0if ( : >&3 ) 2>/dev/null; then exit 5; fi; exit 0";
        int64_t child = omb_natives_sys_spawn(which == 0 ? 2 : 1, 3, 3, 3, 0, which == 2 ? 3 : 1, 0,
                                               which == 2 ? check : missing, which == 2 ? sizeof check : sizeof missing);
        if (child < 0) _exit((int)-child);
        if (which != 2) _exit(124);
        int status;
        while (waitpid((pid_t)child, &status, 0) < 0) if (errno != EINTR) _exit(125);
        _exit(WIFEXITED(status) ? WEXITSTATUS(status) : 125);
    }
    int status;
    while (waitpid(pid, &status, 0) < 0) if (errno != EINTR) return -errno;
    return WIFEXITED(status) ? WEXITSTATUS(status) : -EIO;
}
