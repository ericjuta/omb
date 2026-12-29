// Handing a job to a waiting interpreter (`warm.blood`).
#include "shim.h"

#include <fcntl.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

enum { MAX_FDS = 64 };

// Sends all of `data`, with `fds` beside its first byte. 0, or a negative error.
static int send_all(int sock, const uint8_t *data, size_t len, const int32_t *fds, size_t count) {
    union {
        char room[CMSG_SPACE(MAX_FDS * sizeof(int))];
        struct cmsghdr align;
    } control;
    while (len > 0) {
        struct iovec iov = {(void *)data, len};
        struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1};
        if (count > 0) {
            memset(&control, 0, sizeof control);
            msg.msg_control = &control;
            msg.msg_controllen = CMSG_SPACE(count * sizeof(int));
            struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
            head->cmsg_level = SOL_SOCKET;
            head->cmsg_type = SCM_RIGHTS;
            head->cmsg_len = CMSG_LEN(count * sizeof(int));
            memcpy(CMSG_DATA(head), fds, count * sizeof(int));
        }
        ssize_t sent = sendmsg(sock, &msg, MSG_NOSIGNAL);
        if (sent < 0) {
            if (errno == EINTR) continue;
            return -errno;
        }
        data += sent;
        len -= sent;
        count = 0;
    }
    return 0;
}

// Sends all of `data` on a socket that may block, with `fds` beside its first byte. 0, or a negative error.
// One send that does not wait: the number of bytes that went out, -EAGAIN when none could. `fds` go along with the first
// byte, so only when something went out.
int64_t omb_shell_sys_send_some(int32_t sock, const uint8_t *data, size_t len, const int32_t *fds, size_t count) {
    if (count > MAX_FDS) return -EINVAL;
    union {
        char room[CMSG_SPACE(MAX_FDS * sizeof(int))];
        struct cmsghdr align;
    } control;
    struct iovec iov = {(void *)data, len};
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1};
    if (count > 0) {
        memset(&control, 0, sizeof control);
        msg.msg_control = &control;
        msg.msg_controllen = CMSG_SPACE(count * sizeof(int));
        struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
        head->cmsg_level = SOL_SOCKET;
        head->cmsg_type = SCM_RIGHTS;
        head->cmsg_len = CMSG_LEN(count * sizeof(int));
        memcpy(CMSG_DATA(head), fds, count * sizeof(int));
    }
    ssize_t sent;
#ifdef __APPLE__
    // Darwin ignores MSG_DONTWAIT when it sends.
    int flags = fcntl(sock, F_GETFL);
    if (flags < 0) return -errno;
    if (!(flags & O_NONBLOCK) && fcntl(sock, F_SETFL, flags | O_NONBLOCK) != 0) return -errno;
#endif
    do { sent = sendmsg(sock, &msg, MSG_NOSIGNAL | MSG_DONTWAIT); } while (sent < 0 && errno == EINTR);
    int error = errno;
#ifdef __APPLE__
    if (!(flags & O_NONBLOCK)) (void)fcntl(sock, F_SETFL, flags);
#endif
    if (sent < 0) return error == EWOULDBLOCK ? -EAGAIN : -error;
    return sent;
}

int64_t omb_shell_sys_send_with(int32_t sock, const uint8_t *data, size_t len, const int32_t *fds, size_t count) {
    if (count > MAX_FDS) return -EINVAL;
    return send_all(sock, data, len, fds, count);
}

// Reads what is there, at most `len` bytes, and puts the descriptors that came with them into `fds`, the rest of it
// -1. The number of bytes, 0 at the end, -EAGAIN when nothing is there, -EMSGSIZE when descriptors were lost.
int64_t omb_shell_sys_recv_with(int32_t sock, uint8_t *out, size_t len, int32_t *fds, size_t count) {
    union {
        char room[CMSG_SPACE(MAX_FDS * sizeof(int))];
        struct cmsghdr align;
    } control;
    for (size_t i = 0; i < count; i++) fds[i] = -1;
    struct iovec iov = {out, len};
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
    ssize_t got;
    do { got = recvmsg(sock, &msg, MSG_DONTWAIT | MSG_CMSG_CLOEXEC); } while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    size_t taken = 0;
    int lost = (msg.msg_flags & MSG_CTRUNC) != 0;
    for (struct cmsghdr *head = CMSG_FIRSTHDR(&msg); head != NULL; head = CMSG_NXTHDR(&msg, head)) {
        if (head->cmsg_level != SOL_SOCKET || head->cmsg_type != SCM_RIGHTS) continue;
        size_t n = (head->cmsg_len - CMSG_LEN(0)) / sizeof(int);
        for (size_t i = 0; i < n; i++) {
            int fd;
            memcpy(&fd, CMSG_DATA(head) + i * sizeof(int), sizeof fd);
#ifdef __APPLE__
            // There is no MSG_CMSG_CLOEXEC.
            (void)fcntl(fd, F_SETFD, FD_CLOEXEC);
#endif
            if (taken < count) fds[taken++] = fd; else { close(fd); lost = 1; }
        }
    }
    if (lost) {
        for (size_t i = 0; i < taken; i++) close(fds[i]);
        return -EMSGSIZE;
    }
    return got;
}

// Sends the job and its descriptors, waits at most `answer_ms` for the answer, and has the
// interpreter run the program if it took the job. 1 if it runs, 0 if it declined, or an error.
int64_t omb_shell_sys_hand_job(int32_t sock, const uint8_t *job, size_t len, const int32_t *fds, size_t count, int32_t answer_ms) {
    if (count > MAX_FDS) return -EINVAL;
    const struct timeval limit = {answer_ms / 1000, answer_ms % 1000 * 1000};
    if (fcntl(sock, F_SETFL, fcntl(sock, F_GETFL) & ~O_NONBLOCK) != 0) return -errno;
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
    int failed = send_all(sock, job, len, fds, count);
    if (failed) return failed;
    char answer = 0;
    ssize_t got;
    do { got = read(sock, &answer, 1); } while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    if (got == 0 || answer != 'A') return 0;
    failed = send_all(sock, (const uint8_t *)"G", 1, NULL, 0);
    return failed ? failed : 1;
}
