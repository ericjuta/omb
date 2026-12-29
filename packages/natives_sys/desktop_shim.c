// Sockets of the display server and the message bus. Every call answers a result `>= 0`, or `-errno`.
// Nothing here raises `SIGPIPE`, and every descriptor is closed on exec.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include "shim.h"
#include <errno.h>
#include <fcntl.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

// As many descriptors as one message may carry (the kernel's `SCM_MAX_FD`).
enum { DESK_MAX_FDS = 253 };

#if defined(__APPLE__)
// The IPC connector distinguishes a full queue from a stale path on Darwin.
extern int64_t omb_natives_sys_socket_connect(const uint8_t *path, size_t path_len);
#else
// The address of a Unix-domain socket: a path, or with `is_abstract` a name in the abstract namespace.
static int64_t desk_unix_address(struct sockaddr_un *un, socklen_t *len, const uint8_t *name, size_t name_len, int is_abstract) {
    memset(un, 0, sizeof *un);
    un->sun_family = AF_UNIX;
    if (name_len == 0 || name_len >= sizeof un->sun_path) return -EINVAL;
    if (!is_abstract && memchr(name, 0, name_len) != NULL) return -EINVAL;
    memcpy(un->sun_path + (is_abstract ? 1 : 0), name, name_len);
    *len = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + name_len + 1);
    return 0;
}
#endif

// Connects a socket that never blocks. A server whose queue is full answers `EAGAIN`.
int64_t omb_natives_sys_desk_connect_unix(const uint8_t *name, size_t name_len, int32_t is_abstract) {
#if defined(__APPLE__)
    if (is_abstract) return -ENOTSUP;
    return omb_natives_sys_socket_connect(name, name_len);
#else
    struct sockaddr_un un;
    socklen_t len;
    int64_t bad = desk_unix_address(&un, &len, name, name_len, is_abstract);
    if (bad) return bad;
    int fd = shim_socket(AF_UNIX, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    if (connect(fd, (struct sockaddr *)&un, len) == 0) return fd;
    int64_t failed = -errno;
    close(fd);
    return failed;
#endif
}

// Sends a prefix of `data`, and all of `fds` with its first byte. The caller keeps its descriptors.
int64_t omb_natives_sys_desk_send(int32_t fd, const uint8_t *data, size_t len, const int32_t *fds, size_t fd_count) {
    if (fd_count > DESK_MAX_FDS || len == 0) return -EINVAL;
    struct iovec part = {.iov_base = (void *)data, .iov_len = len};
    struct msghdr msg = {.msg_iov = &part, .msg_iovlen = 1};
    union {
        struct cmsghdr align;
        char room[CMSG_SPACE(DESK_MAX_FDS * sizeof(int))];
    } control;
    if (fd_count != 0) {
        memset(&control, 0, sizeof control);
        msg.msg_control = control.room;
        msg.msg_controllen = CMSG_SPACE(fd_count * sizeof(int));
        struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
        head->cmsg_level = SOL_SOCKET;
        head->cmsg_type = SCM_RIGHTS;
        head->cmsg_len = CMSG_LEN(fd_count * sizeof(int));
        memcpy(CMSG_DATA(head), fds, fd_count * sizeof(int));
    }
    ssize_t n;
    do { n = sendmsg(fd, &msg, MSG_NOSIGNAL | MSG_DONTWAIT); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
}

// Darwin has no MSG_CMSG_CLOEXEC. Either the whole batch is safe to return or none of it is.
int64_t omb_natives_sys_desk_cloexec_all(const int32_t *fds, size_t count) {
    for (size_t i = 0; i < count; i++) {
        if (fcntl(fds[i], F_SETFD, FD_CLOEXEC) == 0) continue;
        int failed = errno;
        for (size_t j = 0; j < count; j++) close(fds[j]);
        return -failed;
    }
    return 0;
}

// Reads what there is. The upper half of the answer counts the descriptors that came, which are now
// the caller's. When more came than fit in `fds`, all are closed and the call fails with `EMSGSIZE`.
int64_t omb_natives_sys_desk_recv(int32_t fd, uint8_t *out, size_t len, int32_t *fds, size_t fd_room) {
    struct iovec part = {.iov_base = out, .iov_len = len};
    union {
        struct cmsghdr align;
        char room[CMSG_SPACE(DESK_MAX_FDS * sizeof(int))];
    } control;
    struct msghdr msg = {.msg_iov = &part, .msg_iovlen = 1, .msg_control = control.room, .msg_controllen = sizeof control.room};
    ssize_t n;
    do { n = recvmsg(fd, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT); } while (n < 0 && errno == EINTR);
    if (n < 0) return -errno;
    size_t count = 0;
    int full = (msg.msg_flags & MSG_CTRUNC) != 0;
    for (struct cmsghdr *head = CMSG_FIRSTHDR(&msg); head != NULL; head = CMSG_NXTHDR(&msg, head)) {
        if (head->cmsg_level != SOL_SOCKET || head->cmsg_type != SCM_RIGHTS) continue;
        size_t here = (head->cmsg_len - CMSG_LEN(0)) / sizeof(int);
        for (size_t i = 0; i < here; i++) {
            int got;
            memcpy(&got, CMSG_DATA(head) + i * sizeof(int), sizeof got);
            if (count < fd_room) fds[count++] = got;
            else {
                close(got);
                full = 1;
            }
        }
    }
    if (full) {
        for (size_t i = 0; i < count; i++) close(fds[i]);
        return -EMSGSIZE;
    }
#if defined(__APPLE__)
    int64_t bad = omb_natives_sys_desk_cloexec_all(fds, count);
    if (bad) return bad;
#endif
    return (int64_t)count << 32 | n;
}

int64_t omb_natives_sys_desk_set_nonblocking(int32_t fd) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) != 0) return -errno;
    return fd;
}

// The name of this machine; answers its length.
int64_t omb_natives_sys_desk_hostname(uint8_t *out, size_t len) {
    char name[256];
    if (gethostname(name, sizeof name) != 0) return -errno;
    name[sizeof name - 1] = 0;
    size_t n = strlen(name);
    if (n > len) return -ERANGE;
    memcpy(out, name, n);
    return (int64_t)n;
}

int64_t omb_natives_sys_desk_euid(void) { return (int64_t)geteuid(); }

int64_t omb_natives_sys_desk_getpid(void) { return (int64_t)getpid(); }
