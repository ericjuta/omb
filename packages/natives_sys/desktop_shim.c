// Sockets of the display server and the message bus. Every call answers a result `>= 0`, or `-errno`.
// Nothing here raises `SIGPIPE`, and every descriptor is closed on exec.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <poll.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <unistd.h>

// As many descriptors as one message may carry (the kernel's `SCM_MAX_FD`).
enum { DESK_MAX_FDS = 253 };

static int64_t desk_done(int fd, int64_t result) {
    if (result < 0) close(fd);
    return result;
}

static int64_t desk_nonblocking(int fd) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) != 0) return -errno;
    return fd;
}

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

// Connects a socket and leaves it non-blocking. A server that accepts nobody fails with `ETIMEDOUT`.
int64_t omb_natives_sys_desk_connect_unix(const uint8_t *name, size_t name_len, int32_t is_abstract, int32_t timeout_ms) {
    struct sockaddr_un un;
    socklen_t len;
    int64_t bad = desk_unix_address(&un, &len, name, name_len, is_abstract);
    if (bad) return bad;
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return -errno;
    struct timeval limit = {timeout_ms / 1000, (timeout_ms % 1000) * 1000};
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
    int failed;
    do { failed = connect(fd, (struct sockaddr *)&un, len); } while (failed != 0 && errno == EINTR);
    if (failed != 0) return desk_done(fd, errno == EAGAIN ? -ETIMEDOUT : -errno);
    return desk_done(fd, desk_nonblocking(fd));
}

// Connects to a host over TCP and leaves the socket non-blocking. `family` is 0, 4 or 6. `peer` gets 4
// or 6 and the 4 or 16 bytes of the address. A name nobody knows fails with
// `EADDRNOTAVAIL`.
int64_t omb_natives_sys_desk_connect_tcp(const uint8_t *host, size_t host_len, int32_t port, int32_t family, int32_t timeout_ms,
                                         uint8_t *peer, size_t peer_len) {
    char name[NI_MAXHOST], service[16];
    if (host_len == 0 || host_len >= sizeof name || memchr(host, 0, host_len) != NULL || peer_len < 17) return -EINVAL;
    memcpy(name, host, host_len);
    name[host_len] = 0;
    snprintf(service, sizeof service, "%d", port);
    struct addrinfo hints, *found = NULL;
    memset(&hints, 0, sizeof hints);
    hints.ai_family = family == 4 ? AF_INET : family == 6 ? AF_INET6 : AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    int unknown = getaddrinfo(name, service, &hints, &found);
    if (unknown != 0) return unknown == EAI_SYSTEM ? -errno : -EADDRNOTAVAIL;
    int64_t result = -EADDRNOTAVAIL;
    for (struct addrinfo *at = found; at != NULL; at = at->ai_next) {
        int fd = socket(at->ai_family, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0);
        if (fd < 0) {
            result = -errno;
            continue;
        }
        int error = connect(fd, at->ai_addr, at->ai_addrlen) == 0 ? 0 : errno;
        if (error == EINPROGRESS || error == EINTR) {
            struct pollfd p = {.fd = fd, .events = POLLOUT};
            int ready;
            do { ready = poll(&p, 1, timeout_ms); } while (ready < 0 && errno == EINTR);
            socklen_t size = sizeof error;
            if (ready == 0) error = ETIMEDOUT;
            else if (ready < 0 || getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size) != 0) error = errno;
        }
        if (error != 0) {
            close(fd);
            result = -error;
            continue;
        }
        memset(peer, 0, peer_len);
        if (at->ai_family == AF_INET) {
            peer[0] = 4;
            memcpy(peer + 1, &((struct sockaddr_in *)at->ai_addr)->sin_addr, 4);
        } else {
            peer[0] = 6;
            memcpy(peer + 1, &((struct sockaddr_in6 *)at->ai_addr)->sin6_addr, 16);
        }
        result = fd;
        break;
    }
    freeaddrinfo(found);
    return result;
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
    return (int64_t)count << 32 | n;
}

// Waits until `fd` can be read, or with `write` also until it can be written. Answers 0 when the time
// is up or a signal came, or else bit 0 for reading (also at the end or an error) and bit 1 for writing.
int64_t omb_natives_sys_desk_wait(int32_t fd, int32_t write, int32_t timeout_ms) {
    struct pollfd p = {.fd = fd, .events = (short)(POLLIN | (write ? POLLOUT : 0))};
    int n = poll(&p, 1, timeout_ms);
    if (n < 0) return errno == EINTR ? 0 : -errno;
    if (n == 0) return 0;
    if (p.revents & POLLNVAL) return -EBADF;
    return (p.revents & (POLLIN | POLLHUP | POLLERR) ? 1 : 0) | (p.revents & POLLOUT ? 2 : 0);
}

int64_t omb_natives_sys_desk_set_nonblocking(int32_t fd) { return desk_nonblocking(fd); }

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
