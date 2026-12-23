// What the tests need and the package does not.
#include "shim.h"

#include <signal.h>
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
        omb_natives_sys_install_crash_reports(dir, len);
        if (sig != 0) raise(sig);
        _exit(101);
    }
    int status = 0;
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    return (int64_t)pid << 32 | (uint32_t)status;
}
