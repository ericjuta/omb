// Puts SQLite's record locks on open file descriptions (upstream `held_files/ofd_locks.rs`).
//
// A POSIX record lock belongs to the process, so closing any descriptor of the file releases it:
// reading `agent.db` or `agent.db-shm` elsewhere in this process would drop the locks of a live
// connection, and another process would then remove the WAL under it. An open-file-description
// lock survives every other close, and the two kinds still exclude each other.
//
// Every lock request on a descriptor goes to one private descriptor of the same inode, so all of
// this process's connections share their locks as they do with POSIX ones. It closes with the
// last descriptor SQLite took a lock through, which releases what that close would have released.
#define _GNU_SOURCE
#include "shim.h"
#include "sqlite3.h"
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

struct inode {
    dev_t dev;
    ino_t ino;
    // Linux keeps POSIX locks if no private descriptor can be opened.
    int lock_fd;
    // SQLite's descriptors of the inode that have asked for a lock.
    int *users;
    size_t user_count, user_capacity;
    struct inode *next;
};

static pthread_mutex_t inodes_mutex = PTHREAD_MUTEX_INITIALIZER;
static struct inode *inodes;

static int reopen(int fd, const struct stat *original) {
#if defined(__APPLE__)
    char path[PATH_MAX];
    if (fcntl(fd, F_GETPATH, path) != 0) return -1;
    // A rename can leave this path pointing at another file.
    int flags = O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK;
    int own = open(path, O_RDWR | flags);
    if (own < 0) own = open(path, O_RDONLY | flags);
    if (own < 0) return -1;
    struct stat current;
    int error = fstat(own, &current) < 0 ? errno : 0;
    if (!error && original->st_dev == current.st_dev && original->st_ino == current.st_ino) return own;
    close(own);
    errno = error ? error : ESTALE;
    return -1;
#else
    (void)original;
    char path[32];
    snprintf(path, sizeof path, "/proc/self/fd/%d", fd);
    int own = open(path, O_RDWR | O_CLOEXEC);
    return own >= 0 ? own : open(path, O_RDONLY | O_CLOEXEC);
#endif
}

// Notes that SQLite locks through `fd`. Returns the private descriptor, or -1 on failure.
static int lock_fd_for(int fd) {
    struct stat st;
    if (fstat(fd, &st) != 0) return -1;
    int lock_fd = -1;
    pthread_mutex_lock(&inodes_mutex);
    struct inode *it = inodes;
    while (it && (it->dev != st.st_dev || it->ino != st.st_ino)) it = it->next;
    if (!it && (it = calloc(1, sizeof *it))) {
        it->dev = st.st_dev;
        it->ino = st.st_ino;
        it->lock_fd = reopen(fd, &st);
#if defined(__APPLE__)
        if (it->lock_fd < 0) {
            int error = errno;
            free(it);
            pthread_mutex_unlock(&inodes_mutex);
            errno = error;
            return -1;
        }
#endif
        it->next = inodes;
        inodes = it;
    }
    if (it) {
        size_t i = 0;
        while (i < it->user_count && it->users[i] != fd) i++;
        if (i == it->user_count) {
            if (it->user_count == it->user_capacity) {
                size_t capacity = it->user_capacity ? it->user_capacity * 2 : 4;
                int *users = realloc(it->users, capacity * sizeof *users);
                // Without the note, a close would release locks that are still in use.
                if (!users) abort();
                it->users = users;
                it->user_capacity = capacity;
            }
            it->users[it->user_count++] = fd;
        }
        lock_fd = it->lock_fd;
    }
    pthread_mutex_unlock(&inodes_mutex);
    return lock_fd;
}

static int ofd_fcntl(int fd, int cmd, ...) {
    va_list args;
    va_start(args, cmd);
    void *arg = va_arg(args, void *);
    va_end(args);
    int ofd_cmd = cmd == F_GETLK ? F_OFD_GETLK : cmd == F_SETLK ? F_OFD_SETLK : cmd == F_SETLKW ? F_OFD_SETLKW : 0;
    if (!ofd_cmd) return fcntl(fd, cmd, arg);
    int lock_fd = lock_fd_for(fd);
#if defined(__APPLE__)
    // Never substitute a process lock: an unrelated read could release it.
    if (lock_fd < 0) return -1;
#else
    if (lock_fd < 0) return fcntl(fd, cmd, arg);
#endif
    struct flock request = *(struct flock *)arg;
    // SQLite leaves it unset, and these commands refuse anything but 0.
    request.l_pid = 0;
    int rc = fcntl(lock_fd, ofd_cmd, &request);
    if (rc == 0 && cmd == F_GETLK) *(struct flock *)arg = request;
    return rc;
}

static int ofd_close(int fd) {
    int released = -1;
    pthread_mutex_lock(&inodes_mutex);
    for (struct inode **link = &inodes; *link; link = &(*link)->next) {
        struct inode *it = *link;
        size_t i = 0;
        while (i < it->user_count && it->users[i] != fd) i++;
        if (i == it->user_count) continue;
        it->users[i] = it->users[--it->user_count];
        if (it->user_count == 0) {
            released = it->lock_fd;
            *link = it->next;
            free(it->users);
            free(it);
        }
        break;
    }
    pthread_mutex_unlock(&inodes_mutex);
    int rc = close(fd);
    if (released >= 0) {
        int saved = errno;
        close(released);
        errno = saved;
    }
    return rc;
}

static void install(void) {
    sqlite3_vfs *vfs = sqlite3_vfs_find("unix");
    // Both names are in every build of the unix VFS.
    if (!vfs || vfs->xSetSystemCall(vfs, "fcntl", (sqlite3_syscall_ptr)ofd_fcntl) != SQLITE_OK
        || vfs->xSetSystemCall(vfs, "close", (sqlite3_syscall_ptr)ofd_close) != SQLITE_OK)
        abort();
}

void omb_sqlite_use_ofd_locks(void) {
    static pthread_once_t once = PTHREAD_ONCE_INIT;
    pthread_once(&once, install);
}

// What a file this process holds locked is. The numbers are those of `held_file_kind`.
enum { NOT_HELD, HELD_DATABASE, HELD_WAL_INDEX, HELD_LOCKED };

// Whether any record lock exists on the inode. Unlike F_GETLK, this also reports the locks this
// process holds through other descriptions.
static bool is_locked(int fd) {
    struct flock probe = {.l_type = F_WRLCK, .l_whence = SEEK_SET};
    return fcntl(fd, F_OFD_GETLK, &probe) == 0 && probe.l_type != F_UNLCK;
}

static int kind_of_header(int fd) {
    // `iVersion` of both copies of a `-shm` header, which are 48 bytes each.
    const uint32_t wal_index_version = 3007000;
    uint8_t header[96];
    ssize_t len = pread(fd, header, sizeof header, 0);
    if (len >= 16 && memcmp(header, "SQLite format 3", 16) == 0) return HELD_DATABASE;
    if (len >= 52 && memcmp(header, &wal_index_version, 4) == 0 && memcmp(header + 48, &wal_index_version, 4) == 0)
        return HELD_WAL_INDEX;
    return HELD_LOCKED;
}

// Looks at the inode through the descriptors already open and opens nothing of the file itself:
// closing that would release POSIX locks. `path` ends in a NUL.
int32_t omb_sqlite_held_kind(const char *path) {
    struct stat target;
    if (stat(path, &target) != 0 || !S_ISREG(target.st_mode)) return NOT_HELD;
#if defined(__APPLE__)
    DIR *fds = opendir("/dev/fd");
#else
    DIR *fds = opendir("/proc/self/fd");
#endif
    if (!fds) return NOT_HELD;
    int kind = NOT_HELD;
    struct dirent *entry;
    while (kind == NOT_HELD && (entry = readdir(fds))) {
        struct stat st;
        char *end;
        long fd = strtol(entry->d_name, &end, 10);
        if (end == entry->d_name || fstat((int)fd, &st) != 0) continue;
        // The private descriptor reports no conflict with its own locks; SQLite's do.
        if (st.st_dev == target.st_dev && st.st_ino == target.st_ino && is_locked((int)fd)) kind = kind_of_header((int)fd);
    }
    closedir(fds);
    return kind;
}
