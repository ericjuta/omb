// The host calls `omb_vfs` needs that Blood's std does not offer: complete `statx` records, raw
// directory entries, extended attributes, access checks, modes and owners, device nodes, `statfs`,
// record-lock queries, `realpath`, descriptor-relative tree removal, and an `open` of a FIFO that
// a caller can stop waiting for, and opens for a shell inside of this process. Every path is NUL-terminated by the caller. Every call answers a
// result `>= 0`, or `-errno`.
#if defined(__linux__)
#define _GNU_SOURCE
#elif defined(__APPLE__)
#define _DARWIN_UNLIMITED_SELECT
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
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/select.h>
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

/* Each record has an LE fsid, a remote flag and four NUL-terminated fields. */
int64_t omb_vfs_mounts(uint8_t *out, size_t cap) {
#if defined(__APPLE__)
    int count = getfsstat(NULL, 0, MNT_NOWAIT);
    if (count < 0) return -errno;
    struct statfs *mounts = NULL;
    int got;
    for (;;) {
        if (count < 0 || (size_t)count + 16 > (size_t)INT_MAX / sizeof(*mounts)) return -EOVERFLOW;
        size_t slots = (size_t)count + 16;
        mounts = malloc(slots * sizeof(*mounts));
        if (!mounts) return -ENOMEM;
        got = getfsstat(mounts, (int)(slots * sizeof(*mounts)), MNT_NOWAIT);
        if (got < 0) { int e = errno; free(mounts); return -e; }
        if ((size_t)got < slots) break;
        free(mounts);
        mounts = NULL;
        count = got;
    }
    size_t used = 0;
    for (int i = 0; i < got; i++) {
        const struct statfs *m = &mounts[i];
        char options[64];
        int n = snprintf(options, sizeof options, "%s%s%s%s%s",
            m->f_flags & MNT_RDONLY ? "ro" : "rw", m->f_flags & MNT_NOSUID ? ",nosuid" : "",
            m->f_flags & MNT_NODEV ? ",nodev" : "", m->f_flags & MNT_NOEXEC ? ",noexec" : "",
            m->f_flags & MNT_NOATIME ? ",noatime" : "");
        if (n < 0 || (size_t)n >= sizeof options) { free(mounts); return -EOVERFLOW; }
        const char *fields[] = { m->f_mntfromname, m->f_fstypename, m->f_mntonname, options };
        size_t lengths[] = { strnlen(fields[0], sizeof m->f_mntfromname),
            strnlen(fields[1], sizeof m->f_fstypename), strnlen(fields[2], sizeof m->f_mntonname), (size_t)n };
        if (lengths[0] == sizeof m->f_mntfromname || lengths[1] == sizeof m->f_fstypename ||
            lengths[2] == sizeof m->f_mntonname) { free(mounts); return -EIO; }
        size_t record = 9;
        for (size_t j = 0; j < 4; j++) record += lengths[j] + 1;
        if (record > (size_t)INT64_MAX - used) { free(mounts); return -EOVERFLOW; }
        if (used <= cap && record <= cap - used) {
            uint64_t dev = (uint64_t)(int64_t)m->f_fsid.val[0];
            for (size_t j = 0; j < 8; j++) out[used + j] = (uint8_t)(dev >> (j * 8));
            out[used + 8] = !(m->f_flags & MNT_LOCAL);
            size_t at = used + 9;
            for (size_t j = 0; j < 4; j++) {
                memcpy(out + at, fields[j], lengths[j] + 1);
                at += lengths[j] + 1;
            }
        }
        used += record;
    }
    free(mounts);
    return (int64_t)used;
#else
    (void)out; (void)cap;
    return -ENOTSUP;
#endif
}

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

#if defined(__APPLE__)
// `mknod` makes no sockets on macOS. One that was bound stays as a node when it is closed. The mask of
// this process shows in the mode that `bind` gives.
static int64_t make_socket(const char *path, mode_t mode) {
    struct sockaddr_un address = { .sun_family = AF_UNIX };
    size_t n = strlen(path);
    if (n >= sizeof address.sun_path) return -ENAMETOOLONG;
    memcpy(address.sun_path, path, n + 1);
    address.sun_len = (uint8_t)SUN_LEN(&address);
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) return -errno;
    int error = fcntl(fd, F_SETFD, FD_CLOEXEC) < 0 ? errno : 0;
    if (!error && bind(fd, (struct sockaddr *)&address, address.sun_len) < 0) error = errno == EADDRINUSE ? EEXIST : errno;
    else if (!error) {
        struct stat st;
        if (lstat(path, &st) < 0 || fchmodat(AT_FDCWD, path, mode & st.st_mode & 07777, AT_SYMLINK_NOFOLLOW) < 0) {
            error = errno;
            unlink(path);
        }
    }
    close(fd);
    return -error;
}
#endif

int64_t omb_vfs_mknod(const char *path, size_t len, uint32_t mode, uint64_t dev) {
    (void)len;
#if defined(__APPLE__)
    if (S_ISSOCK(mode)) return make_socket(path, (mode_t)mode & 07777);
#endif
    return answer(mknod(path, (mode_t)mode, (dev_t)dev));
}

int64_t omb_vfs_link(const char *original, size_t original_len, const char *link, size_t len) {
    (void)original_len, (void)len;
    return answer(linkat(AT_FDCWD, original, AT_FDCWD, link, 0));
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
        st->f_type, st->f_bsize, st->f_iosize, (int64_t)st->f_blocks, (int64_t)st->f_bfree,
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
    (void)path, (void)out, (void)n;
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
#if defined(__APPLE__)
    // A FIFO can have reached EOF without a poll event. select uses one bit per fd.
    if (ready == 0 && fd >= 0) {
        if (fd == INT_MAX) return -EBADF;
        fd_set small;
        size_t sets = (size_t)fd / FD_SETSIZE + 1;
        fd_set *readers = sets == 1 ? &small : calloc(sets, sizeof *readers);
        if (!readers) return -ENOMEM;
        if (sets == 1) FD_ZERO(readers);
        FD_SET(fd % FD_SETSIZE, &readers[sets - 1]);
        struct timeval now = { 0, 0 };
        int64_t result = answer(select(fd + 1, readers, NULL, NULL, &now));
        if (readers != &small) free(readers);
        return result;
    }
#endif
    return ready < 0 ? -errno : ready > 0;
}

// Directory listing: the handle is a `DIR *`.
/* fdopendir takes ownership. The caller keeps fd for relative opens. */
int64_t omb_vfs_dir_open(int fd) {
    int copy = fcntl(fd, F_DUPFD_CLOEXEC, 0);
    if (copy == -1) return -errno;
    DIR *dir = fdopendir(copy);
    if (!dir) {
        int error = errno;
        close(copy);
        return -error;
    }
    return (intptr_t)dir;
}

/* Pack names together. Each five-word record gives the end of its name,
 * type bits and, for a full listing, size and mtime (seconds, nanoseconds).
 * Leave room for a whole name before advancing the stream. */
int64_t omb_vfs_dir_next(int64_t handle, int32_t full, uint8_t *names, size_t cap,
                         int64_t *fields, size_t count) {
    DIR *dir = (DIR *)(intptr_t)handle;
    const size_t room = sizeof(((struct dirent *)0)->d_name);
    if (count < 5 || cap < room) return -EINVAL;
    size_t used = 0, entries = 0;
    while (count >= 5 && cap - used >= room) {
        errno = 0;
        struct dirent *d = readdir(dir);
        if (!d) return errno ? -errno : (int64_t)entries;
        if (!d->d_ino || !strcmp(d->d_name, ".") || !strcmp(d->d_name, "..")) continue;
        mode_t mode = DTTOIF(d->d_type);
        if (full || d->d_type == DT_UNKNOWN) {
            struct stat st;
            /* Like the getdents64 walker, skip vanished entries and never follow links. */
            if (fstatat(dirfd(dir), d->d_name, &st, AT_SYMLINK_NOFOLLOW) < 0) continue;
            mode = st.st_mode & S_IFMT;
            if (full) {
                fields[2] = st.st_size;
#ifdef __APPLE__
                fields[3] = st.st_mtimespec.tv_sec;
                fields[4] = st.st_mtimespec.tv_nsec;
#else
                fields[3] = st.st_mtim.tv_sec;
                fields[4] = st.st_mtim.tv_nsec;
#endif
            }
        }
        if (mode != S_IFREG && mode != S_IFDIR && mode != S_IFLNK) continue;
        size_t len = strlen(d->d_name);
        if (len > cap - used) return -ENAMETOOLONG;
        memcpy(names + used, d->d_name, len);
        used += len;
        fields[0] = (int64_t)used;
        fields[1] = mode;
        fields += 5;
        count -= 5;
        entries++;
    }
    return (int64_t)entries;
}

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
#if defined(__APPLE__)
            if (n == 0) return -EIO;
#endif
            done += n;
        }
        copied += got;
    }
}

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

// An `open` running on a detached helper thread, so its caller can stop waiting for a FIFO's
// other end. A caller that gives up interrupts it. The caller and the helper each hold the record; the last one frees it. A result
// nobody takes is closed.
struct opening {
    pthread_mutex_t lock;
    int holders;
    int done;
    int given_up;
    pthread_t thread; // there while `done` is not set
    int result; // descriptor, or -errno
    int flags;
    mode_t mode;
    int console; // -1 for an ordinary open, otherwise the shell's console setting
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

int64_t omb_vfs_open_apart(const char *, size_t, int32_t, uint32_t, int32_t);

static void *opening_run(void *arg) {
    struct opening *o = arg;
    int result, given_up;
    let_interrupt_in();
    do {
        if (o->console >= 0) {
            result = (int)omb_vfs_open_apart(o->path, strlen(o->path), o->flags, o->mode, o->console);
        } else {
            result = (int)answer(open(o->path, o->flags | O_CLOEXEC, o->mode));
        }
        pthread_mutex_lock(&o->lock);
        given_up = o->given_up;
        pthread_mutex_unlock(&o->lock);
    } while (result == -EINTR && !given_up);
    pthread_mutex_lock(&o->lock);
    if (o->given_up && result >= 0) {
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

static int64_t start_open(const char *path, size_t len, int32_t flags, uint32_t mode, int console) {
    struct opening *o = malloc(sizeof *o + len + 1);
    if (!o) return -ENOMEM;
    pthread_mutex_init(&o->lock, NULL);
    o->holders = 2;
    o->done = 0;
    o->given_up = 0;
    o->result = -ECANCELED;
    o->flags = flags;
    o->mode = (mode_t)mode;
    o->console = console;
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
    pthread_once(&interrupt_once, catch_interrupt);
    int code = pthread_create(&o->thread, &attr, opening_run, o);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (code) {
        o->holders = 1;
        opening_release(o);
        return -code;
    }
    return (int64_t)(intptr_t)o;
}

int64_t omb_vfs_open_start(const char *path, size_t len, int32_t flags, uint32_t mode) {
    return start_open(path, len, flags, mode, -1);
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

// An open that still waits is interrupted first. So this process no longer counts as an end of the FIFO, and others that
// wait there notice nothing.
void omb_vfs_open_end(int64_t handle) {
    struct opening *o = (struct opening *)(intptr_t)handle;
    for (int tries = 0; tries < INTERRUPT_TRIES; tries++) {
        pthread_mutex_lock(&o->lock);
        int done = o->done;
        if (!done) {
            o->given_up = 1;
            pthread_kill(o->thread, INTERRUPT);
        }
        pthread_mutex_unlock(&o->lock);
        if (done) break;
        interrupt_pause(tries);
    }
    opening_release(o);
}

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

// The number that `name` is as the name of a descriptor, or -1. The kernel takes no zero in front.
static int32_t descriptor_name(const char *name) {
    if (*name == 0 || (name[0] == '0' && name[1] != 0)) return -1;
    int64_t number = 0;
    for (; *name; name++) {
        if (*name < '0' || *name > '9') return -1;
        number = number * 10 + (*name - '0');
        if (number > INT_MAX) return -1;
    }
    return (int32_t)number;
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
#elif defined(__APPLE__)
// devfs answers stat of a descriptor with attributes of the open file, even for
// a directory. Recognise the parent instead, including when reached by another name.
static int fd_child(const char *name, size_t n, const char *rest, int32_t *number) {
    uint32_t fd = 0;
    for (size_t i = 0; i < n; i++) {
        if (name[i] < '0' || name[i] > '9') return -ENOENT;
        fd = fd * 10 + (name[i] - '0');
    }
    if (*rest) return rest[strspn(rest, "/")] ? -ENOENT : -ENOTDIR;
    if (fd > INT_MAX) return -EBADF;
    *number = (int32_t)fd;
    return OWN_DESCRIPTOR;
}

// Keep the directory spelling, including .., for the kernel to interpret across
// mounts and firmlinks. Each link replaces its own name before the next lookup.
static int walk_apart(const char *path, size_t len, int flags, int console,
                      char resolved[PATH_MAX], int32_t *number) {
    if (len == 0) return -ENOENT;
    if (len >= PATH_MAX) return -ENAMETOOLONG;
    struct stat fds, parent;
    if (stat("/dev/fd", &fds) < 0) return -errno;
    if (*path == '/') strcpy(resolved, "/");
    else if (!getcwd(resolved, PATH_MAX)) return -errno;
    if (stat(resolved, &parent) < 0) return -errno;
    char todo[PATH_MAX];
    memcpy(todo, path, len);
    todo[len] = 0;
    int links = 0;
    for (;;) {
        const char *name = todo + strspn(todo, "/");
        if (!*name) return NOBODYS;
        size_t n = strcspn(name, "/");
        int dot = (n == 1 && name[0] == '.') || (n == 2 && !memcmp(name, "..", 2));
        if (!dot && parent.st_dev == fds.st_dev && parent.st_ino == fds.st_ino)
            return fd_child(name, n, name + n, number);

        size_t base = strlen(resolved);
        // /.vol/device/inode is one lookup. The device alone need not exist.
        int by_id = base == 1 && n == 4 && !memcmp(name, ".vol", 4) && name[n];
        if (by_id) {
            for (int i = 0; i < 2 && name[n]; i++) {
                n += strspn(name + n, "/");
                n += strcspn(name + n, "/");
            }
        }
        const char *rest = name + n;
        size_t at = base + (base > 1);
        if (at + n >= PATH_MAX) return -ENAMETOOLONG;
        if (base > 1) resolved[base] = '/';
        memcpy(resolved + at, name, n);
        resolved[at + n] = 0;
        struct stat st;
        if (lstat(resolved, &st) < 0) {
            if (errno == ENOENT && !*rest && !by_id && (flags & O_CREAT)) return NOBODYS;
            return -errno;
        }
        // A lookup by object id can skip the descriptor directory altogether.
        if (by_id && st.st_dev == fds.st_dev) return -EACCES;
        if (S_ISLNK(st.st_mode)) {
            if (!*rest && (flags & O_CREAT) && (flags & O_EXCL)) return -EEXIST;
            if ((!*rest && (flags & O_NOFOLLOW)) || (flags & O_NOFOLLOW_ANY) || ++links > MAX_LINKS)
                return -ELOOP;
            char target[PATH_MAX];
            ssize_t size = readlink(resolved, target, sizeof target);
            if (size < 0) return -errno;
            if (size == 0) return -ENOENT;
            size_t left = strlen(rest);
            if ((size_t)size + left >= sizeof todo) return -ENAMETOOLONG;
            memmove(todo + size, rest, left + 1);
            memcpy(todo, target, (size_t)size);
            resolved[base] = 0;
            if (*target == '/') {
                strcpy(resolved, "/");
                if (stat(resolved, &parent) < 0) return -errno;
            }
            continue;
        }
        if (!*rest) {
            if (!console && S_ISCHR(st.st_mode) && st.st_rdev == makedev(2, 0)) return -ENXIO;
            return NOBODYS;
        }
        if (!S_ISDIR(st.st_mode)) return -ENOTDIR;
        parent = st;
        memmove(todo, rest, strlen(rest) + 1);
    }
}
#endif

// Test the directory that readdir will use. A spelling check before opendir can
// miss aliases, and even a correct lookup can be stale by the time we list it.
int64_t omb_vfs_descriptor_dir(int64_t handle) {
    int fd = dirfd((DIR *)(intptr_t)handle);
    if (fd < 0) return -errno;
#if defined(__linux__)
    struct statfs fs;
    if (fstatfs(fd, &fs) < 0) return -errno;
    if (fs.f_type != PROC_MAGIC) return 0;
    char path[PATH_MAX] = {0};
    int own = own_proc_path(fd, path, sizeof path);
    if (!*path) return -EACCES;
    return own && strcmp(last_name(path), "fd") == 0;
#elif defined(__APPLE__)
    struct stat st, descriptors;
    if (fstat(fd, &st) < 0 || stat("/dev/fd", &descriptors) < 0) return -errno;
    return st.st_dev == descriptors.st_dev && st.st_ino == descriptors.st_ino;
#endif
}

// Follows `path` and answers whether it passes through a link to something of this process: NOBODYS,
// OWN_DESCRIPTOR with the number in `number`, or OWN_OTHER. A path that leads nowhere is nobody's.
int64_t omb_vfs_whose(const char *path, size_t len, int32_t *number) {
#if defined(__APPLE__)
    char resolved[PATH_MAX];
    int whose = walk_apart(path, len, 0, 1, resolved, number);
    return whose < 0 ? NOBODYS : whose;
#else
    // Mostly the way leads through nothing of the kind, and the kernel says so at once.
    int plain = open_no_magic(AT_FDCWD, path, O_PATH, 0);
    if (plain >= 0) close(plain);
    if (plain >= 0 || (errno != ELOOP && errno != ENOSYS && errno != ENOENT)) return NOBODYS;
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
        // The shell has descriptors that this process has not, and a number that is free here can be taken at any moment. So the
        // name decides, and not whether it is there.
        int32_t fd = descriptor_name(one);
        if (fd >= 0 && on_proc(dir) && own_proc_path(dir, at, sizeof at) && strcmp(last_name(at), "fd") == 0) {
            answer = todo[strspn(todo, "/")] == 0 ? OWN_DESCRIPTOR : OWN_OTHER;
            if (answer == OWN_DESCRIPTOR) *number = fd;
            break;
        }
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
                if (own_proc_path(dir, at, sizeof at) && (strcmp(last_name(at), "map_files") == 0 || strcmp(one, "cwd") == 0)) {
                    answer = OWN_OTHER;
                    break;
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
    if (fd < 0 && (errno == ELOOP || errno == ENOSYS || errno == ENOENT)) {
        int missing = errno == ENOENT;
        int32_t number;
        int64_t whose = omb_vfs_whose(path, len, &number);
        if (whose == OWN_DESCRIPTOR) return -ELOOP;
        if (missing) return -ENOENT;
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
    for (int attempt = 0; attempt < 4; attempt++) {
        char resolved[PATH_MAX];
        int32_t number;
        int found = walk_apart(path, len, flags, console, resolved, &number);
        if (found < 0) return found;
        if (found == OWN_DESCRIPTOR) return -ELOOP;
        // Darwin rejects O_NOFOLLOW together with its stronger form.
        int fd = open(resolved, (flags & ~O_NOFOLLOW) | O_CLOEXEC | O_NOFOLLOW_ANY, (mode_t)mode);
        if (fd < 0) {
            if (errno == ELOOP) continue;
            return -errno;
        }
        struct stat st;
        int error = 0;
        if (fstat(fd, &st) != 0) error = errno;
        else if (!console && S_ISCHR(st.st_mode) && st.st_rdev == makedev(2, 0)) error = ENXIO;
        if (!error) return fd;
        close(fd);
        return -error;
    }
    return -ELOOP;
#endif
}

// Refuse descriptor paths now. The worker must check again when it opens the FIFO.
int64_t omb_vfs_open_start_apart(const char *path, size_t len, int32_t flags, uint32_t mode, int32_t console) {
#if defined(__APPLE__)
    char resolved[PATH_MAX];
    int32_t number;
    int found = walk_apart(path, len, flags, console, resolved, &number);
    if (found < 0) return found;
    if (found == OWN_DESCRIPTOR) return -ELOOP;
#else
    int32_t number;
    if (omb_vfs_whose(path, len, &number) != NOBODYS) return -ELOOP;
#endif
    return start_open(path, len, flags, mode, console != 0);
}

// An unnamed file with `data` in it, at its beginning.
int64_t omb_vfs_text_file(const uint8_t *data, size_t len) {
#if defined(__linux__)
    int fd = memfd_create("environ", MFD_CLOEXEC);
#else
    const char *dir = getenv("TMPDIR");
    if (!dir || !*dir) dir = "/tmp";
    char name[PATH_MAX];
    int written = snprintf(name, sizeof name, "%s/omb-vfs-XXXXXX", dir);
    if (written < 0 || (size_t)written >= sizeof name) return -ENAMETOOLONG;
    int fd = mkostemp(name, O_CLOEXEC);
    if (fd < 0) return -errno;
    if (unlink(name) < 0) {
        int error = errno;
        close(fd);
        return -error;
    }
    int flags = fcntl(fd, F_GETFD);
    if (flags < 0 || !(flags & FD_CLOEXEC)) {
        int error = flags < 0 ? errno : EIO;
        close(fd);
        return -error;
    }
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
