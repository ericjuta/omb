// Runs one child process in a session of its own, with no controlling terminal, and collects a
// bounded part of what it writes. The caller drives it in steps, so it can give up on a deadline or
// a cancellation between two of them. Calls on one handle must not overlap.
//
// Every call answers a result `>= 0`, or `-errno`.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#if defined(__APPLE__)
#include <sys/event.h>
#else
#include <sys/syscall.h>
#endif
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#if defined(__APPLE__)
static int run_pipe2(int ends[2], int flags) {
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

static int run_pidfd_open(pid_t pid) {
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
#define run_pipe2 pipe2
static int run_pidfd_open(pid_t pid) { return (int)syscall(SYS_pidfd_open, pid, 0); }
#endif

// A descendant can keep the pipes open after the child exits. Its output is not waited for longer.
enum { DRAIN_MS = 1000, CHUNK = 65536 };

struct stream {
    int fd;
    char *data;
    size_t len, cap;
    int truncated;
};

struct run {
    pid_t pid;
    int pidfd;
    int reaped, status;
    int64_t exited_at;
    size_t limit;
    struct stream out[2];
    int in_fd;
    char *input;
    size_t input_len, input_at;
};

static int64_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

static void close_fd(int *fd) {
    if (*fd >= 0) close(*fd);
    *fd = -1;
}

// Splits a blob of NUL-terminated strings into a NULL-terminated array.
static char **split(const char *blob, size_t len) {
    size_t n = 0;
    for (size_t i = 0; i < len; i++) n += blob[i] == 0;
    char **out = calloc(n + 1, sizeof *out);
    if (!out) return NULL;
    size_t at = 0;
    for (size_t i = 0; i < n; i++) {
        out[i] = (char *)blob + at;
        at += strlen(blob + at) + 1;
    }
    return out;
}

static void drop(struct run *r) {
    close_fd(&r->out[0].fd);
    close_fd(&r->out[1].fd);
    close_fd(&r->in_fd);
    close_fd(&r->pidfd);
    free(r->out[0].data);
    free(r->out[1].data);
    free(r->input);
    free(r);
}

// `argv` and `env` are blobs of NUL-terminated strings; `cwd` ends in a NUL. `merge` sends standard
// error to the same pipe as standard output. Without `piped` the child reads the null device.
int64_t omb_vcs_spawn(const char *argv, size_t argv_len, const char *env, size_t env_len, const char *cwd,
                      size_t cwd_len, int32_t merge, int32_t piped, const char *input, size_t input_len,
                      uint64_t limit) {
    (void)cwd_len;
    struct run *r = calloc(1, sizeof *r);
    if (!r) return -ENOMEM;
    r->out[0].fd = r->out[1].fd = r->in_fd = r->pidfd = -1;
    r->limit = limit;
    char **args = split(argv, argv_len), **vars = split(env, env_len);
    int out[2] = { -1, -1 }, err[2] = { -1, -1 }, in[2] = { -1, -1 };
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attrs;
    int actions_error = posix_spawn_file_actions_init(&actions);
    int attrs_error = posix_spawnattr_init(&attrs);
    int code = actions_error ? actions_error : attrs_error;
    if (!code && (!args || !vars || !args[0])) code = EINVAL;
    if (!code && run_pipe2(out, O_CLOEXEC)) code = errno;
    if (!code && !merge && run_pipe2(err, O_CLOEXEC)) code = errno;
    if (!code && piped && run_pipe2(in, O_CLOEXEC)) code = errno;
#if defined(__APPLE__)
    // SIGPIPE goes to the process on macOS. Only this handle owns the write end.
    if (!code && piped && fcntl(in[1], F_SETNOSIGPIPE, 1) < 0) code = errno;
#endif
    if (!code && piped) {
        r->input = malloc(input_len ? input_len : 1);
        if (!r->input) code = ENOMEM;
        else if (input_len) memcpy(r->input, input, input_len);
        r->input_len = input_len;
    }
    if (!code) {
        if (piped) code = posix_spawn_file_actions_adddup2(&actions, in[0], 0);
        else code = posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0);
        if (!code) code = posix_spawn_file_actions_adddup2(&actions, out[1], 1);
        if (!code) code = posix_spawn_file_actions_adddup2(&actions, merge ? out[1] : err[1], 2);
#if defined(__APPLE__) && __ENVIRONMENT_MAC_OS_X_VERSION_MIN_REQUIRED__ >= 260000
        if (!code) code = posix_spawn_file_actions_addchdir(&actions, cwd);
#else
        if (!code) code = posix_spawn_file_actions_addchdir_np(&actions, cwd);
#endif
        sigset_t none, all;
        sigemptyset(&none);
        sigfillset(&all);
        if (!code) code = posix_spawnattr_setsigmask(&attrs, &none);
        if (!code) code = posix_spawnattr_setsigdefault(&attrs, &all);
        if (!code) code = posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETSID | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF);
        if (!code) code = posix_spawnp(&r->pid, args[0], &actions, &attrs, args, vars);
    }
    if (!actions_error) posix_spawn_file_actions_destroy(&actions);
    if (!attrs_error) posix_spawnattr_destroy(&attrs);
    free(args);
    free(vars);
    close_fd(&out[1]);
    close_fd(&err[1]);
    close_fd(&in[0]);
    r->out[0].fd = out[0];
    r->out[1].fd = err[0];
    r->in_fd = in[1];
    if (code) {
        drop(r);
        return -code;
    }
#if defined(__APPLE__)
    if (r->in_fd >= 0 && fcntl(r->in_fd, F_SETFL, O_NONBLOCK) < 0) code = errno;
    if (!code) r->pidfd = run_pidfd_open(r->pid);
    if (!code && r->pidfd < 0) code = errno;
    if (code) {
        kill(r->pid, SIGKILL);
        while (waitpid(r->pid, NULL, 0) < 0 && errno == EINTR) {}
        drop(r);
        return -code;
    }
#else
    if (r->in_fd >= 0) fcntl(r->in_fd, F_SETFL, O_NONBLOCK);
    r->pidfd = run_pidfd_open(r->pid);
#endif
    return (int64_t)(intptr_t)r;
}

static void keep(struct run *r, struct stream *s, const char *data, size_t n) {
    if (s->truncated) return;
    size_t room = r->limit - s->len;
    if (n > room) {
        n = room;
        s->truncated = 1;
    }
    if (s->len + n > s->cap) {
        size_t cap = s->cap ? s->cap * 2 : CHUNK;
        while (cap < s->len + n) cap *= 2;
        char *grown = realloc(s->data, cap);
        if (!grown) {
            s->truncated = 1;
            return;
        }
        s->data = grown;
        s->cap = cap;
    }
    if (n) memcpy(s->data + s->len, data, n);
    s->len += n;
}

static void read_some(struct run *r, struct stream *s) {
    char buf[CHUNK];
    ssize_t n = read(s->fd, buf, sizeof buf);
    if (n > 0) keep(r, s, buf, (size_t)n);
    else if (n == 0 || (errno != EINTR && errno != EAGAIN)) close_fd(&s->fd);
}

// A child that stops reading closes the pipe; its exit status is the answer then, not this write.
static void write_some(struct run *r) {
#if !defined(__APPLE__)
    sigset_t pipe_only, before;
    sigemptyset(&pipe_only);
    sigaddset(&pipe_only, SIGPIPE);
    pthread_sigmask(SIG_BLOCK, &pipe_only, &before);
#endif
    ssize_t n = write(r->in_fd, r->input + r->input_at, r->input_len - r->input_at);
    int code = errno;
#if !defined(__APPLE__)
    if (n < 0 && code == EPIPE) {
        struct timespec zero = { 0, 0 };
        while (sigtimedwait(&pipe_only, NULL, &zero) < 0 && errno == EINTR) {}
    }
    pthread_sigmask(SIG_SETMASK, &before, NULL);
#endif
    if (n > 0) r->input_at += (size_t)n;
    else if (n < 0 && code != EINTR && code != EAGAIN) close_fd(&r->in_fd);
    if (r->input_at == r->input_len) close_fd(&r->in_fd);
}

// Takes what there is, without waiting. Answers 1 once the child has exited and its output is complete or no longer waited for.
int64_t omb_vcs_step(int64_t handle) {
    struct run *r = (struct run *)(intptr_t)handle;
    if (r->in_fd >= 0 && r->input_at == r->input_len) close_fd(&r->in_fd);
    if (!r->reaped) {
        pid_t got = waitpid(r->pid, &r->status, WNOHANG);
        if (got == r->pid || (got < 0 && errno == ECHILD)) {
            r->reaped = 1;
            r->exited_at = now_ms();
            close_fd(&r->in_fd);
        }
    }
    int open = r->out[0].fd >= 0 || r->out[1].fd >= 0;
    if (r->reaped && (!open || now_ms() - r->exited_at >= DRAIN_MS)) return 1;
    struct pollfd fds[4] = {
        { r->out[0].fd, POLLIN, 0 },
        { r->out[1].fd, POLLIN, 0 },
        { r->in_fd, POLLOUT, 0 },
        { r->reaped ? -1 : r->pidfd, POLLIN, 0 },
    };
    if (poll(fds, 4, 0) <= 0) return 0;
    for (int i = 0; i < 2; i++)
        if (fds[i].revents) read_some(r, &r->out[i]);
    if (fds[2].revents) write_some(r);
    // With nothing left to wait for, the caller would sleep for its whole step.
    return r->reaped && r->out[0].fd < 0 && r->out[1].fd < 0;
}

// What the next step may wait for: 0 and 1 the output and 2 the input of the child, 3 its end. -1 when there is nothing (more) of it.
int64_t omb_vcs_waits_for(int64_t handle, int32_t which) {
    struct run *r = (struct run *)(intptr_t)handle;
    return which < 2 ? r->out[which].fd : which == 2 ? r->in_fd : r->reaped ? -1 : r->pidfd;
}

int64_t omb_vcs_signal(int64_t handle, int32_t sig) {
    struct run *r = (struct run *)(intptr_t)handle;
    return !r->reaped && kill(r->pid, sig) < 0 ? -errno : 0;
}

// Signals all that is left of the child's process group, also when the child itself has exited; `sig` 0 only asks whether something is left.
// The group has the number of the child, which no new process gets while the group has a member. So ask at short intervals, and stop at the first error.
int64_t omb_vcs_signal_group(int64_t handle, int32_t sig) {
    return kill(-((struct run *)(intptr_t)handle)->pid, sig) < 0 ? -errno : 0;
}

int64_t omb_vcs_reaped(int64_t handle) { return ((struct run *)(intptr_t)handle)->reaped; }

int64_t omb_vcs_pid(int64_t handle) { return ((struct run *)(intptr_t)handle)->pid; }

// The exit code, or 256 when a signal ended the child.
int64_t omb_vcs_code(int64_t handle) {
    struct run *r = (struct run *)(intptr_t)handle;
    return WIFEXITED(r->status) ? WEXITSTATUS(r->status) : 256;
}

int64_t omb_vcs_len(int64_t handle, int32_t which) {
    return (int64_t)((struct run *)(intptr_t)handle)->out[which].len;
}

int64_t omb_vcs_truncated(int64_t handle, int32_t which) {
    return ((struct run *)(intptr_t)handle)->out[which].truncated;
}

int64_t omb_vcs_take(int64_t handle, int32_t which, char *to, size_t n) {
    struct stream *s = &((struct run *)(intptr_t)handle)->out[which];
    if (n > s->len) n = s->len;
    if (n) memcpy(to, s->data, n);
    return (int64_t)n;
}

// Ends the handle; a child that is still running is killed.
void omb_vcs_end(int64_t handle) {
    struct run *r = (struct run *)(intptr_t)handle;
    if (!r->reaped) {
        kill(r->pid, SIGKILL);
        while (waitpid(r->pid, &r->status, 0) < 0 && errno == EINTR) {}
    }
    drop(r);
}
