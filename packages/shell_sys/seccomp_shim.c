// File-change tracking of a spawned process tree: a seccomp filter in the child turns every call that
// may create, write, rename, link, truncate or remove a file into a notification, wherever in the
// tree it is made. `changes.blood` tells how it is used.
#include "shim.h"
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
int64_t omb_shell_sys_recv_listener(int32_t sock) { (void)sock; return -ENOSYS; }
int64_t omb_shell_sys_next_call(int32_t listener, uint64_t *id, char *out, size_t len) {
    (void)listener, (void)id, (void)out, (void)len;
    return -ENOSYS;
}
int64_t omb_shell_sys_let_call_go_on(int32_t listener, uint64_t id) { (void)listener, (void)id; return -ENOSYS; }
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
#include <unistd.h>

// Open flags that may change the file opened. `O_TMPFILE`, which includes `O_DIRECTORY`, makes a file
// without a name, which only a later `linkat` gives it.
#define WRITE_FLAGS (O_WRONLY | O_RDWR | O_CREAT | O_TRUNC)

#define LOAD(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define ALLOW BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)
#define NOTIFY BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_USER_NOTIF)
#define ALWAYS(nr) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, nr, 0, 1), NOTIFY
// Notified when its flags, the low word of argument `arg`, may write and name no directory.
#define IF_WRITES(nr, arg)                                                         \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, nr, 0, 5), LOAD(args[arg]),                \
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, O_DIRECTORY, 1, 0),                   \
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, WRITE_FLAGS, 1, 0), ALLOW, NOTIFY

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
    ALLOW,
};

// Whether this kernel can track: 5.5 lets a notified call go on, 5.8 hangs a listener up once no
// process uses its filter.
int64_t omb_shell_sys_can_track(void) {
    struct utsname name;
    int major = 0, minor = 0;
    if (uname(&name) != 0 || sscanf(name.release, "%d.%d", &major, &minor) != 2) return 0;
    if (major < 5 || (major == 5 && minor < 8)) return 0;
    uint32_t action = SECCOMP_RET_USER_NOTIF;
    return syscall(SYS_seccomp, SECCOMP_GET_ACTION_AVAIL, 0, &action) == 0;
}

// Whether the program at `path` is set-user-ID or set-group-ID. It would lose its privileges.
int64_t omb_shell_sys_gains_privileges(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    struct stat st;
    if (shim_path(name, path, path_len) != 0 || stat(name, &st) != 0) return 0;
    return (st.st_mode & (S_ISUID | S_ISGID)) != 0;
}

// The sockets the child's listener comes over: the parent's end in the upper half.
int64_t omb_shell_sys_filter_sockets(void) {
    int ends[2];
    if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, ends) != 0) return -errno;
    return (int64_t)ends[0] << 32 | ends[1];
}

union control {
    char room[CMSG_SPACE(sizeof(int))];
    struct cmsghdr align;
};

static int send_fd(int sock, int fd) {
    char byte = 1;
    struct iovec iov = {&byte, 1};
    union control control;
    memset(&control, 0, sizeof control);
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
    struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
    head->cmsg_level = SOL_SOCKET;
    head->cmsg_type = SCM_RIGHTS;
    head->cmsg_len = CMSG_LEN(sizeof(int));
    memcpy(CMSG_DATA(head), &fd, sizeof fd);
    ssize_t sent;
    do { sent = sendmsg(sock, &msg, MSG_NOSIGNAL); } while (sent < 0 && errno == EINTR);
    return sent >= 0;
}

// The child's last step before its exec: installs the filter, sends its listener over `sock` and
// closes both. Where the filter is refused (a tree under a listener already), the program runs
// untracked. With the filter in place and no way to pass the listener on, every notified call would
// fail, so the child ends instead.
void omb_shell_sys_install_filter(int sock) {
    static const char LOST[] = "omp: file-change tracking: cannot pass the seccomp listener on\n";
    const struct sock_fprog program = {sizeof FILTER / sizeof *FILTER, (struct sock_filter *)FILTER};
    if (prctl(PR_SET_NO_NEW_PRIVS, 1UL, 0UL, 0UL, 0UL) == 0) {
        long listener = syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_NEW_LISTENER, &program);
        if (listener >= 0) {
            int sent = send_fd(sock, (int)listener);
            close((int)listener);
            if (!sent) {
                ssize_t ignored = write(2, LOST, sizeof LOST - 1);
                (void)ignored;
                _exit(126);
            }
        }
    }
    close(sock);
}

// The next listener that waits on `sock`; `-EAGAIN` when none does, `-EPIPE` when none will come,
// `-ENOMSG` for a message without one.
int64_t omb_shell_sys_recv_listener(int32_t sock) {
    char byte;
    struct iovec iov = {&byte, 1};
    union control control;
    struct msghdr msg = {.msg_iov = &iov, .msg_iovlen = 1, .msg_control = &control, .msg_controllen = sizeof control};
    ssize_t got;
    do { got = recvmsg(sock, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT); } while (got < 0 && errno == EINTR);
    if (got < 0) return errno == EAGAIN ? -EAGAIN : -EPIPE;
    if (got == 0) return -EPIPE;
    struct cmsghdr *head = CMSG_FIRSTHDR(&msg);
    if (head == NULL || head->cmsg_level != SOL_SOCKET || head->cmsg_type != SCM_RIGHTS) return -ENOMSG;
    int fd;
    memcpy(&fd, CMSG_DATA(head), sizeof fd);
    return fd;
}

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

// Takes one notified call from `listener`: `id` names it for `omb_shell_sys_let_call_go_on`, and
// `out` gets the absolute paths it is about to change, each ended by a NUL. Answers their length,
// `-ENOENT` when the caller is gone.
int64_t omb_shell_sys_next_call(int32_t listener, uint64_t *id, char *out, size_t len) {
    struct seccomp_notif call;
    memset(&call, 0, sizeof call);
    while (ioctl(listener, SECCOMP_IOCTL_NOTIF_RECV, &call) != 0) {
        if (errno != EINTR) return -errno;
    }
    *id = call.id;
    pid_t pid = (pid_t)call.pid;
    const __u64 *a = call.data.args;
    size_t n = 0;
    switch (call.data.nr) {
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
        n = absolute_path(pid, (int)a[0], a[1], out, len);
        return (int64_t)(n + absolute_path(pid, (int)a[2], a[3], out + n, len - n));
    case SYS_linkat:
        return (int64_t)absolute_path(pid, (int)a[2], a[3], out, len);
    case SYS_rename:
        n = absolute_path(pid, AT_FDCWD, a[0], out, len);
        return (int64_t)(n + absolute_path(pid, AT_FDCWD, a[1], out + n, len - n));
    case SYS_link:
        return (int64_t)absolute_path(pid, AT_FDCWD, a[1], out, len);
    default:  // truncate, open, creat, unlink
        return (int64_t)absolute_path(pid, AT_FDCWD, a[0], out, len);
    }
}

// Lets the call `id` proceed. `-ENOENT` when its caller is gone or was interrupted.
int64_t omb_shell_sys_let_call_go_on(int32_t listener, uint64_t id) {
    struct seccomp_notif_resp answer = {.id = id, .flags = SECCOMP_USER_NOTIF_FLAG_CONTINUE};
    while (ioctl(listener, SECCOMP_IOCTL_NOTIF_SEND, &answer) != 0) {
        if (errno != EINTR) return -errno;
    }
    return 0;
}
#endif
