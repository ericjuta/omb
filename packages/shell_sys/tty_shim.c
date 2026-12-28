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

#if defined(__APPLE__)
// Blood holds the Linux `struct termios` (60 bytes) at fixed offsets; Darwin's layout and bit values differ.
static const uint32_t DARWIN_BAUDS[] = {
    0, 50, 75, 110, 134, 150, 200, 300, 600, 1200, 1800, 2400, 4800, 9600, 19200, 38400,
    57600, 115200, 230400,
};

static uint32_t linux_code_to_baud(uint32_t code) {
    if (code < 16) return DARWIN_BAUDS[code];
    if (code >= 0x1001 && code - 0x1001 + 16 < sizeof DARWIN_BAUDS / sizeof *DARWIN_BAUDS)
        return DARWIN_BAUDS[code - 0x1001 + 16];
    return 0;
}

static uint32_t baud_to_linux_code(uint32_t baud) {
    for (size_t i = 0; i < sizeof DARWIN_BAUDS / sizeof *DARWIN_BAUDS; i++)
        if (DARWIN_BAUDS[i] == baud) return i < 16 ? (uint32_t)i : (uint32_t)(i - 16 + 0x1001);
    return 0;
}

static uint32_t translate_bits(uint32_t bits, const uint32_t (*pairs)[2], size_t count) {
    uint32_t out = 0;
    for (size_t i = 0; i < count; i++)
        if (bits & pairs[i][0]) out |= pairs[i][1];
    return out;
}

static const uint32_t IFLAGS[][2] = {
    {0x1, 0x1}, {0x2, 0x2}, {0x4, 0x4}, {0x8, 0x8}, {0x10, 0x10}, {0x20, 0x20}, {0x40, 0x40}, {0x80, 0x80},
    {0x100, 0x100}, {0x400, 0x200}, {0x800, 0x800}, {0x1000, 0x400}, {0x2000, 0x2000}, {0x4000, 0x4000},
};
static const uint32_t OFLAGS[][2] = {
    {0x1, 0x1}, {0x4, 0x2}, {0x8, 0x10}, {0x10, 0x20}, {0x20, 0x40},
};
static const uint32_t CFLAGS[][2] = {
    {0x40, 0x400}, {0x80, 0x800}, {0x100, 0x1000}, {0x200, 0x2000}, {0x400, 0x4000}, {0x800, 0x8000},
    {0x80000000u, 0x30000},
};
static const uint32_t LFLAGS[][2] = {
    {0x1, 0x80}, {0x2, 0x100}, {0x4, 0x400}, {0x8, 0x8}, {0x10, 0x2}, {0x20, 0x4}, {0x40, 0x10},
    {0x80, 0x80000000u}, {0x100, 0x400000}, {0x200, 0x40}, {0x400, 0x20}, {0x800, 0x1},
    {0x1000, 0x800000}, {0x8000, 0x400}, {0x10000, 0x800},
};
// Linux control-character index -> Darwin index.
static const int CC_MAP[17] = {8, 9, 3, 5, 0, 17, 16, -1, 12, 13, 10, 1, 6, 15, 4, 14, 2};

static uint32_t reverse_bits(uint32_t bits, const uint32_t (*pairs)[2], size_t count) {
    uint32_t out = 0;
    for (size_t i = 0; i < count; i++)
        if (bits & pairs[i][1]) out |= pairs[i][0];
    return out;
}

static void linux_to_darwin(const uint8_t *from, struct termios *t) {
    memset(t, 0, sizeof *t);
    uint32_t iflag, oflag, cflag, lflag;
    memcpy(&iflag, from + 0, 4);
    memcpy(&oflag, from + 4, 4);
    memcpy(&cflag, from + 8, 4);
    memcpy(&lflag, from + 12, 4);
    t->c_iflag = translate_bits(iflag, IFLAGS, sizeof IFLAGS / sizeof *IFLAGS);
    t->c_oflag = translate_bits(oflag, OFLAGS, sizeof OFLAGS / sizeof *OFLAGS);
    t->c_lflag = translate_bits(lflag, LFLAGS, sizeof LFLAGS / sizeof *LFLAGS);
    uint32_t darwin_cflag = translate_bits(cflag, CFLAGS, sizeof CFLAGS / sizeof *CFLAGS);
    uint32_t csize = cflag & 0x30;
    uint32_t darwin_csize = csize == 0x10 ? 0x100 : csize == 0x20 ? 0x200 : csize == 0x30 ? 0x300 : 0;
    t->c_cflag = darwin_cflag | darwin_csize;
    for (size_t i = 0; i < sizeof t->c_cc; i++) t->c_cc[i] = 0xff;
    for (int i = 0; i < 17; i++) {
        if (CC_MAP[i] < 0) continue;
        uint8_t v = from[17 + i];
        t->c_cc[CC_MAP[i]] = v == 0 ? 0xff : v;
    }
    uint32_t ispeed, ospeed;
    memcpy(&ispeed, from + 52, 4);
    memcpy(&ospeed, from + 56, 4);
    t->c_ispeed = (speed_t)linux_code_to_baud(ispeed);
    t->c_ospeed = (speed_t)linux_code_to_baud(ospeed);
}

static void darwin_to_linux(const struct termios *t, uint8_t *out) {
    memset(out, 0, 60);
    uint32_t iflag = reverse_bits((uint32_t)t->c_iflag, IFLAGS, sizeof IFLAGS / sizeof *IFLAGS);
    uint32_t oflag = reverse_bits((uint32_t)t->c_oflag, OFLAGS, sizeof OFLAGS / sizeof *OFLAGS);
    uint32_t lflag = reverse_bits((uint32_t)t->c_lflag, LFLAGS, sizeof LFLAGS / sizeof *LFLAGS);
    uint32_t cflag = reverse_bits((uint32_t)t->c_cflag, CFLAGS, sizeof CFLAGS / sizeof *CFLAGS);
    uint32_t csize = (uint32_t)t->c_cflag & 0x300;
    uint32_t linux_csize = csize == 0x100 ? 0x10 : csize == 0x200 ? 0x20 : csize == 0x300 ? 0x30 : 0;
    cflag |= linux_csize;
    memcpy(out + 0, &iflag, 4);
    memcpy(out + 4, &oflag, 4);
    memcpy(out + 8, &cflag, 4);
    memcpy(out + 12, &lflag, 4);
    out[16] = 0;
    for (int i = 0; i < 17; i++) {
        if (CC_MAP[i] < 0) continue;
        uint8_t v = t->c_cc[CC_MAP[i]];
        out[17 + i] = v == 0xff ? 0 : v;
    }
    uint32_t ispeed = baud_to_linux_code((uint32_t)t->c_ispeed);
    uint32_t ospeed = baud_to_linux_code((uint32_t)t->c_ospeed);
    memcpy(out + 52, &ispeed, 4);
    memcpy(out + 56, &ospeed, 4);
}
#else
_Static_assert(sizeof(struct termios) == 60, "tty.blood reads the fields of termios at fixed places");
#endif

int64_t omb_shell_sys_isatty(int32_t fd) { return isatty(fd) == 1; }

int64_t omb_shell_sys_tcgetattr(int32_t fd, uint8_t *out) {
    struct termios t;
    memset(&t, 0, sizeof t);
    if (tcgetattr(fd, &t) != 0) return -errno;
#if defined(__APPLE__)
    darwin_to_linux(&t, out);
#else
    memcpy(out, &t, sizeof t);
#endif
    return 0;
}

int64_t omb_shell_sys_tcsetattr(int32_t fd, int32_t how, const uint8_t *from) {
    struct termios t;
#if defined(__APPLE__)
    linux_to_darwin(from, &t);
#else
    memcpy(&t, from, sizeof t);
#endif
    while (tcsetattr(fd, how, &t) != 0) {
        if (errno != EINTR) return -errno;
    }
    return 0;
}

// The speed codes of an encoded `termios`, the input's in the upper half.
int64_t omb_shell_sys_speeds(const uint8_t *from) {
#if defined(__APPLE__)
    uint32_t ispeed, ospeed;
    memcpy(&ispeed, from + 52, 4);
    memcpy(&ospeed, from + 56, 4);
    return ((int64_t)ispeed << 32) | (int64_t)ospeed;
#else
    struct termios t;
    memcpy(&t, from, sizeof t);
    return ((int64_t)cfgetispeed(&t) << 32) | (int64_t)cfgetospeed(&t);
#endif
}

// Sets the speed codes that are not -1.
int64_t omb_shell_sys_set_speeds(uint8_t *at, int32_t input, int32_t output) {
#if defined(__APPLE__)
    if (input != -1) {
        uint32_t code = (uint32_t)input;
        memcpy(at + 52, &code, 4);
    }
    if (output != -1) {
        uint32_t code = (uint32_t)output;
        memcpy(at + 56, &code, 4);
    }
    return 0;
#else
    struct termios t;
    memcpy(&t, at, sizeof t);
    if (input != -1) cfsetispeed(&t, (speed_t)input);
    if (output != -1) cfsetospeed(&t, (speed_t)output);
    memcpy(at, &t, sizeof t);
    return 0;
#endif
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
    if (grantpt(m) == 0 && unlockpt(m) == 0) {
#if defined(__APPLE__)
        char *name = ptsname(m);
        if (name != NULL) s = open(name, O_RDWR | O_NOCTTY | O_CLOEXEC);
#else
        s = ioctl(m, TIOCGPTPEER, O_RDWR | O_NOCTTY | O_CLOEXEC);
#endif
    }
#if defined(__APPLE__)
    if (s >= 0) {
        struct termios t;
        if (tcgetattr(s, &t) == 0) {
            cfsetispeed(&t, 38400);
            cfsetospeed(&t, 38400);
            (void)tcsetattr(s, TCSANOW, &t);
        }
    }
#endif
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
