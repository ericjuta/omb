// The calls of the process builtins that `omb_shell_sys` has not: `sigqueue` through a pidfd, and two
// constants of `sysconf`. Every one answers a result >= 0, or -errno.
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdint.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>

// `sigqueue(pid, sig, value)` as glibc fills it in, but through `pidfd`, which can never reach a
// process that took the number over.
int64_t omb_builtins_proc_pidfd_queue(int32_t pidfd, int32_t sig, int32_t value) {
#if defined(__APPLE__)
    // There is no sigqueue. `pkill` refuses the option before it comes here.
    (void)pidfd, (void)sig, (void)value;
    return -ENOSYS;
#else
    siginfo_t info;
    memset(&info, 0, sizeof info);
    info.si_signo = sig;
    info.si_code = SI_QUEUE;
    info.si_pid = getpid();
    info.si_uid = getuid();
    info.si_value.sival_int = value;
    long done = syscall(SYS_pidfd_send_signal, pidfd, sig, &info, 0);
    return done < 0 ? -errno : 0;
#endif
}

int64_t omb_builtins_proc_clock_ticks(void) {
    long ticks = sysconf(_SC_CLK_TCK);
    return ticks > 0 ? ticks : -EINVAL;
}

int64_t omb_builtins_proc_page_size(void) {
    long size = sysconf(_SC_PAGESIZE);
    return size > 0 ? size : -EINVAL;
}
