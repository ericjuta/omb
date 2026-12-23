// Terminals.
#include "shim.h"

#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <termios.h>
#include <unistd.h>

_Static_assert(sizeof(struct termios) == 60, "tty.blood reads the fields of termios at fixed places");

int64_t omb_shell_sys_isatty(int32_t fd) { return isatty(fd) == 1; }

int64_t omb_shell_sys_tcgetattr(int32_t fd, uint8_t *out) {
    struct termios t;
    memset(&t, 0, sizeof t);
    if (tcgetattr(fd, &t) != 0) return -errno;
    memcpy(out, &t, sizeof t);
    return 0;
}

int64_t omb_shell_sys_tcsetattr(int32_t fd, int32_t how, const uint8_t *from) {
    struct termios t;
    memcpy(&t, from, sizeof t);
    while (tcsetattr(fd, how, &t) != 0) {
        if (errno != EINTR) return -errno;
    }
    return 0;
}

// The speed codes of an encoded `termios`, the input's in the upper half.
int64_t omb_shell_sys_speeds(const uint8_t *from) {
    struct termios t;
    memcpy(&t, from, sizeof t);
    return ((int64_t)cfgetispeed(&t) << 32) | (int64_t)cfgetospeed(&t);
}

// Sets the speed codes that are not -1.
int64_t omb_shell_sys_set_speeds(uint8_t *at, int32_t input, int32_t output) {
    struct termios t;
    memcpy(&t, at, sizeof t);
    if (input != -1) cfsetispeed(&t, (speed_t)input);
    if (output != -1) cfsetospeed(&t, (speed_t)output);
    memcpy(at, &t, sizeof t);
    return 0;
}

// Rows in the upper 16 bits, columns in the lower.
int64_t omb_shell_sys_window_size(int32_t fd) {
    struct winsize ws;
    if (ioctl(fd, TIOCGWINSZ, &ws) != 0) return -errno;
    return ((int64_t)ws.ws_row << 16) | ws.ws_col;
}

int64_t omb_shell_sys_set_window_size(int32_t fd, int32_t rows, int32_t cols) {
    struct winsize ws = {.ws_row = (unsigned short)rows, .ws_col = (unsigned short)cols};
    return RESULT(ioctl(fd, TIOCSWINSZ, &ws));
}

int64_t omb_shell_sys_tcgetpgrp(int32_t fd) {
    pid_t got = tcgetpgrp(fd);
    return got < 0 ? -errno : got;
}

// `tcsetpgrp` with `SIGTTOU` blocked on this thread, so a caller in a background group is not
// stopped by it.
int64_t omb_shell_sys_tcsetpgrp(int32_t fd, int32_t pgid) {
    sigset_t block, old;
    sigemptyset(&block);
    sigaddset(&block, SIGTTOU);
    pthread_sigmask(SIG_BLOCK, &block, &old);
    int64_t result = RESULT(tcsetpgrp(fd, pgid));
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    return result;
}

int64_t omb_shell_sys_tcgetsid(int32_t fd) {
    pid_t got = tcgetsid(fd);
    return got < 0 ? -errno : got;
}

// The device name; answers its length.
int64_t omb_shell_sys_ttyname(int32_t fd, uint8_t *out, size_t len) {
    int failed = ttyname_r(fd, (char *)out, len);
    return failed ? -failed : (int64_t)strlen((char *)out);
}

// A copy of `fd` that is closed on exec, at 10 or above.
int64_t omb_shell_sys_dup_high(int32_t fd) {
    int copy = fcntl(fd, F_DUPFD_CLOEXEC, 10);
    return copy < 0 ? -errno : copy;
}

// Opens a terminal for reading and writing without making it the controlling one, at 10 or above.
int64_t omb_shell_sys_open_tty(const uint8_t *path, size_t path_len) {
    char name[PATH_MAX];
    int64_t bad = shim_path(name, path, path_len);
    if (bad) return bad;
    int fd = open(name, O_RDWR | O_NOCTTY | O_CLOEXEC);
    if (fd < 0) return -errno;
    if (fd >= 10) return fd;
    int64_t high = omb_shell_sys_dup_high(fd);
    close(fd);
    return high;
}

int64_t omb_shell_sys_is_rdwr(int32_t fd) {
    int flags = fcntl(fd, F_GETFL);
    return flags != -1 && (flags & O_ACCMODE) == O_RDWR;
}

// The device `fd` is, for telling terminals apart.
int64_t omb_shell_sys_device(int32_t fd) {
    struct stat st;
    return fstat(fd, &st) != 0 ? -errno : (int64_t)st.st_rdev;
}

// A new pseudo-terminal, both sides closed on exec from the start, which `openpty` cannot do.
// A window size with `rows` -1 is left as the kernel makes it.
int64_t omb_shell_sys_open_pty(int32_t rows, int32_t cols, int32_t *master, int32_t *slave) {
    int m = posix_openpt(O_RDWR | O_NOCTTY | O_CLOEXEC);
    if (m < 0) return -errno;
    int s = -1;
    if (grantpt(m) == 0 && unlockpt(m) == 0) s = ioctl(m, TIOCGPTPEER, O_RDWR | O_NOCTTY | O_CLOEXEC);
    int64_t result = s < 0 ? -(int64_t)errno : 0;
    if (result == 0 && rows != -1) result = omb_shell_sys_set_window_size(s, rows, cols);
    if (result < 0) {
        close(m);
        if (s >= 0) close(s);
        return result;
    }
    *master = m;
    *slave = s;
    return 0;
}
