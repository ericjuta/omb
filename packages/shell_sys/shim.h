// What the C files of `omb_shell_sys` share. Every call answers a result `>= 0`, or `-errno`.
#ifndef OMB_SHELL_SYS_SHIM_H
#define OMB_SHELL_SYS_SHIM_H

#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#if defined(__APPLE__) && !defined(_DARWIN_C_SOURCE)
#define _DARWIN_C_SOURCE
#endif
#include <errno.h>
#include <limits.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

#define RESULT(call) ((call) == -1 ? -(int64_t)errno : 0)

#if defined(__APPLE__)
#ifndef CLOCK_BOOTTIME
#define CLOCK_BOOTTIME CLOCK_MONOTONIC
#endif
#ifndef MSG_CMSG_CLOEXEC
#define MSG_CMSG_CLOEXEC 0
#endif
#include "darwin_process.h"
#include <sys/socket.h>

#define shim_pipe2 darwin_pipe2
#define shim_write_quiet darwin_write_quiet

static inline int shim_socket(int domain, int type, int protocol, int flags) {
    return darwin_flagged(socket(domain, type, protocol), flags);
}

static inline int shim_accept(int sock, struct sockaddr *addr, socklen_t *len, int flags) {
    return darwin_flagged(accept(sock, addr, len), flags);
}

static inline pid_t shim_fork(void) { return fork(); }
#else
#include <pthread.h>
#include <unistd.h>
#define shim_pipe2 pipe2
#define shim_socket(domain, type, protocol, flags) \
    socket(domain, type | ((flags) & O_CLOEXEC ? SOCK_CLOEXEC : 0) | ((flags) & O_NONBLOCK ? SOCK_NONBLOCK : 0), protocol)
#define shim_accept(sock, addr, len, flags) \
    accept4(sock, addr, len, ((flags) & O_CLOEXEC ? SOCK_CLOEXEC : 0) | ((flags) & O_NONBLOCK ? SOCK_NONBLOCK : 0))

// Like write(2), but a broken pipe gives EPIPE without raising SIGPIPE.
static inline ssize_t shim_write_quiet(int fd, const void *bytes, size_t len) {
    sigset_t pipe_signal, old, pending;
    sigemptyset(&pipe_signal);
    sigaddset(&pipe_signal, SIGPIPE);
    int error = pthread_sigmask(SIG_BLOCK, &pipe_signal, &old);
    if (error) { errno = error; return -1; }
    ssize_t n;
    do { n = write(fd, bytes, len); } while (n < 0 && errno == EINTR);
    error = errno;
    if (n < 0 && error == EPIPE && !sigismember(&old, SIGPIPE)) {
        // Linux sends the signal to this thread. Take it back before unblocking it.
        const struct timespec zero = {0, 0};
        if (sigpending(&pending) == 0 && sigismember(&pending, SIGPIPE))
            (void)sigtimedwait(&pipe_signal, NULL, &zero);
    }
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    errno = error;
    return n;
}
#define shim_fork _Fork
#endif

// Blood numbers signals as Linux does; macOS numbers some of them differently.
static inline int shim_signal_to_host(int linux_sig) {
#if defined(__APPLE__)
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
    default: return linux_sig < 0 || linux_sig >= 32 ? 0 : linux_sig;
    }
#else
    return linux_sig;
#endif
}
static inline int shim_signal_from_host(int host_sig) {
#if defined(__APPLE__)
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
#else
    return host_sig;
#endif
}

// Copies the `len` bytes of a path into `out` and ends it. 0, or `-errno` when no path can be that.
static inline int64_t shim_path(char out[PATH_MAX], const uint8_t *path, size_t len) {
    if (len >= PATH_MAX) return -ENAMETOOLONG;
    if (len != 0 && memchr(path, 0, len) != NULL) return -EINVAL;
    if (len != 0) memcpy(out, path, len);
    out[len] = 0;
    return 0;
}

#endif
