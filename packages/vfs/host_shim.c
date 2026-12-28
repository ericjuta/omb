// The host calls `omb_vfs` needs that Blood's std does not offer: complete `statx` records, raw
// directory entries, extended attributes, access checks, modes and owners, device nodes, `statfs`,
// record-lock queries, `realpath`, descriptor-relative tree removal, and an `open` of a FIFO that
// a caller can stop waiting for, and opens for a shell inside of this process. Every path is NUL-terminated by the caller. Every call answers a
// result `>= 0`, or `-errno`.
#if defined(__linux__)
#define _GNU_SOURCE
#endif
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#if defined(__linux__)
#include <linux/openat2.h>
#include <sys/statfs.h>
#include <sys/syscall.h>
#include <sys/sysmacros.h>
#else
#include <sys/mount.h>
#endif
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/xattr.h>
#include <time.h>
#include <unistd.h>

static int64_t answer(int64_t result) { return result < 0 ? -errno : result; }

// Words of a stat record: mode, len, dev, ino, nlink, uid, gid, rdev, blocks, blksize,
// atime (s, ns), mtime (s, ns), ctime (s, ns), has_btime, btime (s, ns).
enum { STAT_WORDS = 19 };

static int64_t stat_into(int fd, const char *path, int flags, int64_t *out, size_t n) {
    if (n < STAT_WORDS) return -EINVAL;
#if defined(__linux__)
    struct statx st;
    if (statx(fd, path, flags | AT_STATX_SYNC_AS_STAT, STATX_BASIC_STATS | STATX_BTIME, &st) != 0)
        return -errno;
    int64_t words[STAT_WORDS] = {
        st.stx_mode,
        (int64_t)st.stx_size,
        (int64_t)makedev(st.stx_dev_major, st.stx_dev_minor),
        (int64_t)st.stx_ino,
        st.stx_nlink,
        st.stx_uid,
        st.stx_gid,
        (int64_t)makedev(st.stx_rdev_major, st.stx_rdev_minor),
        (int64_t)st.stx_blocks,
        st.stx_blksize,
        st.stx_atime.tv_sec, st.stx_atime.tv_nsec,
        st.stx_mtime.tv_sec, st.stx_mtime.tv_nsec,
        st.stx_ctime.tv_sec, st.stx_ctime.tv_nsec,
        (st.stx_mask & STATX_BTIME) != 0,
        st.stx_btime.tv_sec, st.stx_btime.tv_nsec,
    };
    memcpy(out, words, sizeof words);
    return 0;
#else
    struct stat st;
    int rc;
    if (fd >= 0 && path[0] == 0) {
        rc = fstat(fd, &st);
    } else {
        rc = fstatat(fd, path, &st, flags & AT_SYMLINK_NOFOLLOW);
    }
    if (rc != 0) return -errno;
    int64_t words[STAT_WORDS] = {
        st.st_mode,
        (int64_t)st.st_size,
        (int64_t)st.st_dev,
        (int64_t)st.st_ino,
        st.st_nlink,
        st.st_uid,
        st.st_gid,
        (int64_t)st.st_rdev,
        (int64_t)st.st_blocks,
        st.st_blksize,
        st.st_atimespec.tv_sec, st.st_atimespec.tv_nsec,
        st.st_mtimespec.tv_sec, st.st_mtimespec.tv_nsec,
        st.st_ctimespec.tv_sec, st.st_ctimespec.tv_nsec,
        1,
        st.st_birthtimespec.tv_sec, st.st_birthtimespec.tv_nsec,
    };
    memcpy(out, words, sizeof words);
    return 0;
#endif
}

int64_t omb_vfs_stat(const char *path, size_t len, int32_t follow, int64_t *out, size_t n) {
    (void)len;
    return stat_into(AT_FDCWD, path, follow ? 0 : AT_SYMLINK_NOFOLLOW, out, n);
}

int64_t omb_vfs_fstat(int32_t fd, int64_t *out, size_t n) {
#if defined(__linux__)
    return stat_into(fd, "", AT_EMPTY_PATH, out, n);
#else
    return stat_into(fd, "", 0, out, n);
#endif
}

int64_t omb_vfs_chmod(const char *path, size_t len, uint32_t mode) {
    (void)len;
    return answer(chmod(path, (mode_t)mode));
}

int64_t omb_vfs_fchmod(int32_t fd, uint32_t mode) { return answer(fchmod(fd, (mode_t)mode)); }

// An id of -1 keeps the current one.
int64_t omb_vfs_chown(const char *path, size_t len, int64_t uid, int64_t gid, int32_t follow) {
    (void)len;
    return answer(fchownat(AT_FDCWD, path, (uid_t)uid, (gid_t)gid, follow ? 0 : AT_SYMLINK_NOFOLLOW));
}

static struct timespec time_of(int32_t tag, int64_t secs, int64_t nanos) {
    struct timespec t = { 0, 0 };
    if (tag == 0) {
        t.tv_nsec = UTIME_OMIT;
    } else if (tag == 1) {
        t.tv_nsec = UTIME_NOW;
    } else {
        t.tv_sec = secs;
        t.tv_nsec = nanos;
    }
    return t;
}

int64_t omb_vfs_utimens(const char *path, size_t len, int32_t follow, int32_t a_tag, int64_t a_secs,
                        int64_t a_nanos, int32_t m_tag, int64_t m_secs, int64_t m_nanos) {
    (void)len;
    struct timespec times[2] = { time_of(a_tag, a_secs, a_nanos), time_of(m_tag, m_secs, m_nanos) };
    return answer(utimensat(AT_FDCWD, path, times, follow ? 0 : AT_SYMLINK_NOFOLLOW));
}

int64_t omb_vfs_futimens(int32_t fd, int32_t a_tag, int64_t a_secs, int64_t a_nanos, int32_t m_tag,
                         int64_t m_secs, int64_t m_nanos) {
    struct timespec times[2] = { time_of(a_tag, a_secs, a_nanos), time_of(m_tag, m_secs, m_nanos) };
    return answer(futimens(fd, times));
}

// `effective` judges by the effective ids, as opening the file would.
int64_t omb_vfs_access(const char *path, size_t len, int32_t mode, int32_t effective) {
    (void)len;
    return answer(faccessat(AT_FDCWD, path, mode, effective ? AT_EACCESS : 0));
}

int64_t omb_vfs_mkfifo(const char *path, size_t len, uint32_t mode) {
    (void)len;
    return answer(mkfifo(path, (mode_t)mode));
}

int64_t omb_vfs_mknod(const char *path, size_t len, uint32_t mode, uint64_t dev) {
    (void)len;
    return answer(mknod(path, (mode_t)mode, (dev_t)dev));
}

int64_t omb_vfs_symlink(const char *target, size_t target_len, const char *link, size_t len) {
    (void)target_len, (void)len;
    return answer(symlink(target, link));
}

int64_t omb_vfs_readlink(const char *path, size_t len, char *out, size_t n) {
    (void)len;
    return answer(readlink(path, out, n));
}

int64_t omb_vfs_realpath(const char *path, size_t len, char *out, size_t n) {
    (void)len;
    char *real = realpath(path, NULL);
    if (!real) return -errno;
    size_t used = strlen(real);
    if (used <= n) memcpy(out, real, used);
    free(real);
    return (int64_t)used;
}

int64_t omb_vfs_getcwd(char *out, size_t n) {
    return getcwd(out, n) ? (int64_t)strlen(out) : -errno;
}

// type, bsize, frsize, blocks, bfree, bavail, files, ffree, fsid, namelen
static int64_t statfs_words(const struct statfs *st, int64_t *out, size_t n) {
    if (n < 10) return -EINVAL;
#if defined(__linux__)
    uint32_t fsid[2];
    memcpy(fsid, &st->f_fsid, sizeof fsid);
    int64_t words[10] = {
        st->f_type, st->f_bsize, st->f_frsize, (int64_t)st->f_blocks, (int64_t)st->f_bfree,
        (int64_t)st->f_bavail, (int64_t)st->f_files, (int64_t)st->f_ffree,
        (int64_t)((uint64_t)fsid[0] | (uint64_t)fsid[1] << 32), st->f_namelen,
    };
#else
    uint32_t fsid[2];
    memcpy(fsid, &st->f_fsid, sizeof fsid);
    int64_t words[10] = {
        st->f_type, st->f_bsize, st->f_bsize, (int64_t)st->f_blocks, (int64_t)st->f_bfree,
        (int64_t)st->f_bavail, (int64_t)st->f_files, (int64_t)st->f_ffree,
        (int64_t)((uint64_t)fsid[0] | (uint64_t)fsid[1] << 32), NAME_MAX,
    };
#endif
    memcpy(out, words, sizeof words);
    return 0;
}

int64_t omb_vfs_statfs(const char *path, size_t len, int64_t *out, size_t n) {
    (void)len;
    struct statfs st;
    return statfs(path, &st) != 0 ? -errno : statfs_words(&st, out, n);
}

int64_t omb_vfs_fstatfs(int32_t fd, int64_t *out, size_t n) {
    struct statfs st;
    return fstatfs(fd, &st) != 0 ? -errno : statfs_words(&st, out, n);
}

int64_t omb_vfs_fs_type_name(const char *path, size_t len, char *out, size_t n) {
    (void)len;
#if defined(__APPLE__)
    struct statfs st;
    if (statfs(path, &st) != 0) return -errno;
    size_t used = strnlen(st.f_fstypename, sizeof st.f_fstypename);
    if (used > n) used = n;
    memcpy(out, st.f_fstypename, used);
    return (int64_t)used;
#else
    (void)out, (void)n;
    return -ENOSYS;
#endif
}

int64_t omb_vfs_fs_type_name_fd(int32_t fd, char *out, size_t n) {
#if defined(__APPLE__)
    struct statfs st;
    if (fstatfs(fd, &st) != 0) return -errno;
    size_t used = strnlen(st.f_fstypename, sizeof st.f_fstypename);
    if (used > n) used = n;
    memcpy(out, st.f_fstypename, used);
    return (int64_t)used;
#else
    (void)fd, (void)out, (void)n;
    return -ENOSYS;
#endif
}

// Answers the size the attribute or list has now; it is in `out` when it fits.
int64_t omb_vfs_listxattr(const char *path, size_t len, int32_t follow, char *out, size_t n) {
    (void)len;
#if defined(__linux__)
    return answer(follow ? listxattr(path, out, n) : llistxattr(path, out, n));
#else
    return answer(listxattr(path, out, n, follow ? 0 : XATTR_NOFOLLOW));
#endif
}

int64_t omb_vfs_getxattr(const char *path, size_t len, const char *name, size_t name_len,
                         int32_t follow, char *out, size_t n) {
    (void)len, (void)name_len;
#if defined(__linux__)
    return answer(follow ? getxattr(path, name, out, n) : lgetxattr(path, name, out, n));
#else
    return answer(getxattr(path, name, out, n, 0, follow ? 0 : XATTR_NOFOLLOW));
#endif
}

int64_t omb_vfs_setxattr(const char *path, size_t len, const char *name, size_t name_len,
                         const char *value, size_t n, int32_t follow) {
    (void)len, (void)name_len;
#if defined(__linux__)
    return answer(follow ? setxattr(path, name, value, n, 0) : lsetxattr(path, name, value, n, 0));
#else
    return answer(setxattr(path, name, value, n, 0, follow ? 0 : XATTR_NOFOLLOW));
#endif
}

int64_t omb_vfs_removexattr(const char *path, size_t len, const char *name, size_t name_len,
                            int32_t follow) {
    (void)len, (void)name_len;
#if defined(__linux__)
    return answer(follow ? removexattr(path, name) : lremovexattr(path, name));
#else
    return answer(removexattr(path, name, follow ? 0 : XATTR_NOFOLLOW));
#endif
}

// Whether another process holds a conflicting write lock (`F_GETLK`).
int64_t omb_vfs_is_locked(int32_t fd) {
    struct flock lock = { .l_type = F_WRLCK, .l_whence = SEEK_SET };
    if (fcntl(fd, F_GETLK, &lock) != 0) return -errno;
    return lock.l_type != F_UNLCK;
}

int64_t omb_vfs_flags(int32_t fd) { return answer(fcntl(fd, F_GETFL)); }

int64_t omb_vfs_ftruncate(int32_t fd, int64_t size) { return answer(ftruncate(fd, size)); }

int64_t omb_vfs_dup(int32_t fd) { return answer(fcntl(fd, F_DUPFD_CLOEXEC, 3)); }

// 1 when a read of `fd` would not block. It does not wait.
int64_t omb_vfs_readable(int32_t fd) {
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int ready = poll(&p, 1, 0);
    return ready < 0 ? -errno : ready > 0;
}

// Directory listing: the handle is a `DIR *`.
int64_t omb_vfs_opendir(const char *path, size_t len) {
    (void)len;
    DIR *dir = opendir(path);
    return dir ? (int64_t)(intptr_t)dir : -errno;
}

// The next name's length with its `S_IFMT` bits in `kind` (0 when the directory does not say),
// or 0 at the end.
int64_t omb_vfs_readdir(int64_t handle, char *name, size_t n, uint32_t *kind) {
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir((DIR *)(intptr_t)handle);
        if (!entry) return -errno;
        const char *text = entry->d_name;
        if (!strcmp(text, ".") || !strcmp(text, "..")) continue;
        size_t used = strlen(text);
        if (used > n) return -ENAMETOOLONG;
        memcpy(name, text, used);
        *kind = DTTOIF(entry->d_type);
        return (int64_t)used;
    }
}

int64_t omb_vfs_closedir(int64_t handle) { return answer(closedir((DIR *)(intptr_t)handle)); }

// `std::fs::remove_dir_all` below an open directory: entries that vanish meanwhile are fine, and
// no symbolic link is followed.
static int remove_below(int parent, const char *name) {
    int fd = openat(parent, name, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_DIRECTORY);
    if (fd < 0) return -1;
    DIR *dir = fdopendir(fd);
    if (!dir) {
        int code = errno;
        close(fd);
        errno = code;
        return -1;
    }
    int failed = 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(dir);
        if (!entry) {
            failed = errno;
            break;
        }
        const char *child = entry->d_name;
        if (!strcmp(child, ".") || !strcmp(child, "..")) continue;
        int is_dir = entry->d_type == DT_DIR;
        if (!is_dir && unlinkat(dirfd(dir), child, 0) != 0 && errno != ENOENT) {
            if (entry->d_type == DT_UNKNOWN && (errno == EISDIR || errno == EPERM)) {
                is_dir = 1;
            } else {
                failed = errno;
                break;
            }
        }
        if (is_dir && remove_below(dirfd(dir), child) != 0 && errno != ENOENT) {
            failed = errno;
            break;
        }
    }
    closedir(dir);
    if (failed) {
        errno = failed;
        return -1;
    }
    return unlinkat(parent, name, AT_REMOVEDIR);
}

int64_t omb_vfs_remove_tree(const char *path, size_t len) {
    (void)len;
    struct stat st;
    if (lstat(path, &st) != 0) return -errno;
    if (S_ISLNK(st.st_mode)) return answer(unlink(path));
    return answer(remove_below(AT_FDCWD, path));
}

// Copies what is left of `from` to `to`; answers the byte count.
int64_t omb_vfs_copy(int32_t from, int32_t to) {
    int64_t copied = 0;
#if defined(__linux__)
    int in_kernel = 1;
#endif
    char buf[65536];
    for (;;) {
#if defined(__linux__)
        if (in_kernel) {
            ssize_t n = copy_file_range(from, NULL, to, NULL, 0x40000000, 0);
            if (n > 0) {
                copied += n;
                continue;
            }
            // Pseudo-files answer 0 although a read has data; other refusals mean "not here".
            if (n == 0 && copied > 0) return copied;
            if (n < 0 && errno == EINTR) continue;
            if (n < 0 && copied > 0) return -errno;
            in_kernel = 0;
        }
#endif
        ssize_t got = read(from, buf, sizeof buf);
        if (got < 0 && errno == EINTR) continue;
        if (got <= 0) return got < 0 ? -errno : copied;
        for (ssize_t done = 0; done < got;) {
            ssize_t n = write(to, buf + done, (size_t)(got - done));
            if (n < 0 && errno == EINTR) continue;
            if (n < 0) return -errno;
            done += n;
        }
        copied += got;
    }
}

// An `open` running on a detached helper thread, so its caller can stop waiting for a FIFO's
// other end. The caller and the helper each hold the record; the last one frees it. A result
// nobody takes is closed.
struct opening {
    pthread_mutex_t lock;
    int holders;
    int done;
    int result; // descriptor, or -errno
    int flags;
    mode_t mode;
    char path[];
};

static void opening_release(struct opening *o) {
    pthread_mutex_lock(&o->lock);
    int left = --o->holders;
    pthread_mutex_unlock(&o->lock);
    if (left) return;
    if (o->done && o->result >= 0) close(o->result);
    pthread_mutex_destroy(&o->lock);
    free(o);
}

static void *opening_run(void *arg) {
    struct opening *o = arg;
    int fd;
    do {
        fd = open(o->path, o->flags | O_CLOEXEC, o->mode);
    } while (fd < 0 && errno == EINTR);
    int result = fd < 0 ? -errno : fd;
    pthread_mutex_lock(&o->lock);
    if (o->holders == 1 && result >= 0) {
        // The caller gave up: this end closes before anything else can meet it.
        close(result);
        result = -ECANCELED;
    }
    o->result = result;
    o->done = 1;
    pthread_mutex_unlock(&o->lock);
    opening_release(o);
    return NULL;
}

int64_t omb_vfs_open_start(const char *path, size_t len, int32_t flags, uint32_t mode) {
    struct opening *o = malloc(sizeof *o + len + 1);
    if (!o) return -ENOMEM;
    pthread_mutex_init(&o->lock, NULL);
    o->holders = 2;
    o->done = 0;
    o->result = -ECANCELED;
    o->flags = flags;
    o->mode = (mode_t)mode;
    memcpy(o->path, path, len);
    o->path[len] = 0;

    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&attr, 256 * 1024);
    // The process's signals are not this thread's to handle.
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, &old);
    pthread_t thread;
    int code = pthread_create(&thread, &attr, opening_run, o);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (code) {
        o->holders = 1;
        opening_release(o);
        return -code;
    }
    return (int64_t)(intptr_t)o;
}

// 1 when the open has ended, its result (descriptor or -errno) in `result` for the caller to own; 0 while it still waits.
int64_t omb_vfs_open_ended(int64_t handle, int32_t *result) {
    struct opening *o = (struct opening *)(intptr_t)handle;
    pthread_mutex_lock(&o->lock);
    int done = o->done;
    if (done) {
        *result = o->result;
        o->result = -ECANCELED;
    }
    pthread_mutex_unlock(&o->lock);
    return done;
}

void omb_vfs_open_end(int64_t handle) { opening_release((struct opening *)(intptr_t)handle); }

// What belongs to this process below /proc. A shell inside of it stands for a process of its own,
// so its scripts must not get the descriptors, variables or memory of the program around it.

enum { PROC_MAGIC = 0x9fa0, MAX_LINKS = 40 };
enum { NOBODYS = 0, OWN_DESCRIPTOR = 1, OWN_OTHER = 2 };
// Not an errno: `environ` of this process was opened.
enum { OWN_ENVIRONMENT = 1 << 20 };

#if defined(__linux__)
// Fails with ELOOP where the way goes through a link of /proc that is no text but the thing itself:
// `fd/N`, `cwd`, `exe`.
static int open_no_magic(int dir, const char *path, uint64_t flags, uint64_t mode) {
    int makes = (flags & O_CREAT) != 0 || (flags & O_TMPFILE) == O_TMPFILE;
    struct open_how how = { .flags = flags | O_CLOEXEC, .mode = makes ? mode & 07777 : 0, .resolve = RESOLVE_NO_MAGICLINKS };
    return (int)syscall(SYS_openat2, dir, path, &how, sizeof how);
}

static int on_proc(int fd) {
    struct statfs st;
    return fstatfs(fd, &st) == 0 && st.f_type == PROC_MAGIC;
}

// The path of `fd` when it is below the directory of this process, or of one of its threads, in /proc.
static int own_proc_path(int fd, char *out, size_t room) {
    char link[64], *end;
    snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
    ssize_t n = readlink(link, out, room - 1);
    if (n <= 0) return 0;
    out[n] = 0;
    if (strncmp(out, "/proc/", 6) != 0) return 0;
    long pid = strtol(out + 6, &end, 10);
    if (end == out + 6 || (*end != 0 && *end != '/')) return 0;
    if (pid == getpid()) return 1;
    snprintf(link, sizeof link, "/proc/self/task/%ld", pid);
    return access(link, F_OK) == 0;
}

static const char *last_name(const char *path) {
    const char *slash = strrchr(path, '/');
    return slash ? slash + 1 : path;
}

// Whether the link `name` in directory `dir` of /proc is one that `open_no_magic` refuses.
static int is_magic(int dir, const char *name) {
    int fd = open_no_magic(dir, name, O_PATH, 0);
    if (fd >= 0) {
        close(fd);
        return 0;
    }
    return errno == ELOOP || errno == ENOSYS;
}
#endif

// Follows `path` and answers whether it passes through a link to something of this process: NOBODYS,
// OWN_DESCRIPTOR with the number in `number`, or OWN_OTHER. A path that leads nowhere is nobody's.
int64_t omb_vfs_whose(const char *path, size_t len, int32_t *number) {
#if !defined(__linux__)
    (void)path, (void)len, (void)number;
    return NOBODYS;
#else
    char todo[2 * PATH_MAX], at[PATH_MAX];
    if (len >= PATH_MAX) return NOBODYS;
    memcpy(todo, path, len);
    todo[len] = 0;
    int answer = NOBODYS, links = 0;
    int dir = open(todo[0] == '/' ? "/" : ".", O_PATH | O_CLOEXEC);
    while (dir >= 0) {
        char *name = todo + strspn(todo, "/");
        if (*name == 0) break;
        size_t n = strcspn(name, "/");
        if (n > NAME_MAX) break;
        char one[NAME_MAX + 1];
        memcpy(one, name, n);
        one[n] = 0;
        memmove(todo, name + n, strlen(name + n) + 1);
        int next = openat(dir, one, O_PATH | O_NOFOLLOW | O_CLOEXEC);
        struct stat st;
        if (next < 0) break;
        if (fstat(next, &st) != 0) {
            close(next);
            break;
        }
        if (S_ISLNK(st.st_mode)) {
            if (++links > MAX_LINKS) {
                close(next);
                break;
            }
            if (on_proc(next) && is_magic(dir, one)) {
                close(next);
                if (own_proc_path(dir, at, sizeof at)) {
                    const char *kind = last_name(at);
                    int last = todo[strspn(todo, "/")] == 0;
                    if (strcmp(kind, "fd") == 0 && last) {
                        *number = (int32_t)strtol(one, NULL, 10);
                        answer = OWN_DESCRIPTOR;
                        break;
                    }
                    if (strcmp(kind, "fd") == 0 || strcmp(kind, "map_files") == 0 || strcmp(one, "cwd") == 0) {
                        answer = OWN_OTHER;
                        break;
                    }
                }
                // Of another process, or `exe`, `root` and `ns/*`, which show nothing.
                next = openat(dir, one, O_PATH | O_CLOEXEC);
                if (next < 0) break;
            } else {
                char target[PATH_MAX];
                ssize_t size = readlinkat(next, "", target, sizeof target - 1);
                close(next);
                size_t rest = strlen(todo);
                if (size <= 0 || (size_t)size + rest >= sizeof todo) break;
                memmove(todo + size, todo, rest + 1);
                memcpy(todo, target, (size_t)size);
                if (todo[0] != '/') continue;
                next = open("/", O_PATH | O_CLOEXEC);
                if (next < 0) break;
            }
        }
        close(dir);
        dir = next;
    }
    if (dir >= 0) close(dir);
    return answer;
#endif
}

// Opens `path` for a shell inside of this process. ELOOP: `omb_vfs_whose` tells which descriptor it
// names. OWN_ENVIRONMENT: the caller gives the shell's own. Other files of this process below /proc
// open for reading only, but `mem` never; without `console` neither does /dev/tty.
int64_t omb_vfs_open_apart(const char *path, size_t len, int32_t flags, uint32_t mode, int32_t console) {
#if defined(__linux__)
    int fd = open_no_magic(AT_FDCWD, path, (uint32_t)flags, mode);
    if (fd < 0 && (errno == ELOOP || errno == ENOSYS)) {
        int32_t number;
        int64_t whose = omb_vfs_whose(path, len, &number);
        if (whose == OWN_DESCRIPTOR) return -ELOOP;
        if (whose == OWN_OTHER) return -EACCES;
        // A link of another process, or one too many; or a system without `openat2`.
        fd = open(path, flags | O_CLOEXEC, mode);
    }
    if (fd < 0) return -errno;
    struct stat st;
    if (fstat(fd, &st) != 0) return fd;
    int error = 0;
    char at[PATH_MAX];
    if (S_ISCHR(st.st_mode)) {
        if (!console && st.st_rdev == makedev(5, 0)) error = ENXIO;
    } else if (S_ISREG(st.st_mode) && major(st.st_dev) == 0 && on_proc(fd) && own_proc_path(fd, at, sizeof at)) {
        if (strcmp(last_name(at), "environ") == 0) {
            close(fd);
            return OWN_ENVIRONMENT;
        }
        if ((flags & O_ACCMODE) != O_RDONLY || strcmp(last_name(at), "mem") == 0) error = EACCES;
    }
    if (error == 0) return fd;
    close(fd);
    return -error;
#else
    (void)len;
    int fd = open(path, flags | O_CLOEXEC, (mode_t)mode);
    if (fd < 0) return -errno;
    struct stat st;
    if (fstat(fd, &st) != 0) return fd;
    int error = 0;
    if (S_ISCHR(st.st_mode)) {
        if (!console && major(st.st_rdev) == 2 && minor(st.st_rdev) == 0) error = ENXIO;
    }
    if (error == 0) return fd;
    close(fd);
    return -error;
#endif
}

// An unnamed file in memory with `data` in it, at its beginning.
int64_t omb_vfs_text_file(const uint8_t *data, size_t len) {
#if defined(__linux__)
    int fd = memfd_create("environ", MFD_CLOEXEC);
#else
    const char *dir = getenv("TMPDIR");
    if (!dir || !*dir) dir = "/tmp";
    char name[PATH_MAX];
    int written = snprintf(name, sizeof name, "%s/omb-vfs-XXXXXX", dir);
    if (written < 0 || (size_t)written >= sizeof name) return -ENAMETOOLONG;
    int fd = mkstemp(name);
    if (fd >= 0) unlink(name);
#endif
    if (fd < 0) return -errno;
    size_t done = 0;
    while (done < len) {
        ssize_t n = write(fd, data + done, len - done);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) {
            int error = n < 0 ? errno : EIO;
            close(fd);
            return -error;
        }
        done += (size_t)n;
    }
    if (lseek(fd, 0, SEEK_SET) != 0) {
        int error = errno;
        close(fd);
        return -error;
    }
    return fd;
}
