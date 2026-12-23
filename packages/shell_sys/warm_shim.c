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
