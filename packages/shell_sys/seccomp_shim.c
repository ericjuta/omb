// File-change tracking of a spawned process tree: a seccomp filter in the child turns every call that
// may create, write, rename, link, truncate or remove a file into a notification, wherever in the
// tree it is made, and so does every start of a program, which may lose rights by the filter.
// `tracking.blood` tells how it is used, `keeper_shim.c` who answers when nobody here does.
#include "keeper.h"
#if defined(__APPLE__)
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

int64_t omb_shell_sys_can_track(void) { return 0; }

int64_t omb_shell_sys_gains_privileges(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    struct stat st;
    if (shim_path(name, path, path_len) != 0 || stat(name, &st) != 0) return 0;
    return (st.st_mode & (S_ISUID | S_ISGID)) != 0;
}

int64_t omb_shell_sys_filter_sockets(void) { return -ENOSYS; }
void omb_shell_sys_install_filter(int sock) { close(sock); }
void omb_shell_sys_own_exec(const char *path, char *const *argv, char *const *envp) { execve(path, argv, envp); }
int64_t omb_shell_sys_recv_listener(int32_t sock, int32_t *slot) { (void)sock, (void)slot; return -ENOSYS; }
int64_t omb_shell_sys_drop_listeners(int32_t sock) { (void)sock; return 0; }
int64_t omb_shell_sys_next_call(int32_t listener, int32_t slot, uint64_t *id, int32_t *kind, char *out, size_t len) {
    (void)listener, (void)slot, (void)id, (void)kind, (void)out, (void)len;
    return -ENOSYS;
}
int64_t omb_shell_sys_let_call_go_on(int32_t listener, int32_t slot, uint64_t id) {
    (void)listener, (void)slot, (void)id;
    return -ENOSYS;
}
int64_t omb_shell_sys_leave_listener(int32_t slot) { (void)slot; return 0; }
#else
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/utsname.h>
#include <sys/xattr.h>
#include <unistd.h>

// Open flags that may change the file opened. `O_TMPFILE`, which includes `O_DIRECTORY`, makes a file
// without a name, which only a later `linkat` gives it.
#define WRITE_FLAGS (O_WRONLY | O_RDWR | O_CREAT | O_TRUNC)

// Newer than some headers. Without the first, a signal ends a held call with `EINTR`, which few programs
// expect of a file. Without the second, kernels before 5.16 slow the whole tree down, as if it were a sandbox.
#ifndef SECCOMP_FILTER_FLAG_WAIT_KILLABLE_RECV
#define SECCOMP_FILTER_FLAG_WAIT_KILLABLE_RECV (1UL << 5)
#endif
#ifndef SECCOMP_FILTER_FLAG_SPEC_ALLOW
#define SECCOMP_FILTER_FLAG_SPEC_ALLOW (1UL << 2)
#endif

// The fourth argument, which `execve` does not have, of the exec that ends a spawn. That one must not be held:
// until it is done the thread that would answer waits for it. The spawner has looked at that program itself.
#define OWN_EXEC 0x6f6d6278

#define LOAD(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define ALLOW BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)
#define NOTIFY BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_USER_NOTIF)
#define ALWAYS(nr) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, nr, 0, 1), NOTIFY
// Notified when its flags, the low word of argument `arg`, may write and name no directory.
#define IF_WRITES(nr, arg)                                                         \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, nr, 0, 5), LOAD(args[arg]),                \
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, O_DIRECTORY, 1, 0),                   \
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, WRITE_FLAGS, 1, 0), ALLOW, NOTIFY

#define IF_NOT_OURS(nr)                                                            \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, nr, 0, 4), LOAD(args[3]),                  \
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, OWN_EXEC, 0, 1), ALLOW, NOTIFY

// Calls of another ABI (32-bit code) go through.
static const struct sock_filter FILTER[] = {
    LOAD(arch),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
    ALLOW,
    LOAD(nr),
    IF_WRITES(SYS_openat, 2),
    ALWAYS(SYS_openat2),  // its flags are in memory, which a filter cannot read
    ALWAYS(SYS_renameat),
    ALWAYS(SYS_renameat2),
    ALWAYS(SYS_unlinkat),
    ALWAYS(SYS_linkat),
    ALWAYS(SYS_truncate),
    IF_WRITES(SYS_open, 1),
    ALWAYS(SYS_creat),
    ALWAYS(SYS_rename),
    ALWAYS(SYS_unlink),
    ALWAYS(SYS_link),
    IF_NOT_OURS(SYS_execve),
    ALWAYS(SYS_execveat),
    ALLOW,
};

static int kernel_can_track(void) {
    struct utsname name;
    int major = 0, minor = 0;
    if (uname(&name) != 0 || sscanf(name.release, "%d.%d", &major, &minor) != 2) return 0;
    if (major < 5 || (major == 5 && minor < 8)) return 0;
    uint32_t action = SECCOMP_RET_USER_NOTIF;
    return syscall(SYS_seccomp, SECCOMP_GET_ACTION_AVAIL, 0, &action) == 0;
}

// Whether a debugger or a tracer such as `strace` or `rr` follows this process. It follows the programs
// too, and a held call may confuse it.
static int is_traced(void) {
    char status[1024];
    int fd = open("/proc/self/status", O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0;
    ssize_t n = read(fd, status, sizeof status - 1);
    close(fd);
    if (n <= 0) return 0;
    status[n] = 0;
    const char *tracer = strstr(status, "\nTracerPid:\t");
    return tracer != NULL && tracer[12] != '0';
}

// Whether spawns can be tracked now. The kernel: 5.5 lets a notified call go on, 5.8 hangs a listener up
// once no process uses its filter. Not after a filter was refused: this process is under a listener
// itself, or its container forbids filters.
int64_t omb_shell_sys_can_track(void) {
    static int kernel;  // 1 for yes, 2 for no
    int known = __atomic_load_n(&kernel, __ATOMIC_RELAXED);
    if (known == 0) {
        known = kernel_can_track() ? 1 : 2;
        __atomic_store_n(&kernel, known, __ATOMIC_RELAXED);
    }
    return known == 1 && !omb_keeper_refuses() && !is_traced();
}

// Whether the program at `path` has more rights than who runs it, as set-user-ID and set-group-ID ones have
// and those with capabilities, such as `ping`. Below the filter it would not get them.
int64_t omb_shell_sys_gains_privileges(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    struct stat st;
    if (shim_path(name, path, path_len) != 0 || stat(name, &st) != 0 || !S_ISREG(st.st_mode)) return 0;
    if (st.st_mode & (S_ISUID | S_ISGID)) return 1;
    return geteuid() != 0 && getxattr(name, "security.capability", NULL, 0) > 0;
}

// The sockets the child's listener comes over: the parent's end in the upper half.
int64_t omb_shell_sys_filter_sockets(void) {
    int ends[2];
    int started = omb_keeper_start();
    if (started != 0) return started;
    if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, ends) != 0) return -errno;
    // The child puts the program's descriptors in place before it uses its end.
    return (int64_t)ends[0] << 32 | omb_keeper_lift(ends[1]);
}

// The child's last step before its exec: installs the filter, sends its listener to the keeper and over
// `sock`, and closes both. Where the filter is refused (a tree under a listener already) or nobody could
// keep it, the program runs untracked. With the filter in place and no way to pass the listener on, every
// notified call would fail, so the child ends instead.
void omb_shell_sys_install_filter(int sock) {
    static const char LOST[] = "omb: file-change tracking: cannot pass the seccomp listener on\n";
    const struct sock_fprog program = {sizeof FILTER / sizeof *FILTER, (struct sock_filter *)FILTER};
    int slot = omb_keeper_take_slot();
    if (slot >= 0) {
        long listener = -1;
        if (prctl(PR_SET_NO_NEW_PRIVS, 1UL, 0UL, 0UL, 0UL) == 0) {
            const unsigned long flags = SECCOMP_FILTER_FLAG_NEW_LISTENER | SECCOMP_FILTER_FLAG_SPEC_ALLOW;
            listener = syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, flags | SECCOMP_FILTER_FLAG_WAIT_KILLABLE_RECV, &program);
            // Before Linux 5.19.
            if (listener < 0 && errno == EINVAL) listener = syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, flags, &program);
        }
        if (listener >= 0) {
            int kept = omb_keeper_give(slot, (int)listener);
            int sent = omb_keeper_send_fd(sock, (int)listener, slot, 0);
            close((int)listener);
            if (!sent && !kept) {
                ssize_t ignored = write(2, LOST, sizeof LOST - 1);
                (void)ignored;
                _exit(126);
            }
            if (!sent) omb_keeper_leave(slot);
        } else {
            if (errno != EMFILE && errno != ENFILE && errno != ENOMEM) omb_keeper_refuse();
            omb_keeper_drop_slot(slot);
        }
    }
    close(sock);
}

// The exec after that. It returns when it fails, with `errno`.
void omb_shell_sys_own_exec(const char *path, char *const *argv, char *const *envp) {
    syscall(SYS_execve, path, argv, envp, (unsigned long)OWN_EXEC);
}

// The next listener that waits on `sock`, and its place at the keeper; `-EAGAIN` when none does, `-EPIPE`
// when none will come, `-ENOMSG` for a message without one.
int64_t omb_shell_sys_recv_listener(int32_t sock, int32_t *slot) {
    int32_t place = -1;
    struct iovec iov = {&place, sizeof place};
    union {
        char room[CMSG_SPACE(sizeof(int))];
        struct cmsghdr align;
    } control;
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
    ssize_t got;
    do { got = recvmsg(sock, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT); } while (got < 0 && errno == EINTR);
    if (got < 0) return errno == EAGAIN ? -EAGAIN : -EPIPE;
    if (got == 0) return -EPIPE;
    struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
    if (head == NULL || head->cmsg_level != SOL_SOCKET || head->cmsg_type != SCM_RIGHTS) {
        // The table of descriptors is full. The keeper has its copy.
        if (place >= 0) omb_keeper_leave(place);
        return -ENOMSG;
    }
    int fd;
    memcpy(&fd, CMSG_DATA(head), sizeof fd);
    *slot = place;
    return fd;
}

// Leaves the listeners that wait on `sock` to the keeper.
int64_t omb_shell_sys_drop_listeners(int32_t sock) {
    for (;;) {
        int32_t slot;
        int64_t fd = omb_shell_sys_recv_listener(sock, &slot);
        if (fd == -ENOMSG) continue;
        if (fd < 0) return 0;
        close((int)fd);
        omb_keeper_leave(slot);
    }
}

// The spawner answers the listener at `slot` no more, and closes its copy. A tree that still runs goes on
// untracked: the keeper lets its calls pass. 1 when it had taken over before, 0 else.
int64_t omb_shell_sys_leave_listener(int32_t slot) { return omb_keeper_leave(slot); }

static ssize_t read_memory(pid_t pid, uint64_t at, void *out, size_t len) {
    struct iovec local = {out, len}, remote = {(void *)(uintptr_t)at, len};
    return process_vm_readv(pid, &local, 1, &remote, 1, 0);
}

// Copies the text at `at` in process `pid`, one page at most at a time, so that nothing after its end
// is read. Its length, or -1.
static ssize_t read_text(pid_t pid, uint64_t at, char *out, size_t len) {
    size_t have = 0;
    while (have < len) {
        size_t want = 4096 - (at + have) % 4096;
        if (want > len - have) want = len - have;
        ssize_t got = read_memory(pid, at + have, out + have, want);
        if (got <= 0) return -1;
        const char *end = memchr(out + have, 0, (size_t)got);
        if (end != NULL) return end - out;
        if ((size_t)got < want) return -1;
        have += (size_t)got;
    }
    return -1;
}

// The path argument `at` of a call of process `pid`, made absolute with the directory it is relative
// to; its length with the final NUL, or 0 for none.
static size_t absolute_path(pid_t pid, int dir, uint64_t at, char *out, size_t len) {
    char text[PATH_MAX], link[64];
    ssize_t n = read_text(pid, at, text, sizeof text);
    if (n <= 0) return 0;
    size_t base = 0;
    if (text[0] != '/') {
        if (dir == AT_FDCWD) snprintf(link, sizeof link, "/proc/%d/cwd", pid);
        else if (dir >= 0) snprintf(link, sizeof link, "/proc/%d/fd/%d", pid, dir);
        else return 0;
        ssize_t got = readlink(link, out, len);
        // Not a directory (`socket:[..]`): the call fails anyway.
        if (got <= 0 || (size_t)got >= len || out[0] != '/') return 0;
        base = (size_t)got;
        out[base++] = '/';
    }
    if (base + (size_t)n + 1 > len) return 0;
    memcpy(out + base, text, (size_t)n);
    out[base + (size_t)n] = 0;
    return base + (size_t)n + 1;
}

// What the paths of a call are: files that change; one that is moved to the second; one that gets the second
// as a further name; a program that starts.
enum { CHANGES = 0, MOVES = 1, LINKS = 2, STARTS = 3 };

// The two paths of a call, for `kind` if both can be told, else only the one that can.
static int64_t two_paths(pid_t pid, const __u64 *a, int with_folders, int32_t kind_of, int32_t *kind, char *out, size_t len) {
    const int at = with_folders;
    size_t from = absolute_path(pid, at ? (int)a[0] : AT_FDCWD, a[at], out, len);
    size_t to = absolute_path(pid, at ? (int)a[2] : AT_FDCWD, a[at ? 3 : 1], out + from, len - from);
    if (from > 0 && to > 0) *kind = kind_of;
    return (int64_t)(from + to);
}

// Takes one notified call from `listener`: `id` names it for `omb_shell_sys_let_call_go_on`, and
// `out` gets its absolute paths, each ended by a NUL; `kind` says what they are. Answers their length,
// `-ENOENT` when the caller is gone, `-ECANCELED` when the keeper has taken over.
int64_t omb_shell_sys_next_call(int32_t listener, int32_t slot, uint64_t *id, int32_t *kind, char *out, size_t len) {
    *kind = CHANGES;
    if (omb_keeper_took(slot)) return -ECANCELED;
    struct seccomp_notif *call = omb_keeper_call(slot);
    memset(call, 0, sizeof *call);
    while (ioctl(listener, SECCOMP_IOCTL_NOTIF_RECV, call) != 0) {
        if (errno != EINTR) return -errno;
    }
    *id = call->id;
    pid_t pid = (pid_t)call->pid;
    const __u64 *a = call->data.args;
    switch (call->data.nr) {
    case SYS_openat2: {
        uint64_t flags;
        if (read_memory(pid, a[2], &flags, sizeof flags) != sizeof flags) return 0;
        if (!(flags & WRITE_FLAGS) || (flags & O_DIRECTORY)) return 0;
    }
    __attribute__((fallthrough));
    case SYS_openat:
    case SYS_unlinkat:
        return (int64_t)absolute_path(pid, (int)a[0], a[1], out, len);
    case SYS_renameat:
    case SYS_renameat2:
        return two_paths(pid, a, 1, MOVES, kind, out, len);
    case SYS_linkat:
        return two_paths(pid, a, 1, LINKS, kind, out, len);
    case SYS_rename:
        return two_paths(pid, a, 0, MOVES, kind, out, len);
    case SYS_link:
        return two_paths(pid, a, 0, LINKS, kind, out, len);
    case SYS_execve:
        *kind = STARTS;
        return (int64_t)absolute_path(pid, AT_FDCWD, a[0], out, len);
    case SYS_execveat:
        *kind = STARTS;
        return (int64_t)absolute_path(pid, (int)a[0], a[1], out, len);
    default:  // truncate, open, creat, unlink
        return (int64_t)absolute_path(pid, AT_FDCWD, a[0], out, len);
    }
}

// Lets the call `id` proceed. `-ENOENT` when its caller is gone or was interrupted, `-ECANCELED` when it
// waited too long and the keeper let it pass.
int64_t omb_shell_sys_let_call_go_on(int32_t listener, int32_t slot, uint64_t id) {
    struct seccomp_notif_resp answer = {.id = id, .flags = SECCOMP_USER_NOTIF_FLAG_CONTINUE};
    int64_t result = 0;
    while (ioctl(listener, SECCOMP_IOCTL_NOTIF_SEND, &answer) != 0) {
        if (errno == EINTR) continue;
        result = -errno;
        break;
    }
    omb_keeper_served(slot);
    return omb_keeper_took(slot) ? -ECANCELED : result;
}
#endif
