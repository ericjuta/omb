// Stream sockets, and names of hosts and services.
#include "shim.h"
#if defined(__APPLE__)
#include "darwin_process.h"
#endif

#include <arpa/inet.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

// An address is its family (0 for a path, 4, 6), the path or the address in text, a port and the scope
// of an IPv6 address.
static int64_t to_address(struct sockaddr_storage *ss, socklen_t *len, int family, const uint8_t *text, size_t text_len, int port,
                          uint32_t scope) {
    memset(ss, 0, sizeof *ss);
    if (family == 0) {
        struct sockaddr_un *un = (struct sockaddr_un *)ss;
        un->sun_family = AF_UNIX;
        // As zsh does: a path that is too long is cut, and the last byte stays zero.
        size_t n = strnlen((const char *)text, text_len);
        if (n > sizeof un->sun_path - 1) n = sizeof un->sun_path - 1;
        memcpy(un->sun_path, text, n);
        *len = sizeof *un;
        return 0;
    }
    char ip[INET6_ADDRSTRLEN];
    if (text_len >= sizeof ip) return -EINVAL;
    memcpy(ip, text, text_len);
    ip[text_len] = 0;
    if (family == 4) {
        struct sockaddr_in *in = (struct sockaddr_in *)ss;
        in->sin_family = AF_INET;
        in->sin_port = htons((uint16_t)port);
        *len = sizeof *in;
        return inet_pton(AF_INET, ip, &in->sin_addr) == 1 ? 0 : -EINVAL;
    }
    struct sockaddr_in6 *in6 = (struct sockaddr_in6 *)ss;
    in6->sin6_family = AF_INET6;
    in6->sin6_port = htons((uint16_t)port);
    in6->sin6_scope_id = scope;
    *len = sizeof *in6;
    return inet_pton(AF_INET6, ip, &in6->sin6_addr) == 1 ? 0 : -EINVAL;
}

// Writes the path or the address in text to `text`, and family, its length, port and scope to `out`.
static int64_t from_address(const struct sockaddr_storage *ss, socklen_t len, int64_t *out, uint8_t *text, size_t room) {
    char ip[INET6_ADDRSTRLEN] = "";
    memset(out, 0, 4 * sizeof *out);
    if (ss->ss_family == AF_INET) {
        const struct sockaddr_in *in = (const struct sockaddr_in *)ss;
        inet_ntop(AF_INET, &in->sin_addr, ip, sizeof ip);
        out[0] = 4;
        out[2] = ntohs(in->sin_port);
    } else if (ss->ss_family == AF_INET6) {
        const struct sockaddr_in6 *in6 = (const struct sockaddr_in6 *)ss;
        inet_ntop(AF_INET6, &in6->sin6_addr, ip, sizeof ip);
        out[0] = 6;
        out[2] = ntohs(in6->sin6_port);
        out[3] = in6->sin6_scope_id;
    } else if (ss->ss_family == AF_UNIX) {
        const struct sockaddr_un *un = (const struct sockaddr_un *)ss;
        size_t offset = offsetof(struct sockaddr_un, sun_path);
        size_t n = len > offset ? strnlen(un->sun_path, len - offset) : 0;
        if (n > room) return -ERANGE;
        memcpy(text, un->sun_path, n);
        out[1] = (int64_t)n;
        return 0;
    } else if (ss->ss_family != AF_UNSPEC) return -EAFNOSUPPORT;
    // The unbound peer of a Unix-domain socket may have no family.
    out[1] = (int64_t)strlen(ip);
    if (strlen(ip) > room) return -ERANGE;
    memcpy(text, ip, strlen(ip));
    return 0;
}

static int new_socket(int family) {
    int fd = shim_socket(family == 0 ? AF_UNIX : family == 4 ? AF_INET : AF_INET6, SOCK_STREAM, 0, O_CLOEXEC);
    // As zsh's `ztcp`, which ignores a failure too.
    int one = 1;
    if (fd >= 0 && family != 0) setsockopt(fd, SOL_SOCKET, SO_OOBINLINE, &one, sizeof one);
    return fd;
}

static int set_blocking(int fd, int on) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0) return -1;
    return fcntl(fd, F_SETFL, on ? flags & ~O_NONBLOCK : flags | O_NONBLOCK);
}

// A new socket that connects. `pending` tells that it is not done: `omb_shell_sys_connected` is to be
// asked once it can be written to.
int64_t omb_shell_sys_connect(int32_t family, const uint8_t *text, size_t text_len, int32_t port, uint32_t scope, int32_t *pending) {
    struct sockaddr_storage ss;
    socklen_t len;
    int64_t bad = to_address(&ss, &len, family, text, text_len, port, scope);
    if (bad) return bad;
    int fd = new_socket(family);
    if (fd < 0) return -errno;
    if (set_blocking(fd, 0) == 0) {
        *pending = 0;
        if (connect(fd, (struct sockaddr *)&ss, len) == 0) {
            if (set_blocking(fd, 1) == 0) return fd;
        } else if (errno == EINPROGRESS || errno == EINTR) {
            // An interrupted connect goes on as well.
            *pending = 1;
            return fd;
        }
    }
    int failed = errno;
    close(fd);
    return -failed;
}

// What came of a connect that could not finish at once.
int64_t omb_shell_sys_connected(int32_t fd) {
    int error = 0;
    socklen_t len = sizeof error;
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &len) != 0) return -errno;
    if (error != 0) return -error;
    return set_blocking(fd, 1) == 0 ? 0 : -errno;
}

// A socket that listens. `stage` is the step under way: 0 making it, 1 binding, 2 listening.
int64_t omb_shell_sys_listen(int32_t family, const uint8_t *text, size_t text_len, int32_t port, uint32_t scope, int32_t backlog,
                             int32_t *stage) {
    struct sockaddr_storage ss;
    socklen_t len;
    *stage = 0;
    int64_t bad = to_address(&ss, &len, family, text, text_len, port, scope);
    if (bad) return bad;
    int fd = new_socket(family);
    if (fd < 0) return -errno;
    *stage = 1;
    if (bind(fd, (struct sockaddr *)&ss, len) == 0) {
        *stage = 2;
        if (listen(fd, backlog) == 0) return fd;
    }
    int failed = errno;
    close(fd);
    return -failed;
}

int64_t omb_shell_sys_accept(int32_t listener, int64_t *peer, uint8_t *text, size_t room) {
    struct sockaddr_storage ss;
    socklen_t len = sizeof ss;
    memset(&ss, 0, sizeof ss);
    int fd;
    do { fd = shim_accept(listener, (struct sockaddr *)&ss, &len, O_CLOEXEC); } while (fd < 0 && errno == EINTR);
    if (fd < 0) return -errno;
    int64_t bad = from_address(&ss, len, peer, text, room);
    if (bad) close(fd);
    return bad ? bad : fd;
}

// The address of the socket itself, or of its peer.
int64_t omb_shell_sys_sock_name(int32_t fd, int32_t peer, int64_t *out, uint8_t *text, size_t room) {
    struct sockaddr_storage ss;
    socklen_t len = sizeof ss;
    memset(&ss, 0, sizeof ss);
    int failed = peer ? getpeername(fd, (struct sockaddr *)&ss, &len) : getsockname(fd, (struct sockaddr *)&ss, &len);
    return failed ? -errno : from_address(&ss, len, out, text, room);
}

int64_t omb_shell_sys_send_urgent(int32_t fd, const uint8_t *data, size_t len) {
    ssize_t n;
    do { n = send(fd, data, len, MSG_OOB | MSG_NOSIGNAL); } while (n < 0 && errno == EINTR);
    return n < 0 ? -errno : n;
}

#if defined(__APPLE__)
// The two lookups can return the same static struct servent.
static pthread_mutex_t services = PTHREAD_MUTEX_INITIALIZER;
#endif

// The port of TCP service `name`, or -1.
int64_t omb_shell_sys_service_port(const uint8_t *name, size_t len) {
    char text[256];
    if (len >= sizeof text || memchr(name, 0, len) != NULL) return -1;
    memcpy(text, name, len);
    text[len] = 0;
#if defined(__APPLE__)
    pthread_mutex_lock(&services);
    struct servent *found = getservbyname(text, "tcp");
    int64_t answer = found == NULL ? -1 : ntohs((uint16_t)found->s_port);
    pthread_mutex_unlock(&services);
    return answer;
#else
    char buf[4096];
    struct servent entry, *found = NULL;
    getservbyname_r(text, "tcp", &entry, buf, sizeof buf, &found);
    return found == NULL ? -1 : ntohs((uint16_t)found->s_port);
#endif
}

int64_t omb_shell_sys_is_service(int32_t port) {
#if defined(__APPLE__)
    pthread_mutex_lock(&services);
    struct servent *found = getservbyport(htons((uint16_t)port), "tcp");
    int64_t answer = found != NULL;
    pthread_mutex_unlock(&services);
    return answer;
#else
    char buf[4096];
    struct servent entry, *found = NULL;
    getservbyport_r(htons((uint16_t)port), "tcp", &entry, buf, sizeof buf, &found);
    return found != NULL;
#endif
}

// A question to the resolver, which can take long, in a thread of its own.
struct lookup {
    int out;
    int reverse;
    char name[];
};

static void write_all(int fd, const char *text, size_t len) {
    while (len > 0) {
#if defined(__APPLE__)
        ssize_t n = darwin_write_quiet(fd, text, len);
#else
        ssize_t n = write(fd, text, len);
#endif
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return;
        text += n;
        len -= (size_t)n;
    }
}

static void *lookup_main(void *arg) {
    struct lookup *l = arg;
    char line[NI_MAXHOST + 1];
    struct addrinfo hints = {.ai_socktype = SOCK_STREAM, .ai_flags = l->reverse ? AI_NUMERICHOST : 0}, *found = NULL;
    int failed = getaddrinfo(l->name, NULL, &hints, &found);
    if (l->reverse) {
        if (!failed && getnameinfo(found->ai_addr, found->ai_addrlen, line, NI_MAXHOST, NULL, 0, NI_NAMEREQD) == 0)
            write_all(l->out, line, strlen(line));
    } else if (failed) {
        const char *why = failed == EAI_SYSTEM ? strerror(errno) : gai_strerror(failed);
        write_all(l->out, "!", 1);
        write_all(l->out, why, strlen(why));
    } else {
        for (struct addrinfo *a = found; a != NULL; a = a->ai_next) {
            const void *at = a->ai_family == AF_INET ? (const void *)&((struct sockaddr_in *)a->ai_addr)->sin_addr
                                                     : (const void *)&((struct sockaddr_in6 *)a->ai_addr)->sin6_addr;
            if ((a->ai_family != AF_INET && a->ai_family != AF_INET6) || inet_ntop(a->ai_family, at, line, sizeof line - 1) == NULL) continue;
            strcat(line, "\n");
            write_all(l->out, line, strlen(line));
        }
    }
    if (found != NULL) freeaddrinfo(found);
    close(l->out);
    free(l);
    return NULL;
}

// Asks for the addresses of host `name`, or with `reverse` for the host name of an address in text.
// Answers a pipe the answer comes over: an address a line, or `!` and why there is none; or the name.
int64_t omb_shell_sys_lookup(const uint8_t *name, size_t len, int32_t reverse) {
    if (memchr(name, 0, len) != NULL) return -EINVAL;
    struct lookup *l = malloc(sizeof *l + len + 1);
    if (l == NULL) return -ENOMEM;
    int ends[2];
    if (shim_pipe2(ends, O_CLOEXEC) != 0) {
        int failed = errno;
        free(l);
        return -failed;
    }
#if defined(__APPLE__)
    if (darwin_set_flags(ends[0], O_NONBLOCK) < 0) {
        int failed = errno;
        close(ends[0]);
        close(ends[1]);
        free(l);
        return -failed;
    }
#else
    fcntl(ends[0], F_SETFL, O_NONBLOCK);
#endif
    l->out = ends[1];
    l->reverse = reverse;
    memcpy(l->name, name, len);
    l->name[len] = 0;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&attr, 256 * 1024);
    // The program's signals are for its own threads.
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, &old);
    pthread_t thread;
    int failed = pthread_create(&thread, &attr, lookup_main, l);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (failed) {
        close(ends[0]);
        close(ends[1]);
        free(l);
        return -failed;
    }
    return ends[0];
}
