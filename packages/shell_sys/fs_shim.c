// Opens that wait for another process, record locks, and the user and group database.
#include "shim.h"
#if defined(__APPLE__)
#include "darwin_process.h"
#endif

#include <fcntl.h>
#include <grp.h>
#include <pthread.h>
#include <pwd.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

#if defined(__APPLE__)
// Each stream carries exactly one byte, with SCM_RIGHTS attached on success.
// It cannot be split, and there is no second result to coalesce with it.
_Static_assert(ELAST <= UINT8_MAX, "Darwin errno must fit in one byte");
typedef uint8_t open_error;
#else
typedef int32_t open_error;
#endif

// What interrupts the open of a FIFO in its thread. Nothing else uses it, and a program that is started has its default again.
#if defined(__APPLE__)
#define INTERRUPT SIGEMT
#else
#define INTERRUPT (SIGRTMIN + 7)
#endif

static void interrupted(int signal) { (void)signal; }

static void catch_interrupt(void) {
    struct sigaction act;
    memset(&act, 0, sizeof act);
    // Without SA_RESTART, so that the open fails.
    act.sa_handler = interrupted;
    sigemptyset(&act.sa_mask);
    sigaction(INTERRUPT, &act, NULL);
}

static pthread_once_t interrupt_once = PTHREAD_ONCE_INIT;

static void let_interrupt_in(void) {
    sigset_t one;
    sigemptyset(&one);
    sigaddset(&one, INTERRUPT);
    pthread_sigmask(SIG_UNBLOCK, &one, NULL);
}

// An interrupt that comes before the open waits is lost, so it is sent again: often at first, then each millisecond.
static void interrupt_pause(int tries) {
    struct timespec pause = {0, tries < 20 ? 50000 : 1000000};
    nanosleep(&pause, NULL);
}

enum { INTERRUPT_TRIES = 2000 };

// An open under way in a thread of its own. Its result goes over a socket: the descriptor beside an
// empty error, so that the kernel closes it when nobody takes it.
struct opening {
    struct opening *next; // in `openings`, which holds those whose open has not ended
    pthread_t thread;
    int asker; // the other end of `sock`
    int given_up;
    int sock;
    int flags;
    mode_t mode;
    char path[];
};

static pthread_mutex_t openings_lock = PTHREAD_MUTEX_INITIALIZER;
static struct opening *openings;

static int is_given_up(struct opening *o) {
    pthread_mutex_lock(&openings_lock);
    int given_up = o->given_up;
    pthread_mutex_unlock(&openings_lock);
    return given_up;
}

static void *open_main(void *arg) {
    struct opening *o = arg;
    int fd;
    let_interrupt_in();
    do { fd = open(o->path, o->flags | O_CLOEXEC, o->mode); } while (fd < 0 && errno == EINTR && !is_given_up(o));
    open_error error = fd < 0 ? errno : 0;
    pthread_mutex_lock(&openings_lock);
    if (o->given_up && fd >= 0) {
        close(fd);
        fd = -1;
        error = ECANCELED;
    }
    struct opening **at = &openings;
    while (*at != o) at = &(*at)->next;
    *at = o->next;
    pthread_mutex_unlock(&openings_lock);
    struct iovec iov = {&error, sizeof error};
    union {
        char room[CMSG_SPACE(sizeof(int))];
        struct cmsghdr align;
    } control;
    memset(&control, 0, sizeof control);
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1};
    if (fd >= 0) {
        msg.msg_control = &control;
        msg.msg_controllen = sizeof control;
        struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
        head->cmsg_level = SOL_SOCKET;
        head->cmsg_type = SCM_RIGHTS;
        head->cmsg_len = CMSG_LEN(sizeof(int));
        memcpy(CMSG_DATA(head), &fd, sizeof fd);
    }
    while (sendmsg(o->sock, &msg, MSG_NOSIGNAL) < 0 && errno == EINTR) {}
    if (fd >= 0) close(fd);
    close(o->sock);
    free(o);
    return NULL;
}

// Starts the open. Answers the socket on which `omb_shell_sys_open_result` finds what came of it.
int64_t omb_shell_sys_open_start(const uint8_t *path, size_t len, int32_t flags, int32_t mode) {
    if (memchr(path, 0, len) != NULL) return -EINVAL;
    struct opening *o = malloc(sizeof *o + len + 1);
    if (o == NULL) return -ENOMEM;
    int ends[2];
#if defined(__APPLE__)
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, ends) != 0) {
#else
    if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, ends) != 0) {
#endif
        int failed = errno;
        free(o);
        return -failed;
    }
#if defined(__APPLE__)
    if (darwin_set_flags(ends[0], O_CLOEXEC) < 0 || darwin_set_flags(ends[1], O_CLOEXEC) < 0) {
        int failed = errno;
        close(ends[0]);
        close(ends[1]);
        free(o);
        return -failed;
    }
#endif
    o->sock = ends[1];
    o->flags = flags;
    o->mode = (mode_t)mode;
    memcpy(o->path, path, len);
    o->path[len] = 0;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&attr, 64 * 1024);
    // The program's signals are for its own threads.
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, &old);
    pthread_once(&interrupt_once, catch_interrupt);
    o->asker = ends[0];
    o->given_up = 0;
    pthread_mutex_lock(&openings_lock);
    int failed = pthread_create(&o->thread, &attr, open_main, o);
    if (!failed) {
        o->next = openings;
        openings = o;
    }
    pthread_mutex_unlock(&openings_lock);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (failed) {
        close(ends[0]);
        close(ends[1]);
        free(o);
        return -failed;
    }
    return ends[0];
}

// Interrupts the open of `sock` if it still waits, and returns when it has ended.
void omb_shell_sys_open_stop(int32_t sock) {
    for (int tries = 0; tries < INTERRUPT_TRIES; tries++) {
        pthread_mutex_lock(&openings_lock);
        struct opening *o = openings;
        while (o != NULL && o->asker != sock) o = o->next;
        if (o != NULL) {
            o->given_up = 1;
            pthread_kill(o->thread, INTERRUPT);
        }
        pthread_mutex_unlock(&openings_lock);
        if (o == NULL) return;
        interrupt_pause(tries);
    }
}

// The opened descriptor, `-EAGAIN` while the open waits, or the error it failed with.
int64_t omb_shell_sys_open_result(int32_t sock) {
    open_error error = 0;
    struct iovec iov = {&error, sizeof error};
    union {
        char room[CMSG_SPACE(sizeof(int))];
        struct cmsghdr align;
    } control;
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
    ssize_t got;
    do { got = recvmsg(sock, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT); } while (got < 0 && errno == EINTR);
    if (got < 0) return -errno;
    if (got == 0) return -EIO;
    if (error != 0) return -error;
    struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
    // This process may have no descriptor left for it.
    if (head == NULL || head->cmsg_type != SCM_RIGHTS) return -EMFILE;
    int fd;
    memcpy(&fd, CMSG_DATA(head), sizeof fd);
#if defined(__APPLE__)
    if (darwin_flagged(fd, O_CLOEXEC) < 0) return -errno;
#endif
    // The thread closes its own copy next, then the socket. Until then a pipe would not end with ours.
    char rest;
    do { got = recv(sock, &rest, 1, 0); } while (got < 0 && errno == EINTR);
#if defined(__APPLE__)
    if (got != 0) {
        int failed = got < 0 ? errno : EIO;
        close(fd);
        return -failed;
    }
#endif
    return fd;
}

// Sets the status flags of `fd` (`O_APPEND`, `O_NONBLOCK`).
int64_t omb_shell_sys_set_status(int32_t fd, int32_t flags) { return RESULT(fcntl(fd, F_SETFL, flags)); }

// Reads and writes of `fd` wait again. The flag belongs to the open file, which others may have changed.
int64_t omb_shell_sys_make_blocking(int32_t fd) {
    int flags = fcntl(fd, F_GETFL);
    if (flags < 0) return -errno;
    return flags & O_NONBLOCK ? RESULT(fcntl(fd, F_SETFL, flags & ~O_NONBLOCK)) : 0;
}

// How `fd` was opened: 0 for reading, 1 for writing, 2 for both.
int64_t omb_shell_sys_access_mode(int32_t fd) {
    int flags = fcntl(fd, F_GETFL);
    return flags < 0 ? -errno : flags & O_ACCMODE;
}

int64_t omb_shell_sys_lseek(int32_t fd, int64_t offset, int32_t whence) {
    off_t at = lseek(fd, offset, whence);
    return at < 0 ? -errno : at;
}

// A record lock on the whole file, without waiting: `kind` is 0 to share, 1 to exclude, 2 to unlock.
// `-EAGAIN` while another process holds one.
int64_t omb_shell_sys_lock(int32_t fd, int32_t kind) {
    struct flock lock = {.l_type = kind == 0 ? F_RDLCK : kind == 1 ? F_WRLCK : F_UNLCK, .l_whence = SEEK_SET};
    int failed;
    do { failed = fcntl(fd, F_SETLK, &lock); } while (failed == -1 && errno == EINTR);
    if (failed != -1) return 0;
    return errno == EACCES ? -EAGAIN : -errno;
}

int64_t omb_shell_sys_sync(void) {
    sync();
    return 0;
}

struct entry_writer {
    uint8_t *out;
    size_t room, len;
};

static void put(struct entry_writer *w, const char *text) {
    size_t n = text == NULL ? 0 : strlen(text);
    if (w->len + n + 1 <= w->room) {
        if (n != 0) memcpy(w->out + w->len, text, n);
        w->out[w->len + n] = 0;
    }
    w->len += n + 1;
}

static void put_id(struct entry_writer *w, uint32_t id) {
    if (w->len + 4 <= w->room) memcpy(w->out + w->len, &id, 4);
    w->len += 4;
}

// An entry: its id, its group, its name, directory and shell, each text ended by a zero byte.
static void put_user(struct entry_writer *w, const struct passwd *pw) {
    put_id(w, pw->pw_uid);
    put_id(w, pw->pw_gid);
    put(w, pw->pw_name);
    put(w, pw->pw_dir);
    put(w, pw->pw_shell);
}

static void put_group(struct entry_writer *w, const struct group *gr) {
    put_id(w, gr->gr_gid);
    put_id(w, gr->gr_gid);
    put(w, gr->gr_name);
    put(w, NULL);
    put(w, NULL);
}

// Looks up one entry: `kind` is 0 for a user by name, 1 for one by `id`, 2 for a group by name, 3 for
// one by `id`. Answers the bytes the entry needs, 0 when there is none.
int64_t omb_shell_sys_user_entry(int32_t kind, const uint8_t *name, size_t name_len, uint32_t id, uint8_t *out, size_t room) {
    if (memchr(name, 0, name_len) != NULL) return -EINVAL;
    char *text = malloc(name_len + 1);
    if (text == NULL) return -ENOMEM;
    memcpy(text, name, name_len);
    text[name_len] = 0;
    struct entry_writer w = {out, room, 0};
    int failed = ERANGE;
    for (size_t size = 1024; failed == ERANGE && size <= 1 << 20; size *= 4) {
        char *buf = malloc(size);
        if (buf == NULL) {
            failed = ENOMEM;
            break;
        }
        struct passwd pw, *user = NULL;
        struct group gr, *group = NULL;
        switch (kind) {
            case 0: failed = getpwnam_r(text, &pw, buf, size, &user); break;
            case 1: failed = getpwuid_r(id, &pw, buf, size, &user); break;
            case 2: failed = getgrnam_r(text, &gr, buf, size, &group); break;
            default: failed = getgrgid_r(id, &gr, buf, size, &group); break;
        }
        if (failed == 0 && user != NULL) put_user(&w, user);
        if (failed == 0 && group != NULL) put_group(&w, group);
        free(buf);
    }
    free(text);
    return failed ? -failed : (int64_t)w.len;
}

// Every user, in the order of the database. Answers the bytes they need.
int64_t omb_shell_sys_all_users(uint8_t *out, size_t room) {
    // The walk has one cursor for the whole process.
    static pthread_mutex_t walk = PTHREAD_MUTEX_INITIALIZER;
    struct entry_writer w = {out, room, 0};
    pthread_mutex_lock(&walk);
    setpwent();
    for (struct passwd *pw = getpwent(); pw != NULL; pw = getpwent()) put_user(&w, pw);
    endpwent();
    pthread_mutex_unlock(&walk);
    return (int64_t)w.len;
}
