// What the OAuth callback asks of the system: its lease, and helper programs of the desktop. Every call answers a
// result `>= 0`, or `-errno`.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include "shim.h"
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <spawn.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

// Opens the file `path` and locks it as a whole for its open file description. `-EAGAIN` while someone else has
// the lock.
int64_t omb_natives_sys_oauth_lock(const uint8_t *path, size_t len) {
    char name[PATH_MAX];
    if (len >= sizeof name) return -ENAMETOOLONG;
    if (memchr(path, 0, len) != NULL) return -EINVAL;
    memcpy(name, path, len);
    name[len] = 0;
    int fd = open(name, O_RDWR | O_CREAT | O_CLOEXEC, 0600);
    if (fd < 0) return -errno;
    struct flock whole = {.l_type = F_WRLCK, .l_whence = SEEK_SET};
    int locked = fcntl(fd, F_OFD_SETLK, &whole);
#if defined(__APPLE__)
    if (locked != 0 && errno == EINVAL) locked = fcntl(fd, F_SETLK, &whole);
#endif
    if (locked == 0) return fd;
    int failed = errno;
    close(fd);
    return failed == EACCES ? -EAGAIN : -failed;
}

// Unlocks before closing: a child that another thread has just forked holds the open file until it runs its program.
int64_t omb_natives_sys_oauth_unlock(int32_t fd) {
    struct flock whole = {.l_type = F_UNLCK, .l_whence = SEEK_SET};
#if defined(__APPLE__)
    if (fcntl(fd, F_OFD_SETLK, &whole) != 0 && errno == EINVAL) (void)fcntl(fd, F_SETLK, &whole);
#else
    (void)fcntl(fd, F_OFD_SETLK, &whole);
#endif
    return close(fd) == 0 ? 0 : -errno;
}

// 1 when a datagram socket is bound to the abstract name, which is how old versions of omp hold a lock.
int64_t omb_natives_sys_oauth_name_bound(const uint8_t *name, size_t len) {
#if defined(__APPLE__)
    (void)name, (void)len;
    return 0;
#else
    struct sockaddr_un address = {.sun_family = AF_UNIX};
    if (len + 1 > sizeof address.sun_path) return -ENAMETOOLONG;
    memcpy(address.sun_path + 1, name, len);
    int fd = shim_socket(AF_UNIX, SOCK_DGRAM, 0, O_CLOEXEC);
    if (fd < 0) return -errno;
    socklen_t size = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + 1 + len);
    int64_t result = connect(fd, (struct sockaddr *)&address, size) == 0 ? 1 : -errno;
    close(fd);
    return result;
#endif
}

static const char *path_of(char *const *envp) {
    for (; *envp != NULL; envp++) {
        if (strncmp(*envp, "PATH=", 5) == 0) return *envp + 5;
    }
    return "/bin:/usr/bin";
}

// Starts `argv[0]` as `execvp` finds it with the child's own `PATH`. Answers its pid, or `-errno`.
static int64_t start(const posix_spawn_file_actions_t *actions, const posix_spawnattr_t *attr, char **argv, char **envp) {
    pid_t pid;
    if (strchr(argv[0], '/') != NULL) {
        int failed = posix_spawn(&pid, argv[0], actions, attr, argv, envp);
        return failed ? -failed : pid;
    }
    int refused = 0;
    size_t name = strlen(argv[0]);
    for (const char *dir = path_of(envp);; dir++) {
        size_t len = strcspn(dir, ":");
        char file[PATH_MAX];
        if (len + 1 + name < sizeof file) {
            memcpy(file, dir, len);
            if (len > 0) file[len] = '/';
            memcpy(file + len + (len > 0), argv[0], name + 1);
            int failed = posix_spawn(&pid, file, actions, attr, argv, envp);
            if (!failed) return pid;
            if (failed == EACCES) refused = 1;
            else if (failed != ENOENT && failed != ENOTDIR && failed != ESTALE && failed != ENODEV && failed != ETIMEDOUT) return -failed;
        }
        dir += len;
        if (*dir == 0) return refused ? -EACCES : -ENOENT;
    }
}

// Starts a program without input. `text` has, each ended by a NUL, its working directory, `argc` arguments and `envc`
// variables. Its output goes to `out_fd` and `err_fd`.
int64_t omb_natives_sys_oauth_spawn(uint8_t *text, size_t len, int32_t argc, int32_t envc, int32_t out_fd, int32_t err_fd) {
    if (argc < 1 || envc < 0 || len == 0 || text[len - 1] != 0) return -EINVAL;
    char **words = calloc((size_t)argc + (size_t)envc + 2, sizeof *words);
    if (words == NULL) return -ENOMEM;
    char *at = (char *)text;
    const char *cwd = at;
    for (int32_t i = 0; i < argc + envc; i++) {
        at += strlen(at) + 1;
        words[i < argc ? i : i + 1] = at;
    }
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attr;
    sigset_t none, usual;
    sigemptyset(&none);
    sigemptyset(&usual);
    sigaddset(&usual, SIGPIPE);
    int failed = posix_spawn_file_actions_init(&actions);
    if (failed) {
        free(words);
        return -failed;
    }
    failed = posix_spawnattr_init(&attr);
    if (failed) {
        posix_spawn_file_actions_destroy(&actions);
        free(words);
        return -failed;
    }
    if (!failed) failed = posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0);
    if (!failed) failed = posix_spawn_file_actions_adddup2(&actions, out_fd, 1);
    if (!failed) failed = posix_spawn_file_actions_adddup2(&actions, err_fd, 2);
    if (!failed) failed = posix_spawn_file_actions_addchdir_np(&actions, cwd);
    if (!failed) failed = posix_spawnattr_setsigmask(&attr, &none);
    if (!failed) failed = posix_spawnattr_setsigdefault(&attr, &usual);
    if (!failed) failed = posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF);
    int64_t result = failed ? -failed : start(&actions, &attr, words, words + argc + 1);
    posix_spawnattr_destroy(&attr);
    posix_spawn_file_actions_destroy(&actions);
    free(words);
    return result;
}

// For tests: holds a lock as old versions of omp do. Answers the socket, which ends it when it is closed.
int64_t omb_natives_sys_oauth_test_bind_name(const uint8_t *name, size_t len) {
    struct sockaddr_un address = {.sun_family = AF_UNIX};
    if (len + 1 > sizeof address.sun_path) return -ENAMETOOLONG;
    memcpy(address.sun_path + 1, name, len);
    int fd = shim_socket(AF_UNIX, SOCK_DGRAM, 0, O_CLOEXEC);
    if (fd < 0) return -errno;
    if (bind(fd, (struct sockaddr *)&address, (socklen_t)(offsetof(struct sockaddr_un, sun_path) + 1 + len)) == 0) return fd;
    int failed = errno;
    close(fd);
    return -failed;
}
