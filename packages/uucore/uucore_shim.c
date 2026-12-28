// The host calls `omb_uucore` needs that neither Blood's std nor `omb_vfs` offers: stat, mode and
// owner changes and listings relative to an open directory, the user and group databases, `splice`,
// month names of a locale, and CPU features. Every name is NUL-terminated by the caller. Every call
// answers a result `>= 0`, or `-errno`, and is safe to call from several threads.
#define _GNU_SOURCE
#if defined(__APPLE__) && !defined(_DARWIN_C_SOURCE)
#define _DARWIN_C_SOURCE
#endif
#include <dirent.h>
#if defined(__APPLE__)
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
#include <unistd.h>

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
        if (code != ERANGE) return (int64_t)used;
    }
    return 0;
}

// Both answer how many groups there are; they are in `out` when they fit.
int64_t omb_uucore_group_list(const char *name, size_t len, uint32_t gid, uint32_t *out, size_t n) {
    (void)len;
    int count = (int)n;
    if (getgrouplist(name, gid, out, &count) < 0 && (size_t)count <= n) return (int64_t)n * 2;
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
    fcntl(ends[0], F_SETFD, FD_CLOEXEC);
    fcntl(ends[1], F_SETFD, FD_CLOEXEC);
    (void)size;
#else
    if (pipe2(ends, O_CLOEXEC) != 0) return -errno;
    (void)fcntl(ends[0], F_SETPIPE_SZ, size);
#endif
    return 0;
}

int64_t omb_uucore_splice(int32_t from, int32_t to, uint64_t len) {
#if defined(__APPLE__)
    uint8_t buf[65536];
    uint64_t moved = 0;
    while (moved < len) {
        size_t want = len - moved < sizeof buf ? (size_t)(len - moved) : sizeof buf;
        ssize_t got = read(from, buf, want);
        if (got < 0 && errno == EINTR) continue;
        if (got < 0) return moved ? (int64_t)moved : -errno;
        if (got == 0) break;
        size_t done = 0;
        while (done < (size_t)got) {
            ssize_t put = write(to, buf + done, (size_t)got - done);
            if (put < 0 && errno == EINTR) continue;
            if (put < 0) return moved ? (int64_t)moved : -errno;
            done += (size_t)put;
        }
        moved += (uint64_t)got;
    }
    return (int64_t)moved;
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
    if (!locale) locale = newlocale(LC_TIME_MASK, "C", (locale_t)0);
    if (!locale) return -errno;
    size_t used = 0;
    for (size_t i = 0; i < 12; i++) used = put(out, n, used, nl_langinfo_l(items[i], locale));
    freelocale(locale);
    return (int64_t)used;
}

// Bits: AVX-512 (F and BW), AVX2, PCLMULQDQ, SSE2.
uint32_t omb_uucore_cpu(void) {
#if defined(__APPLE__) && defined(__aarch64__)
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
