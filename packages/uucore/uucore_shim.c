// The host calls `omb_uucore` needs that neither Blood's std nor `omb_vfs` offers: stat, mode and
// owner changes and listings relative to an open directory, the user and group databases, `splice`,
// month names of a locale, and CPU features. Every name is NUL-terminated by the caller. Every call
// answers a result `>= 0`, or `-errno`, and is safe to call from several threads.
#define _GNU_SOURCE
#if defined(__APPLE__) && !defined(_DARWIN_C_SOURCE)
#define _DARWIN_C_SOURCE
#endif
#if defined(__APPLE__)
#define _DARWIN_UNLIMITED_SELECT
#endif
#include <dirent.h>
#if defined(__APPLE__)
#include <limits.h>
#include <mach/mach.h>
#include <poll.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <sys/sysctl.h>
#include <xlocale.h>
#endif
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <langinfo.h>
#include <locale.h>
#include <pwd.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/utsname.h>
#include <unistd.h>

int64_t omb_uucore_total_physical_memory(void) {
#if defined(__APPLE__)
    uint64_t bytes = 0;
    size_t size = sizeof bytes;
    if (sysctlbyname("hw.memsize", &bytes, &size, NULL, 0) < 0) return -errno;
    if (size != sizeof bytes || bytes == 0) return -EIO;
    if (bytes > INT64_MAX) return -EOVERFLOW;
    return (int64_t)bytes;
#else
    return -ENOSYS;
#endif
}

int64_t omb_uucore_available_physical_memory(void) {
#if defined(__APPLE__)
    vm_statistics64_data_t vm;
    mach_msg_type_number_t count = HOST_VM_INFO64_COUNT;
    mach_port_t host = mach_host_self();
    if (!MACH_PORT_VALID(host)) return -EIO;
    kern_return_t result = host_statistics64(host, HOST_VM_INFO64, (host_info64_t)&vm, &count);
    kern_return_t released = mach_port_deallocate(mach_task_self(), host);
    if (result != KERN_SUCCESS || released != KERN_SUCCESS || count != HOST_VM_INFO64_COUNT) return -EIO;
    // Free includes speculative pages. Inactive pages are candidates for reclamation.
    uint64_t pages = (uint64_t)vm.free_count + vm.inactive_count;
    if (!vm_kernel_page_size) return -EIO;
    if (pages > (uint64_t)INT64_MAX / vm_kernel_page_size) return -EOVERFLOW;
    return (int64_t)(pages * vm_kernel_page_size);
#else
    return -ENOSYS;
#endif
}

static int64_t answer(int64_t result) { return result < 0 ? -errno : result; }

// Words of a stat record: mode, len, dev, ino, nlink, uid, gid, rdev, blocks, blksize,
// atime (s, ns), mtime (s, ns), ctime (s, ns).
enum { STAT_WORDS = 16 };

// An empty name is the open file itself.
int64_t omb_uucore_statat(int32_t dir, const char *name, size_t len, int32_t follow, int64_t *out, size_t n) {
    if (n < STAT_WORDS) return -EINVAL;
    struct stat st;
    int failed = len == 0 ? fstat(dir, &st) : fstatat(dir, name, &st, follow ? 0 : AT_SYMLINK_NOFOLLOW);
    if (failed) return -errno;
#if defined(__APPLE__)
    int64_t words[STAT_WORDS] = {
        st.st_mode, st.st_size, (int64_t)st.st_dev, (int64_t)st.st_ino, (int64_t)st.st_nlink,
        st.st_uid, st.st_gid, (int64_t)st.st_rdev, st.st_blocks, st.st_blksize,
        st.st_atimespec.tv_sec, st.st_atimespec.tv_nsec, st.st_mtimespec.tv_sec, st.st_mtimespec.tv_nsec,
        st.st_ctimespec.tv_sec, st.st_ctimespec.tv_nsec,
    };
#else
    int64_t words[STAT_WORDS] = {
        st.st_mode, st.st_size, (int64_t)st.st_dev, (int64_t)st.st_ino, (int64_t)st.st_nlink,
        st.st_uid, st.st_gid, (int64_t)st.st_rdev, st.st_blocks, st.st_blksize,
        st.st_atim.tv_sec, st.st_atim.tv_nsec, st.st_mtim.tv_sec, st.st_mtim.tv_nsec,
        st.st_ctim.tv_sec, st.st_ctim.tv_nsec,
    };
#endif
    memcpy(out, words, sizeof words);
    return 0;
}

int64_t omb_uucore_chmodat(int32_t dir, const char *name, size_t len, uint32_t mode, int32_t follow) {
    if (len == 0) return answer(fchmod(dir, (mode_t)mode));
    return answer(fchmodat(dir, name, (mode_t)mode, follow ? 0 : AT_SYMLINK_NOFOLLOW));
}

// An id of -1 keeps the current one.
int64_t omb_uucore_chownat(int32_t dir, const char *name, size_t len, int64_t uid, int64_t gid, int32_t follow) {
    if (len == 0) return answer(fchown(dir, (uid_t)uid, (gid_t)gid));
    return answer(fchownat(dir, name, (uid_t)uid, (gid_t)gid, follow ? 0 : AT_SYMLINK_NOFOLLOW));
}

int64_t omb_uucore_readlinkat(int32_t dir, const char *name, size_t len, char *out, size_t n) {
    (void)len;
    return answer(readlinkat(dir, name, out, n));
}

int64_t omb_uucore_symlinkat(const char *target, size_t target_len, int32_t dir, const char *name, size_t len) {
    (void)target_len, (void)len;
    return answer(symlinkat(target, dir, name));
}

// The time of the last change of `name` itself. The time of the last read stays.
int64_t omb_uucore_modifiedat(int32_t dir, const char *name, size_t len, int64_t secs, int64_t nanos) {
    (void)len;
    struct timespec times[2] = { { .tv_nsec = UTIME_OMIT }, { .tv_sec = (time_t)secs, .tv_nsec = (long)nanos } };
    return answer(utimensat(dir, name, times, AT_SYMLINK_NOFOLLOW));
}

// macOS has `mknodat` only since version 13.
int64_t omb_uucore_mknodat(int32_t dir, const char *name, size_t len, uint32_t mode) {
    (void)len;
#if defined(__APPLE__)
    (void)dir, (void)name, (void)mode;
    return -ENOTSUP;
#else
    return answer(mknodat(dir, name, (mode_t)mode, 0));
#endif
}

// A listing of an open directory from its start. The caller keeps its own descriptor.
int64_t omb_uucore_list_open(int32_t dir) {
    int fd = fcntl(dir, F_DUPFD_CLOEXEC, 0);
    if (fd < 0) return -errno;
    DIR *list = fdopendir(fd);
    if (!list) {
        int code = errno;
        close(fd);
        return -code;
    }
    rewinddir(list);
    return (int64_t)(intptr_t)list;
}

// The next name's length, or 0 at the end.
int64_t omb_uucore_list_next(int64_t handle, char *name, size_t n) {
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir((DIR *)(intptr_t)handle);
        if (!entry) return -errno;
        const char *text = entry->d_name;
        if (!strcmp(text, ".") || !strcmp(text, "..")) continue;
        size_t used = strlen(text);
        if (used > n) return -ENAMETOOLONG;
        memcpy(name, text, used);
        return (int64_t)used;
    }
}

int64_t omb_uucore_list_close(int64_t handle) { return answer(closedir((DIR *)(intptr_t)handle)); }

// Appends `text` and a NUL at `at`; counts even what does not fit.
static size_t put(char *out, size_t n, size_t at, const char *text) {
    size_t used = strlen(text ? text : "") + 1;
    if (at + used <= n) memcpy(out + at, text ? text : "", used);
    return at + used;
}

enum { FIRST_ROOM = 4096, MOST_ROOM = 1 << 26 };

// The account of `id`, or of `name` when it is not empty: name, password, gecos, home and shell, each
// with a NUL, in `out`; uid and gid in `ids`. Answers the size of the text, or 0 for no account.
int64_t omb_uucore_passwd(const char *name, size_t len, uint32_t id, char *out, size_t n, uint32_t *ids, size_t m) {
    if (m < 2) return -EINVAL;
    for (size_t room = FIRST_ROOM; room <= MOST_ROOM; room *= 4) {
        char *buffer = malloc(room);
        if (!buffer) return -ENOMEM;
        struct passwd entry, *found = NULL;
        int code = len ? getpwnam_r(name, &entry, buffer, room, &found) : getpwuid_r(id, &entry, buffer, room, &found);
        size_t used = 0;
        if (code == 0 && found) {
            const char *fields[] = { entry.pw_name, entry.pw_passwd, entry.pw_gecos, entry.pw_dir, entry.pw_shell };
            for (size_t i = 0; i < 5; i++) used = put(out, n, used, fields[i]);
            ids[0] = entry.pw_uid;
            ids[1] = entry.pw_gid;
        }
        free(buffer);
#if defined(__APPLE__)
        if (code && code != ERANGE) return -code;
        if (code == ERANGE && room == MOST_ROOM) return -ERANGE;
#endif
        if (code != ERANGE) return (int64_t)used;
    }
    return 0;
}

// The group of `id`, or of `name` when it is not empty: its name with a NUL in `out`, its id in `gid`.
int64_t omb_uucore_group(const char *name, size_t len, uint32_t id, char *out, size_t n, uint32_t *gid) {
    for (size_t room = FIRST_ROOM; room <= MOST_ROOM; room *= 4) {
        char *buffer = malloc(room);
        if (!buffer) return -ENOMEM;
        struct group entry, *found = NULL;
        int code = len ? getgrnam_r(name, &entry, buffer, room, &found) : getgrgid_r(id, &entry, buffer, room, &found);
        size_t used = 0;
        if (code == 0 && found) {
            used = put(out, n, 0, entry.gr_name);
            *gid = entry.gr_gid;
        }
        free(buffer);
#if defined(__APPLE__)
        if (code && code != ERANGE) return -code;
        if (code == ERANGE && room == MOST_ROOM) return -ERANGE;
#endif
        if (code != ERANGE) return (int64_t)used;
    }
    return 0;
}

// Both answer how many groups there are; they are in `out` when they fit.
int64_t omb_uucore_group_list(const char *name, size_t len, uint32_t gid, uint32_t *out, size_t n) {
    (void)len;
    int count = (int)n;
#if defined(__APPLE__)
    if (getgrouplist(name, (int)gid, (int *)out, &count) < 0 && (size_t)count <= n) return (int64_t)n * 2;
#else
    if (getgrouplist(name, gid, out, &count) < 0 && (size_t)count <= n) return (int64_t)n * 2;
#endif
    return count;
}

int64_t omb_uucore_own_groups(uint32_t *out, size_t n) {
    int count = getgroups((int)n, out);
    if (count < 0 && errno == EINVAL) count = getgroups(0, NULL);
    return answer(count);
}

uint32_t omb_uucore_uid(int32_t effective) { return effective ? geteuid() : getuid(); }
uint32_t omb_uucore_gid(int32_t effective) { return effective ? getegid() : getgid(); }

// Both ends of a new pipe, with `size` bytes of room if the system allows it.
int64_t omb_uucore_pipe(int32_t size, int32_t *ends, size_t n) {
    if (n < 2) return -EINVAL;
#if defined(__APPLE__)
    if (pipe(ends) != 0) return -errno;
    if (fcntl(ends[0], F_SETFD, FD_CLOEXEC) < 0 || fcntl(ends[1], F_SETFD, FD_CLOEXEC) < 0) {
        int code = errno;
        close(ends[0]);
        close(ends[1]);
        return -code;
    }
    (void)size; // Darwin chooses the capacity. There is no F_SETPIPE_SZ.
#else
    if (pipe2(ends, O_CLOEXEC) != 0) return -errno;
    (void)fcntl(ends[0], F_SETPIPE_SZ, size);
#endif
    return 0;
}

#if defined(__APPLE__)
static int pipe_writable(int fd, int timeout) {
    struct pollfd p = { .fd = fd, .events = POLLOUT };
    int ready;
    do ready = poll(&p, 1, timeout); while (ready < 0 && errno == EINTR);
    if (ready < 0) return -errno;
    if (p.revents & POLLNVAL) return -EBADF;
    if (p.revents & (POLLERR | POLLHUP)) return -EPIPE;
    return ready ? 0 : -EAGAIN;
}

// EOF needs no output space. Only select reports the last writer of a named
// FIFO closing. A readable pipe with no bytes left is at EOF.
static int pipe_backpressure(int from) {
    fd_set local;
    size_t size = ((size_t)from / FD_SETSIZE + 1) * sizeof(fd_set);
    fd_set *reads = size == sizeof local ? &local : malloc(size);
    if (!reads) return -ENOMEM;
    int ready;
    do {
        memset(reads, 0, size);
        FD_SET(from, reads);
        struct timeval zero = {0, 0};
        ready = select(from + 1, reads, NULL, NULL, &zero);
    } while (ready < 0 && errno == EINTR);
    int code = ready < 0 ? errno : EAGAIN;
    if (reads != &local) free(reads);
    if (ready <= 0) return -code;
    int left, rc;
    do rc = ioctl(from, FIONREAD, &left); while (rc < 0 && errno == EINTR);
    if (rc < 0) return -errno;
    return left ? -EAGAIN : 0;
}

// A pipe read cannot be undone. Finish the chunk even if another writer
// takes the room between poll and write. A file read commits only on write.
static int64_t move_chunk(int from, int to, size_t want, int file) {
    uint8_t buf[PIPE_BUF];
    off_t pos = 0;
    ssize_t got;
    if (file) {
        do pos = lseek(from, 0, SEEK_CUR); while (pos < 0 && errno == EINTR);
        if (pos < 0) return -errno;
        do got = pread(from, buf, want, pos); while (got < 0 && errno == EINTR);
    } else {
        do got = read(from, buf, want); while (got < 0 && errno == EINTR);
    }
    if (got <= 0) return answer(got);
    ssize_t done = 0;
    while (done < got) {
        ssize_t put = write(to, buf + done, (size_t)(got - done));
        if (put < 0 && errno == EINTR) continue;
        if (put < 0 && errno == EAGAIN && !file) {
            int code = pipe_writable(to, -1);
            if (code) return done ? done : code;
            continue;
        }
        if (put <= 0) return done ? done : (put < 0 ? -errno : -EIO);
        done += put;
        if (file) {
            off_t next;
            do next = lseek(from, pos + done, SEEK_SET); while (next < 0 && errno == EINTR);
            return next < 0 ? -errno : done;
        }
    }
    return done;
}
#endif

int64_t omb_uucore_splice(int32_t from, int32_t to, uint64_t len) {
#if defined(__APPLE__)
    if (!len) return 0;
    struct stat src, dst;
    if (fstat(from, &src) || fstat(to, &dst)) return -errno;
    if (!S_ISFIFO(src.st_mode) && !S_ISFIFO(dst.st_mode)) return -EINVAL;
    int input = fcntl(from, F_GETFL);
    if (input < 0) return -errno;
    if ((input & O_ACCMODE) == O_WRONLY) return -EBADF;
    int flags = fcntl(to, F_GETFL);
    if (flags < 0) return -errno;
    if ((flags & O_ACCMODE) == O_RDONLY) return -EBADF;
    if (flags & O_APPEND) return -EINVAL;
    int stream = S_ISFIFO(dst.st_mode) || S_ISSOCK(dst.st_mode);
    if (!S_ISREG(src.st_mode) && stream) {
        int code = pipe_writable(to, 0);
        if (code == -EAGAIN) {
            if ((flags | input) & O_NONBLOCK) {
                return S_ISFIFO(src.st_mode) ? pipe_backpressure(from) : -EAGAIN;
            }
        } else if (code) return code;
    }
    int quiet = stream ? fcntl(to, F_GETNOSIGPIPE) : 1;
    if (quiet < 0 || (!quiet && fcntl(to, F_SETNOSIGPIPE, 1) < 0)) return -errno;
    // A writable pipe accepts PIPE_BUF bytes atomically. Only splice_exact loops.
    size_t want = len < PIPE_BUF ? (size_t)len : PIPE_BUF;
    int64_t moved = move_chunk(from, to, want, S_ISREG(src.st_mode));
    if (!quiet && fcntl(to, F_SETNOSIGPIPE, 0) < 0 && moved >= 0) return -errno;
    return moved;
#else
    return answer(splice(from, NULL, to, NULL, len, 0));
#endif
}

// The short month names of locale `name`, each with a NUL, or those of `C` when there is no such locale.
int64_t omb_uucore_months(const char *name, size_t len, char *out, size_t n) {
    (void)len;
    static const nl_item items[12] = { ABMON_1, ABMON_2, ABMON_3, ABMON_4, ABMON_5, ABMON_6,
                                       ABMON_7, ABMON_8, ABMON_9, ABMON_10, ABMON_11, ABMON_12 };
    locale_t locale = newlocale(LC_TIME_MASK, name, (locale_t)0);
#if defined(__APPLE__)
    if (!locale && errno != ENOENT && errno != EINVAL) return -errno;
#endif
    if (!locale) locale = newlocale(LC_TIME_MASK, "C", (locale_t)0);
    if (!locale) return -errno;
    size_t used = 0;
    for (size_t i = 0; i < 12; i++) used = put(out, n, used, nl_langinfo_l(items[i], locale));
#if defined(__APPLE__)
    if (freelocale(locale) != 0) return -errno;
#else
    freelocale(locale);
#endif
    return (int64_t)used;
}

// Bits: AVX-512 (F and BW), AVX2, PCLMULQDQ, SSE2.
uint32_t omb_uucore_cpu(void) {
#if defined(__aarch64__)
    return 0;
#else
    __builtin_cpu_init();
    uint32_t bits = 0;
    if (__builtin_cpu_supports("avx512f") && __builtin_cpu_supports("avx512bw")) bits |= 1;
    if (__builtin_cpu_supports("avx2")) bits |= 2;
    if (__builtin_cpu_supports("pclmul")) bits |= 4;
    if (__builtin_cpu_supports("sse2")) bits |= 8;
    return bits;
#endif
}

// The fields of `uname`, the number of processors and the text of an error, for a system without procfs.
int64_t omb_uucore_kernel_field(int32_t field, uint8_t *out, size_t room) {
    struct utsname u;
    if (uname(&u) != 0) return -errno;
    const char *fields[] = {u.sysname, u.nodename, u.release, u.version, u.machine};
    if (field < 0 || (size_t)field >= sizeof fields / sizeof *fields) return -EINVAL;
    size_t len = strlen(fields[field]);
    if (len > room) return -ERANGE;
    memcpy(out, fields[field], len);
    return (int64_t)len;
}

int64_t omb_uucore_cpu_count(int32_t all) {
    errno = 0;
    long n = sysconf(all ? _SC_NPROCESSORS_CONF : _SC_NPROCESSORS_ONLN);
    return n > 0 ? n : -(errno ? errno : ENOTSUP);
}

int64_t omb_uucore_error_text(int32_t code, uint8_t *out, size_t room) {
#if defined(__GLIBC__)
    // This one answers the text, which need not be in `out`.
    const char *text = strerror_r(code, (char *)out, room);
    size_t len = strlen(text);
    if (len >= room) return -ERANGE;
    memmove(out, text, len + 1);
    return (int64_t)len;
#else
    int error = strerror_r(code, (char *)out, room);
    if (error != 0) return error < 0 ? -errno : -error;
    return (int64_t)strlen((char *)out);
#endif
}
