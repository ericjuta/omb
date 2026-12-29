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
static const speed_t BAUDS[] = {
    0, 50, 75, 110, 134, 150, 200, 300, 600, 1200, 1800, 2400, 4800, 9600, 19200, 38400,
    57600, 115200, 230400, 460800, 500000, 576000, 921600, 1000000, 1152000, 1500000,
    2000000, 2500000, 3000000, 3500000, 4000000,
};
#define COUNT(a) (sizeof(a) / sizeof((a)[0]))

// BOTHER marks a host speed with no Linux code. Keep it across unrelated edits.
enum { OTHER_SPEED = 0x1000 };
static uint32_t baud_to_linux_code(speed_t baud) {
    for (size_t i = 0; i < COUNT(BAUDS); i++)
        if (BAUDS[i] == baud) return i < 16 ? (uint32_t)i : (uint32_t)(i - 16 + 0x1001);
    return OTHER_SPEED;
}

static int apply_speed(speed_t *speed, uint32_t code) {
    if (code == OTHER_SPEED) return 0;
    if (code >= 0x1001) code = code - 0x1001 + 16;
    else if (code >= 16) return -EINVAL;
    if (code >= COUNT(BAUDS)) return -EINVAL;
    *speed = BAUDS[code];
    return 0;
}

// No IUCLC, OLCUC, CMSPAR or XCASE on Darwin. Leave host-only flags alone.
struct flag { uint32_t bit; tcflag_t host; };
static const struct flag IFLAGS[] = {
    {0x1, IGNBRK}, {0x2, BRKINT}, {0x4, IGNPAR}, {0x8, PARMRK}, {0x10, INPCK}, {0x20, ISTRIP},
    {0x40, INLCR}, {0x80, IGNCR}, {0x100, ICRNL}, {0x400, IXON}, {0x800, IXANY}, {0x1000, IXOFF},
    {0x2000, IMAXBEL}, {0x4000, IUTF8},
};
static const struct flag OFLAGS[] = {
    {0x1, OPOST}, {0x4, ONLCR}, {0x8, OCRNL}, {0x10, ONOCR}, {0x20, ONLRET}, {0x40, OFILL},
    {0x80, OFDEL}, {0x200, CR1}, {0x400, CR2}, {0x2000, BS1}, {0x4000, VT1}, {0x8000, FF1},
};
static const struct flag CFLAGS[] = {
    {0x10, CS6}, {0x20, CS7}, {0x40, CSTOPB}, {0x80, CREAD}, {0x100, PARENB}, {0x200, PARODD},
    {0x400, HUPCL}, {0x800, CLOCAL}, {0x80000000u, CRTSCTS},
};
static const struct flag LFLAGS[] = {
    {0x1, ISIG}, {0x2, ICANON}, {0x8, ECHO}, {0x10, ECHOE}, {0x20, ECHOK}, {0x40, ECHONL},
    {0x80, NOFLSH}, {0x100, TOSTOP}, {0x200, ECHOCTL}, {0x400, ECHOPRT}, {0x800, ECHOKE},
    {0x1000, FLUSHO}, {0x4000, PENDIN}, {0x8000, IEXTEN}, {0x10000, EXTPROC},
};
static const tcflag_t TABS[] = { TAB0, TAB1, TAB2, TAB3 };

static uint32_t tab_code(tcflag_t flags) {
    for (uint32_t i = 0; i < COUNT(TABS); i++)
        if ((flags & TABDLY) == TABS[i]) return i;
    return 0;
}

// Linux VSWTC has no counterpart. Darwin VDSUSP and VSTATUS stay as they are.
static const int CC_MAP[] = {
    VINTR, VQUIT, VERASE, VKILL, VEOF, VTIME, VMIN, -1, VSTART, VSTOP, VSUSP, VEOL,
    VREPRINT, VDISCARD, VWERASE, VLNEXT, VEOL2,
};

static uint32_t encode_flags(tcflag_t bits, const struct flag *flags, size_t count) {
    uint32_t out = 0;
    for (size_t i = 0; i < count; i++)
        if ((bits & flags[i].host) == flags[i].host) out |= flags[i].bit;
    return out;
}

static void apply_flags(tcflag_t *host, uint32_t bits, const struct flag *flags, size_t count) {
    for (size_t i = 0; i < count; i++) {
        tcflag_t mask = flags[i].host;
        if (bits & flags[i].bit) *host |= mask;
        // One half of CRTSCTS alone has no Linux flag.
        else if ((*host & mask) == mask) *host &= ~mask;
    }
}

static uint32_t word(const uint8_t *at) {
    uint32_t v;
    memcpy(&v, at, sizeof v);
    return v;
}

static int linux_to_darwin(const uint8_t *from, struct termios *t) {
    uint32_t oflag = word(from + 4);
    apply_flags(&t->c_iflag, word(from), IFLAGS, COUNT(IFLAGS));
    apply_flags(&t->c_oflag, oflag, OFLAGS, COUNT(OFLAGS));
    apply_flags(&t->c_cflag, word(from + 8), CFLAGS, COUNT(CFLAGS));
    apply_flags(&t->c_lflag, word(from + 12), LFLAGS, COUNT(LFLAGS));
    // Linux has only NL0 and NL1. Darwin TAB3 is OXTABS, not TAB1 | TAB2.
    if (oflag & 0x100) t->c_oflag = (t->c_oflag & ~(tcflag_t)NLDLY) | NL1;
    else if ((t->c_oflag & NLDLY) == NL1) t->c_oflag &= ~(tcflag_t)NLDLY;
    uint32_t tabs = (oflag >> 11) & 3;
    if (tabs != tab_code(t->c_oflag)) t->c_oflag = (t->c_oflag & ~(tcflag_t)TABDLY) | TABS[tabs];
    for (size_t i = 0; i < COUNT(CC_MAP); i++) {
        int slot = CC_MAP[i];
        if (slot < 0) continue;
        uint8_t v = from[17 + i];
        t->c_cc[slot] = v == 0 && slot != VMIN && slot != VTIME ? _POSIX_VDISABLE : v;
    }
    if (apply_speed(&t->c_ispeed, word(from + 52)) < 0) return -EINVAL;
    return apply_speed(&t->c_ospeed, word(from + 56));
}

static void darwin_to_linux(const struct termios *t, uint8_t *out) {
    memset(out, 0, 60);
    uint32_t iflag = encode_flags(t->c_iflag, IFLAGS, COUNT(IFLAGS));
    uint32_t oflag = encode_flags(t->c_oflag, OFLAGS, COUNT(OFLAGS));
    uint32_t cflag = encode_flags(t->c_cflag, CFLAGS, COUNT(CFLAGS));
    uint32_t lflag = encode_flags(t->c_lflag, LFLAGS, COUNT(LFLAGS));
    if ((t->c_oflag & NLDLY) == NL1) oflag |= 0x100;
    oflag |= tab_code(t->c_oflag) << 11;
    memcpy(out, &iflag, 4);
    memcpy(out + 4, &oflag, 4);
    memcpy(out + 8, &cflag, 4);
    memcpy(out + 12, &lflag, 4);
    for (size_t i = 0; i < COUNT(CC_MAP); i++) {
        int slot = CC_MAP[i];
        if (slot < 0) continue;
        uint8_t v = t->c_cc[slot];
        out[17 + i] = v == _POSIX_VDISABLE && slot != VMIN && slot != VTIME ? 0 : v;
    }
    uint32_t ispeed = baud_to_linux_code(t->c_ispeed);
    uint32_t ospeed = baud_to_linux_code(t->c_ospeed);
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
    if (tcgetattr(fd, &t) != 0) return -errno;
    tcflag_t old = t.c_lflag;
    int bad = linux_to_darwin(from, &t);
    if (bad) return bad;
#else
    memcpy(&t, from, sizeof t);
#endif
    while (tcsetattr(fd, how, &t) != 0) {
        if (errno != EINTR) return -errno;
    }
#if defined(__APPLE__)
    // Darwin keeps EXTPROC under a separate ioctl. It raises PENDIN itself when ICANON
    // comes on, and drops it once the line discipline checks the queue.
    if ((old ^ t.c_lflag) & EXTPROC) {
        int on = (t.c_lflag & EXTPROC) != 0;
        if (ioctl(fd, TIOCEXT, &on) < 0) return -errno;
    }
    if (!(t.c_lflag & PENDIN) && ((old & PENDIN) || (~old & t.c_lflag & ICANON))) {
        int available;
        if (ioctl(fd, FIONREAD, &available) < 0) return -errno;
    }
#endif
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
    if (input != -1 && (input != 0 || word(at + 52) != OTHER_SPEED)) {
        uint32_t code = (uint32_t)input;
        memcpy(at + 52, &code, 4);
    }
    if (output != -1 && (output != 0 || word(at + 56) != OTHER_SPEED)) {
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
    int64_t result = s < 0 ? -(int64_t)errno : 0;
#if defined(__APPLE__)
    if (s >= 0) {
        struct termios t;
        if (tcgetattr(s, &t) != 0 || cfsetispeed(&t, B38400) != 0 || cfsetospeed(&t, B38400) != 0 ||
            tcsetattr(s, TCSANOW, &t) != 0) result = -errno;
    }
#endif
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
