// Sockets between omp processes: Unix sockets in private directories, and TCP on addresses that were
// looked up already. Every descriptor is closed on exec, and none that carries data ever blocks.
#include "shim.h"

#include <arpa/inet.h>
#include <fcntl.h>
#if defined(__APPLE__)
#include <libproc.h>
#endif
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdlib.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

static int64_t unix_address(struct sockaddr_un *addr, socklen_t *len, const uint8_t *path, size_t path_len) {
    memset(addr, 0, sizeof *addr);
    addr->sun_family = AF_UNIX;
    if (path_len >= sizeof addr->sun_path) return -ENAMETOOLONG;
    if (path_len == 0 || memchr(path, 0, path_len) != NULL) return -EINVAL;
    memcpy(addr->sun_path, path, path_len);
    *len = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + path_len + 1);
    return 0;
}

// Listens at `path`, which nobody but this user can open from the first moment: the mode is set
// before the socket listens. `stage` tells a failure to bind (0) from a later one (1), after which
// the file is gone again. `inode` gets the device and inode of the socket file.
int64_t omb_natives_sys_socket_listen(const uint8_t *path, size_t path_len, int32_t backlog, int32_t *stage, uint64_t *inode) {
    struct sockaddr_un addr;
    socklen_t len;
    *stage = 0;
    int64_t bad = unix_address(&addr, &len, path, path_len);
    if (bad) return bad;
    int fd = shim_socket(AF_UNIX, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    if (bind(fd, (struct sockaddr *)&addr, len) != 0) {
        int64_t e = -errno;
        close(fd);
        return e;
    }
    *stage = 1;
    struct stat st;
    if (chmod(addr.sun_path, 0600) != 0 || lstat(addr.sun_path, &st) != 0 || listen(fd, backlog) != 0) {
        int64_t e = -errno;
        unlink(addr.sun_path);
        close(fd);
        return e;
    }
    inode[0] = st.st_dev;
    inode[1] = st.st_ino;
    return fd;
}

// Connects to a Unix socket. This never has to wait: a full queue answers `EAGAIN`.
int64_t omb_natives_sys_socket_connect(const uint8_t *path, size_t path_len) {
    struct sockaddr_un addr;
    socklen_t len;
    int64_t bad = unix_address(&addr, &len, path, path_len);
    if (bad) return bad;
    int fd = shim_socket(AF_UNIX, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    if (connect(fd, (struct sockaddr *)&addr, len) != 0) {
        int64_t e = -errno;
        close(fd);
#if defined(__APPLE__)
        // Darwin refuses both a full queue and a dead socket. A live stream socket
        // rejects a datagram with EPROTOTYPE even when its queue is full.
        if (e == -ECONNREFUSED) {
            int probe = shim_socket(AF_UNIX, SOCK_DGRAM, 0, O_CLOEXEC | O_NONBLOCK);
            if (probe < 0) return -errno;
            int error = connect(probe, (struct sockaddr *)&addr, len) == 0 ? 0 : errno;
            if (close(probe) != 0 && !error) return -errno;
            if (!error) return -EPROTOTYPE;
            return error == EPROTOTYPE ? -EAGAIN : -error;
        }
#endif
        return e;
    }
    return fd;
}

int64_t omb_natives_sys_socket_accept(int32_t listener, int32_t no_delay) {
    int fd;
    do { fd = shim_accept(listener, NULL, NULL, O_CLOEXEC | O_NONBLOCK); } while (fd < 0 && errno == EINTR);
    if (fd < 0) return -errno;
    if (no_delay) {
        int on = 1;
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
    }
    return fd;
}

// The user at the other end of a Unix socket.
int64_t omb_natives_sys_peer_uid(int32_t fd) {
#if defined(__APPLE__)
    uid_t uid;
    gid_t gid;
    if (getpeereid(fd, &uid, &gid) != 0) return -errno;
    if (uid == (uid_t)-1) return -EIO;
    return (int64_t)uid;
#else
    struct ucred peer;
    socklen_t len = sizeof peer;
    if (getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &len) != 0) return -errno;
    return peer.uid;
#endif
}

// The process that connected, or 0 when this process cannot see it.
int64_t omb_natives_sys_peer_pid(int32_t fd) {
#if defined(__APPLE__)
    pid_t pid = 0;
    socklen_t len = sizeof pid;
    if (getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &len) != 0) return -errno;
    if (len != sizeof pid || pid <= 0) return -EIO;
    return (int64_t)pid;
#else
    struct ucred peer;
    socklen_t len = sizeof peer;
    if (getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &len) != 0) return -errno;
    return peer.pid;
#endif
}

// The effective user of a browser process. Darwin has no /proc/<pid> to stat.
int64_t omb_natives_sys_browser_uid(int32_t pid) {
#if defined(__APPLE__)
    struct proc_bsdinfo info;
    int n = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof info);
    if (n <= 0) return errno ? -errno : -ESRCH;
    if (n != sizeof info || info.pbi_pid != (uint32_t)pid) return -EIO;
    return info.pbi_uid;
#else
    (void)pid;
    return -ENOTSUP;
#endif
}

int64_t omb_natives_sys_effective_uid(void) { return geteuid(); }

int64_t omb_natives_sys_send(int32_t fd, const uint8_t *from, size_t len) {
    ssize_t n;
    do { n = send(fd, from, len, MSG_NOSIGNAL | MSG_DONTWAIT); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
}

int64_t omb_natives_sys_recv(int32_t fd, uint8_t *out, size_t len) {
    ssize_t n;
    do { n = recv(fd, out, len, MSG_DONTWAIT); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
}

// Opens the lock file `path`, made when it is missing, and takes its lock, or fails with `EAGAIN`
// while another one has it. Closing the descriptor gives the lock back.
int64_t omb_natives_sys_lock_file(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    int fd = open(name, O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return -errno;
    int failed;
    do { failed = flock(fd, LOCK_EX | LOCK_NB); } while (failed != 0 && errno == EINTR);
    if (failed) {
        int64_t e = -errno;
        close(fd);
        return e;
    }
    return fd;
}

// Device and inode of what is at `path`, not following a link. 1 when it is a socket, else 0.
int64_t omb_natives_sys_inode_of(const uint8_t *path, size_t path_len, uint64_t *out) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    struct stat st;
    if (lstat(name, &st) != 0) return -errno;
    out[0] = st.st_dev;
    out[1] = st.st_ino;
    return S_ISSOCK(st.st_mode);
}

int64_t omb_natives_sys_unlink(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    return bad ? bad : RESULT(unlink(name));
}

// Makes a directory that only this user can enter, with `recursive` its parents too. One that is
// there already stays as it is and is no error.
int64_t omb_natives_sys_private_dir(const uint8_t *path, size_t path_len, int32_t recursive) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    if (recursive) {
        for (char *at = name + 1; at < name + path_len; at++) {
            if (*at != '/') continue;
            *at = 0;
            if (mkdir(name, 0700) != 0 && errno != EEXIST) return -errno;
            *at = '/';
        }
    }
    if (mkdir(name, 0700) == 0) return 0;
    if (errno != EEXIST) return -errno;
    struct stat st;
    if (stat(name, &st) != 0) return -errno;
    return S_ISDIR(st.st_mode) ? 0 : -EEXIST;
}

// Makes the directory `path` for this user alone. 1 when what is there is not a directory of theirs.
int64_t omb_natives_sys_own_dir(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    if (mkdir(name, 0700) != 0 && errno != EEXIST) return -errno;
    struct stat st;
    if (lstat(name, &st) != 0) return -errno;
    if (!S_ISDIR(st.st_mode) || st.st_uid != geteuid()) return 1;
    return (st.st_mode & 077) == 0 ? 0 : RESULT(chmod(name, 0700));
}

static int tcp_address(struct sockaddr_storage *addr, socklen_t *len, const uint8_t *ip, size_t ip_len, int port) {
    char text[INET6_ADDRSTRLEN];
    if (ip_len >= sizeof text || port < 0 || port > 65535) return 0;
    memcpy(text, ip, ip_len);
    text[ip_len] = 0;
    memset(addr, 0, sizeof *addr);
    struct sockaddr_in *four = (struct sockaddr_in *)addr;
    struct sockaddr_in6 *six = (struct sockaddr_in6 *)addr;
    if (inet_pton(AF_INET, text, &four->sin_addr) == 1) {
        four->sin_family = AF_INET;
        four->sin_port = htons((uint16_t)port);
        *len = sizeof *four;
        return 1;
    }
    if (inet_pton(AF_INET6, text, &six->sin6_addr) == 1) {
        six->sin6_family = AF_INET6;
        six->sin6_port = htons((uint16_t)port);
        *len = sizeof *six;
        return 1;
    }
    return 0;
}

// Listens on an address; `bound` gets the port, and `text` the address as text.
int64_t omb_natives_sys_tcp_listen(const uint8_t *ip, size_t ip_len, int32_t port, int32_t *bound, uint8_t *text, size_t text_len) {
    struct sockaddr_storage addr;
    socklen_t len;
    if (!tcp_address(&addr, &len, ip, ip_len, port)) return -EINVAL;
    int fd = shim_socket(addr.ss_family, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    int on = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
    if (bind(fd, (struct sockaddr *)&addr, len) != 0 || listen(fd, 1024) != 0 || getsockname(fd, (struct sockaddr *)&addr, &len) != 0) {
        int64_t e = -errno;
        close(fd);
        return e;
    }
    int six = addr.ss_family == AF_INET6;
    *bound = ntohs(six ? ((struct sockaddr_in6 *)&addr)->sin6_port : ((struct sockaddr_in *)&addr)->sin_port);
    const void *host = six ? (void *)&((struct sockaddr_in6 *)&addr)->sin6_addr : (void *)&((struct sockaddr_in *)&addr)->sin_addr;
    if (inet_ntop(addr.ss_family, host, (char *)text, (socklen_t)text_len) == NULL) text[0] = 0;
    return fd;
}

// Starts to connect. The socket can be written to when that has ended, and
// `omb_natives_sys_connect_result` tells how.
int64_t omb_natives_sys_tcp_connect(const uint8_t *ip, size_t ip_len, int32_t port) {
    struct sockaddr_storage addr;
    socklen_t len;
    if (!tcp_address(&addr, &len, ip, ip_len, port)) return -EINVAL;
    int fd = shim_socket(addr.ss_family, SOCK_STREAM, 0, O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) return -errno;
    if (connect(fd, (struct sockaddr *)&addr, len) != 0 && errno != EINPROGRESS) {
        int64_t e = -errno;
        close(fd);
        return e;
    }
    return fd;
}

int64_t omb_natives_sys_connect_result(int32_t fd, int32_t no_delay) {
    int error = 0;
    socklen_t len = sizeof error;
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &len) != 0) return -errno;
    if (error != 0) return -error;
    int on = 1;
    if (no_delay) setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
    return 0;
}
