#include "shim.h"
#include <unistd.h>

#if defined(__APPLE__)
#include <sys/event.h>
#include <sys/resource.h>
#else
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#endif

// One pending signal in shell numbering, or zero when the watcher is empty. Blood sets its watcher up
// with `kevent64`, and the kernel refuses `kevent` on such a queue with EINVAL.
int64_t omb_shell_sys_take_signal(int32_t fd) {
#if defined(__APPLE__)
    const struct timespec now = {0, 0};
    struct kevent64_s event;
    int n;
    do { n = kevent64(fd, NULL, 0, &event, 1, 0, &now); } while (n < 0 && errno == EINTR);
    if (n < 0) return -errno;
    if (n == 0) return 0;
    if (event.flags & EV_ERROR) return event.data ? -event.data : -EIO;
    if (event.filter != EVFILT_SIGNAL) return -EINVAL;
    if (event.ident != SIGHUP && event.ident != SIGINT && event.ident != SIGQUIT && event.ident != SIGTERM) return -EINVAL;
    return shim_signal_from_host((int)event.ident);
#else
    (void)fd;
    return -ENOTSUP;
#endif
}

int64_t omb_shell_sys_cpu_times(uint64_t *out, size_t len) {
#if defined(__APPLE__)
    if (len < 4) return -EINVAL;
    struct rusage self, children;
    if (getrusage(RUSAGE_SELF, &self) != 0) return -errno;
    if (getrusage(RUSAGE_CHILDREN, &children) != 0) return -errno;
    const struct timeval values[] = {self.ru_utime, self.ru_stime, children.ru_utime, children.ru_stime};
    for (int i = 0; i < 4; i++)
        out[i] = (uint64_t)values[i].tv_sec * 1000000000ULL + (uint64_t)values[i].tv_usec * 1000ULL;
    return 0;
#else
    (void)out;
    (void)len;
    return -ENOTSUP;
#endif
}

// Whether SIGINT has its default disposition. Darwin does not publish a child's thread masks.
int64_t omb_shell_sys_default_interrupt(int32_t pid) {
#if defined(__APPLE__)
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    sigset_t handled = kp.kp_proc.p_sigignore | kp.kp_proc.p_sigcatch;
    return !sigismember(&handled, SIGINT);
#else
    (void)pid;
    return -ENOTSUP;
#endif
}

// Whether process `pid` ignores SIGHUP.
int64_t omb_shell_sys_ignores_hangup(int32_t pid) {
#if defined(__APPLE__)
    struct kinfo_proc kp;
    int error = darwin_kinfo(pid, &kp);
    if (error) return -error;
    sigset_t ignored = kp.kp_proc.p_sigignore;
    return sigismember(&ignored, SIGHUP);
#else
    char text[4096];
    snprintf(text, sizeof text, "/proc/%d/status", (int)pid);
    int fd = open(text, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -errno;
    ssize_t n = read(fd, text, sizeof text - 1);
    int error = errno;
    close(fd);
    if (n < 0) return -error;
    text[n] = 0;
    const char *line = strstr(text, "\nSigIgn:");
    return line ? (int64_t)(strtoull(line + 8, NULL, 16) & 1) : -ENODATA;
#endif
}

int64_t omb_shell_sys_host_name(uint8_t *out, size_t len) {
    if (gethostname((char *)out, len) != 0) return -errno;
    size_t used = strnlen((char *)out, len);
    return used == len ? -ENAMETOOLONG : (int64_t)used;
}
