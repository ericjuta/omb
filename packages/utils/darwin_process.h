// macOS has no pidfds, `pipe2`, or `sigtimedwait`. This gives their meaning with what it has. The
// same file is in `omb_shell_sys` and `omb_utils`: a package compiles only its own C.
//
// A handle is a kqueue that becomes readable when its process ends. Beside it stand the number and the
// start time of the process, which together name one process for good: a start time survives `exec`,
// and a number given out again has a later one.
#ifndef OMB_DARWIN_PROCESS_H
#define OMB_DARWIN_PROCESS_H
#if defined(__APPLE__)

#include <errno.h>
#include <fcntl.h>
#include <libproc.h>
#include <mach/mach.h>
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/proc.h>
#include <sys/sysctl.h>
#include <unistd.h>

// Adds O_CLOEXEC and O_NONBLOCK of `flags` to `fd`. 0, or -1 with `errno`.
static inline int darwin_set_flags(int fd, int flags) {
    if ((flags & O_CLOEXEC) && fcntl(fd, F_SETFD, FD_CLOEXEC) < 0) return -1;
    if (flags & O_NONBLOCK) {
        int now = fcntl(fd, F_GETFL);
        if (now < 0 || fcntl(fd, F_SETFL, now | O_NONBLOCK) < 0) return -1;
    }
    return 0;
}

// `fd` with `flags`, or -1 with `errno` and `fd` closed. Passes a failed `fd` on.
static inline int darwin_flagged(int fd, int flags) {
    if (fd < 0 || darwin_set_flags(fd, flags) == 0) return fd;
    int error = errno;
    close(fd);
    errno = error;
    return -1;
}

static inline int darwin_pipe2(int ends[2], int flags) {
    if (pipe(ends) != 0) return -1;
    if (darwin_set_flags(ends[0], flags) == 0 && darwin_set_flags(ends[1], flags) == 0) return 0;
    int error = errno;
    close(ends[0]);
    close(ends[1]);
    errno = error;
    return -1;
}

// `write` that raises no SIGPIPE. macOS sends that signal to the process and not to the thread that
// writes, so blocking it here would let another thread die of it. The flag belongs to the open file,
// which other processes may share: it goes back to what it was.
static inline ssize_t darwin_write_quiet(int fd, const void *bytes, size_t len) {
    struct sigaction now;
    if (sigaction(SIGPIPE, NULL, &now) == 0 && now.sa_handler == SIG_IGN) return write(fd, bytes, len);
    int before = fcntl(fd, F_GETNOSIGPIPE);
    if (before == 0) fcntl(fd, F_SETNOSIGPIPE, 1);
    ssize_t n = write(fd, bytes, len);
    int error = errno;
    if (before == 0) fcntl(fd, F_SETNOSIGPIPE, 0);
    errno = error;
    return n;
}

struct darwin_handle { int fd; pid_t pid; struct timeval started; };
static pthread_mutex_t darwin_handles_lock = PTHREAD_MUTEX_INITIALIZER;
static struct darwin_handle *darwin_handles;
static size_t darwin_handles_len, darwin_handles_room;

// What the kernel knows of `pid`, also when it has ended and nobody reaped it. 0, or an errno.
static inline int darwin_kinfo(pid_t pid, struct kinfo_proc *kp) {
    int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
    size_t size = sizeof *kp;
    memset(kp, 0, sizeof *kp);
    if (sysctl(mib, 4, kp, &size, NULL, 0) != 0) return errno;
    return size == 0 || kp->kp_proc.p_pid != pid ? ESRCH : 0;
}

static inline int darwin_same_start(struct timeval a, struct timeval b) { return a.tv_sec == b.tv_sec && a.tv_usec == b.tv_usec; }

// A close-on-exec handle, or -1 with `errno`: ESRCH when there is no such process.
static inline int darwin_pidfd_open(pid_t pid) {
    struct kinfo_proc kp;
    int error = pid <= 0 ? EINVAL : darwin_kinfo(pid, &kp);
    if (error) { errno = error; return -1; }
    int fd = darwin_flagged(kqueue(), O_CLOEXEC);
    if (fd < 0) return -1;
    struct timeval started = kp.kp_proc.p_starttime;
    struct kevent ev;
    EV_SET(&ev, (uintptr_t)pid, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
    // No watch on a process that has ended: an event of our own makes the handle readable, as a
    // pidfd of a zombie is.
    if (kevent(fd, &ev, 1, NULL, 0, NULL) < 0) {
        error = errno;
        if (error == ESRCH) {
            EV_SET(&ev, 1, EVFILT_USER, EV_ADD, NOTE_TRIGGER, 0, NULL);
            error = kevent(fd, &ev, 1, NULL, 0, NULL) < 0 ? errno : 0;
        }
    } else {
        // The watch is on whoever has the number now.
        int gone = darwin_kinfo(pid, &kp);
        if (!gone && !darwin_same_start(kp.kp_proc.p_starttime, started)) error = ESRCH;
    }
    pthread_mutex_lock(&darwin_handles_lock);
    if (!error && darwin_handles_len == darwin_handles_room) {
        size_t room = darwin_handles_room ? 2 * darwin_handles_room : 64;
        struct darwin_handle *more = realloc(darwin_handles, room * sizeof *more);
        if (more) { darwin_handles = more; darwin_handles_room = room; } else error = ENOMEM;
    }
    if (!error) darwin_handles[darwin_handles_len++] = (struct darwin_handle){ fd, pid, started };
    pthread_mutex_unlock(&darwin_handles_lock);
    if (!error) return fd;
    close(fd);
    errno = error;
    return -1;
}

// To be called before each `close` of a descriptor that may be a handle.
static inline void darwin_pidfd_forget(int fd) {
    pthread_mutex_lock(&darwin_handles_lock);
    for (size_t i = 0; i < darwin_handles_len; i++) {
        if (darwin_handles[i].fd != fd) continue;
        darwin_handles[i] = darwin_handles[--darwin_handles_len];
        break;
    }
    pthread_mutex_unlock(&darwin_handles_lock);
}

// Names the program that `pid` runs now in a way that a signal can be addressed to.
static inline int darwin_audit_token(pid_t pid, audit_token_t *token) {
    mach_port_t task = MACH_PORT_NULL;
    if (task_name_for_pid(mach_task_self(), pid, &task) != KERN_SUCCESS) return 0;
    mach_msg_type_number_t count = TASK_AUDIT_TOKEN_COUNT;
    kern_return_t got = task_info(task, TASK_AUDIT_TOKEN, (task_info_t)token, &count);
    mach_port_deallocate(mach_task_self(), task);
    return got == KERN_SUCCESS;
}

// Sends `sig`, a number of macOS, to the process of the handle and never to a later one with its
// number. 0, or -1 with `errno`: ESRCH once it was reaped. As on Linux a zombie takes every signal.
static inline int darwin_pidfd_signal(int fd, int sig) {
    struct darwin_handle h = { .fd = -1 };
    pthread_mutex_lock(&darwin_handles_lock);
    for (size_t i = 0; i < darwin_handles_len; i++) if (darwin_handles[i].fd == fd) { h = darwin_handles[i]; break; }
    pthread_mutex_unlock(&darwin_handles_lock);
    if (h.fd < 0) { errno = EBADF; return -1; }
    for (;;) {
        // The token first: if the process is still ours afterwards, the token is one of its own.
        audit_token_t token;
        int named = sig != 0 && darwin_audit_token(h.pid, &token);
        struct kinfo_proc kp;
        int error = darwin_kinfo(h.pid, &kp);
        if (!error && !darwin_same_start(kp.kp_proc.p_starttime, h.started)) error = ESRCH;
        if (error) { errno = error; return -1; }
        if (sig == 0 || kp.kp_proc.p_stat == SZOMB) return 0;
        // Without a token it belongs to another user, and `kill` decides whether we may.
        if (!named) return kill(h.pid, sig);
        error = proc_signal_with_audittoken(&token, sig);
        if (error == 0) return 0;
        // It ended, or runs another program since the token was made: look again.
        if (error != ESRCH) { errno = error; return -1; }
    }
}

#endif
#endif
