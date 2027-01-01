// Who answers the calls of a tracked tree when the spawner does not.
//
// The change filter (`seccomp_shim.c`) holds every call that may change a file until its listener is
// answered. The filter cannot be taken off again. So a spawner that is stopped would hang the tree, and
// once it has ended every such call would fail with `ENOSYS`, in a server that somebody left running too.
//
// The keeper is a small process of its own that has a copy of every listener. As long as the spawner
// answers, it only looks a few times a second whether that goes on. It lets the calls pass, untracked and
// at once, for good
// - when the spawner has left the tree: its command is over;
// - when the spawner has ended;
// - when a call has waited for `PATIENCE` looks and none was answered meanwhile.
// It ends when the spawner has ended and no process with a filter is left.
//
// Both share a page with a place for each listener. The kernel writes the call that the spawner takes
// right there, so the keeper can let that one pass too, whenever the spawner stopped.
#include "keeper.h"

#if !defined(__APPLE__)
#include <fcntl.h>
#include <linux/seccomp.h>
#include <poll.h>
#include <pthread.h>
#include <sched.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

enum { SLOTS = 256, LOOK_MS = 250, PATIENCE = 4 };
enum { SPAWNER = 1, KEEPER = 2 };

struct slot {
    uint32_t users;   // which of the two have the listener; 0 is a free place
    uint32_t taken;   // whether the keeper answers
    uint64_t served;  // calls the spawner has answered
    struct seccomp_notif call;  // the one it works on; `id` is 0 for none
};
struct shared { uint32_t refused; struct slot slots[SLOTS]; };

static pthread_mutex_t start_lock = PTHREAD_MUTEX_INITIALIZER;
static struct shared *shared;
static int keeper_sock = -1;

#define GET(at) __atomic_load_n(&(at), __ATOMIC_SEQ_CST)
#define SET(at, v) __atomic_store_n(&(at), v, __ATOMIC_SEQ_CST)

int omb_keeper_lift(int fd) {
    int high = fcntl(fd, F_DUPFD_CLOEXEC, 700);
    if (high < 0) return fd;
    close(fd);
    return high;
}

union control {
    char room[CMSG_SPACE(sizeof(int))];
    struct cmsghdr align;
};

// Sends `slot`, with descriptor `fd` unless that is -1. 0 when it could not.
int omb_keeper_send_fd(int sock, int fd, int32_t slot, int flags) {
    struct iovec iov = {&slot, sizeof slot};
    union control control;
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
    ssize_t sent;
    do { sent = sendmsg(sock, &msg, MSG_NOSIGNAL | flags); } while (sent < 0 && errno == EINTR);
    return sent >= 0;
}

int omb_keeper_refuses(void) {
    struct shared *s = GET(shared);
    if (s == NULL) return 0;
    if (GET(s->refused)) return 1;
    struct pollfd gone = {.fd = keeper_sock};
    return poll(&gone, 1, 0) != 0;
}

void omb_keeper_refuse(void) { SET(shared->refused, 1); }

int omb_keeper_take_slot(void) {
    if (GET(shared) == NULL || omb_keeper_refuses()) return -1;
    for (int i = 0; i < SLOTS; i++) {
        struct slot *at = &shared->slots[i];
        uint32_t none = 0;
        if (!__atomic_compare_exchange_n(&at->users, &none, SPAWNER | KEEPER, 0, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST)) continue;
        memset(&at->call, 0, sizeof at->call);
        SET(at->served, 0);
        SET(at->taken, 0);
        return i;
    }
    return -1;
}

void omb_keeper_drop_slot(int slot) { SET(shared->slots[slot].users, 0); }

int omb_keeper_give(int slot, int listener) {
    if (omb_keeper_send_fd(keeper_sock, listener, slot, 0)) return 1;
    __atomic_and_fetch(&shared->slots[slot].users, ~(uint32_t)KEEPER, __ATOMIC_SEQ_CST);
    return 0;
}

int omb_keeper_took(int slot) { return GET(shared->slots[slot].taken) != 0; }

struct seccomp_notif *omb_keeper_call(int slot) { return &shared->slots[slot].call; }

void omb_keeper_served(int slot) {
    struct slot *at = &shared->slots[slot];
    SET(at->call.id, 0);
    __atomic_add_fetch(&at->served, 1, __ATOMIC_SEQ_CST);
}

int omb_keeper_leave(int slot) {
    struct slot *at = &shared->slots[slot];
    uint32_t took = __atomic_exchange_n(&at->taken, 1, __ATOMIC_SEQ_CST);
    // The keeper sleeps until its next look. A full socket wakes it as well.
    if (__atomic_and_fetch(&at->users, ~(uint32_t)SPAWNER, __ATOMIC_SEQ_CST) != 0) omb_keeper_send_fd(keeper_sock, -1, -1, MSG_DONTWAIT);
    return took != 0;
}

// ---- The keeper itself. It is a copy of a process with many threads, so it only makes system calls. ----

struct held {
    int fd, slot;
    int waited;       // a call waited at the last look
    int looks;        // for how many looks it has, and none was answered
    uint64_t served;
};

static void let_pass(int listener, uint64_t id) {
    struct seccomp_notif_resp answer = {.id = id, .flags = SECCOMP_USER_NOTIF_FLAG_CONTINUE};
    ioctl(listener, SECCOMP_IOCTL_NOTIF_SEND, &answer);
}

static void take_over(struct shared *s, struct held *h) {
    struct slot *at = &s->slots[h->slot];
    SET(at->taken, 1);
    uint64_t id = GET(at->call.id);
    if (id != 0) let_pass(h->fd, id);
}

// One look at a tree that the spawner answers.
static void look(struct shared *s, struct held *h) {
    struct slot *at = &s->slots[h->slot];
    uint64_t served = GET(at->served);
    struct pollfd next = {.fd = h->fd, .events = POLLIN};
    int waits = GET(at->call.id) != 0 || (poll(&next, 1, 0) > 0 && (next.revents & POLLIN));
    h->looks = waits && h->waited && served == h->served ? h->looks + 1 : 0;
    h->waited = waits;
    h->served = served;
    if (h->looks >= PATIENCE) take_over(s, h);
}

static uint64_t hex(const char **at) {
    uint64_t n = 0;
    for (;; (*at)++) {
        char c = **at;
        if (c >= '0' && c <= '9') n = n * 16 + (uint64_t)(c - '0');
        else if (c >= 'a' && c <= 'f') n = n * 16 + (uint64_t)(c - 'a' + 10);
        else return n;
    }
}

// Gives back the memory that the copy has in common with the spawner. Otherwise each page the spawner
// writes from now on would exist twice. Not the stack this runs on, nor the thread's own variables.
static void drop_memory(void) {
    char room[4096];
    uint64_t stack = (uint64_t)(uintptr_t)room, thread;
    __asm__("mov %%fs:0, %0" : "=r"(thread));
    int fd = open("/proc/self/maps", O_RDONLY | O_CLOEXEC);
    if (fd < 0) return;
    size_t have = 0;
    for (;;) {
        ssize_t n = read(fd, room + have, sizeof room - have);
        if (n <= 0) break;
        have += (size_t)n;
        const char *line = room, *end;
        while ((end = memchr(line, '\n', have - (size_t)(line - room))) != NULL) {
            const char *at = line;
            line = end + 1;
            uint64_t from = hex(&at);
            at++;
            uint64_t to = hex(&at);
            at++;
            if (memcmp(at, "rw-p ", 5) != 0) continue;
            at += 5;
            hex(&at);
            // Of no file. Small ones may be variables of a library.
            if (memcmp(at, " 00:00 0", 8) != 0 || to - from < 1 << 20) continue;
            if ((stack >= from && stack < to) || (thread >= from && thread < to)) continue;
            madvise((void *)(uintptr_t)from, to - from, MADV_DONTNEED);
        }
        have -= (size_t)(line - room);
        memmove(room, line, have);
        if (have == sizeof room) break;
    }
    close(fd);
}

static int64_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// Takes what the spawner and its children sent. 0 when the spawner has ended.
static int receive(int sock, struct held *all, int *count) {
    for (;;) {
        int32_t slot;
        struct iovec iov = {&slot, sizeof slot};
        union control control;
        struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
        ssize_t got = recvmsg(sock, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT);
        if (got < 0) return errno == EAGAIN || errno == EINTR;
        if (got == 0) return 0;
        struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
        if (head == NULL || head->cmsg_type != SCM_RIGHTS || slot < 0 || slot >= SLOTS || *count == SLOTS) continue;
        struct held one = {.slot = slot};
        memcpy(&one.fd, CMSG_DATA(head), sizeof one.fd);
        all[(*count)++] = one;
    }
}

static _Noreturn void keep(struct shared *s, int sock) {
    static struct held all[SLOTS];
    static struct pollfd polled[SLOTS + 1];
    int count = 0;
    int64_t next_look = 0;
    setsid();
    prctl(PR_SET_NAME, "omb-keeper");
    if (chdir("/") != 0) _exit(1);
    // Nothing of the spawner's may stay open in here: whoever reads from it waits for its end.
    if (sock > 0) syscall(SYS_close_range, 0u, (unsigned)sock - 1, 0u);
    syscall(SYS_close_range, (unsigned)sock + 1, ~0u, 0u);
    drop_memory();
    while (sock >= 0 || count > 0) {
        int answers = 0;
        polled[0] = (struct pollfd){.fd = sock, .events = POLLIN};
        for (int i = 0; i < count; i++) {
            int taken = GET(s->slots[all[i].slot].taken) != 0;
            if (!taken) answers = 1;
            // The end of a tree is told without being asked for.
            polled[i + 1] = (struct pollfd){.fd = all[i].fd, .events = taken ? POLLIN : 0};
        }
        if (poll(polled, (nfds_t)count + 1, answers ? LOOK_MS : -1) < 0) {
            if (errno != EINTR) usleep(LOOK_MS * 1000);
            continue;
        }
        for (int i = count - 1; i >= 0; i--) {
            struct held *h = &all[i];
            if (polled[i + 1].revents & POLLIN) {
                struct seccomp_notif call;
                memset(&call, 0, sizeof call);
                if (ioctl(h->fd, SECCOMP_IOCTL_NOTIF_RECV, &call) == 0) let_pass(h->fd, call.id);
            } else if (polled[i + 1].revents & (POLLHUP | POLLNVAL)) {
                close(h->fd);
                __atomic_and_fetch(&s->slots[h->slot].users, ~(uint32_t)KEEPER, __ATOMIC_SEQ_CST);
                all[i] = all[--count];
            }
        }
        if (now_ms() >= next_look) {
            for (int i = 0; i < count; i++) if (!GET(s->slots[all[i].slot].taken)) look(s, &all[i]);
            next_look = now_ms() + LOOK_MS;
        }
        if (sock >= 0 && polled[0].revents != 0 && !receive(sock, all, &count)) {
            close(sock);
            sock = -1;
            for (int i = 0; i < count; i++) take_over(s, &all[i]);
        }
    }
    _exit(0);
}

// A copy of this process whose end sends no signal.
static pid_t copy(void) { return (pid_t)syscall(SYS_clone, 0ul, 0ul, 0ul, 0ul, 0ul); }

int omb_keeper_start(void) {
    pthread_mutex_lock(&start_lock);
    int error = 0, ends[2] = {-1, -1};
    if (shared == NULL) {
        struct shared *made = mmap(NULL, sizeof *made, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
        if (made == MAP_FAILED) error = errno;
        else if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, ends) != 0) {
            error = errno;
            munmap(made, sizeof *made);
        } else {
            keeper_sock = omb_keeper_lift(ends[0]);
            sigset_t all, old;
            sigfillset(&all);
            pthread_sigmask(SIG_BLOCK, &all, &old);
            // A copy of a copy, so that it is nobody's child here.
            pid_t pid = copy();
            if (pid == 0) {
                close(keeper_sock);
                pid = copy();
                if (pid == 0) keep(made, ends[1]);
                _exit(pid < 0 ? 1 : 0);
            }
            if (pid < 0) error = errno;
            close(ends[1]);
            if (pid > 0) while (waitpid(pid, NULL, __WALL) < 0 && errno == EINTR) {}
            pthread_sigmask(SIG_SETMASK, &old, NULL);
            // Without a keeper the socket has no other end, which `omb_keeper_refuses` sees from now on.
            SET(shared, made);
        }
    }
    pthread_mutex_unlock(&start_lock);
    return -error;
}
#endif
