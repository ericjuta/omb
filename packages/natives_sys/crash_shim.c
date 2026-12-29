// A record on disk of how this program crashed.
//
// A Blood program that fails a check writes one line to stderr and calls `_exit(101)`. On a screen in
// raw mode that line is lost, and there is no hook. The `_exit` below takes the place of the C
// library's in this program: it leaves the record first. A fatal signal, such as one from C code,
// leaves one too.
//
// Everything here may run in a broken process: it takes no lock and allocates nothing.
#include "shim.h"

#include <dlfcn.h>
#include <execinfo.h>
#include <fcntl.h>
#include <signal.h>
#include <stdarg.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <libproc.h>
#include <pthread.h>
#else
#include <sys/prctl.h>
#include <sys/syscall.h>
#endif

enum { TRAP_EXIT = 101, MAX_FRAMES = 64 };

static char crash_dir[PATH_MAX - 64];
static volatile int writing;
static pid_t installed_in;
static _Alignas(16) char handler_stack[64 * 1024];

struct out { int file; char room[1024]; size_t have; };

static void flush_out(struct out *o) {
    size_t at = 0;
    while (at < o->have) {
#if defined(__APPLE__)
        ssize_t n = o->file == STDERR_FILENO ? shim_write_quiet(o->file, o->room + at, o->have - at)
                                             : write(o->file, o->room + at, o->have - at);
#else
        ssize_t n = write(o->file, o->room + at, o->have - at);
#endif
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) break;
        at += (size_t)n;
    }
    o->have = 0;
}

static void put(struct out *o, const char *text) {
    for (; *text != 0; text++) {
        if (o->have == sizeof o->room) flush_out(o);
        o->room[o->have++] = *text;
    }
}

static void put_number(struct out *o, uint64_t n, unsigned base, int width) {
    char digits[24];
    int at = sizeof digits - 1;
    digits[at] = 0;
    do {
        digits[--at] = "0123456789abcdef"[n % base];
        n /= base;
    } while (n > 0);
    while (at > (int)sizeof digits - 1 - width) digits[--at] = ' ';
    put(o, digits + at);
}

static const char *base_name(const char *path) {
    const char *name = path;
    for (; *path != 0; path++) if (*path == '/') name = path + 1;
    return name;
}

static void put_module(struct out *o, void *address, int frame) {
    Dl_info info;
    if (dladdr(address, &info) == 0 || info.dli_fbase == NULL) return;
    put(o, frame ? " (" : "module:    ");
    put(o, info.dli_fname == NULL ? "<unknown>" : base_name(info.dli_fname));
    if (frame) {
        put(o, "+0x");
        put_number(o, (uintptr_t)address - (uintptr_t)info.dli_fbase, 16, 0);
        put(o, ")");
    } else {
        put(o, " (base 0x");
        put_number(o, (uintptr_t)info.dli_fbase, 16, 0);
        put(o, ")\n");
    }
}

static void make_directories(void) {
    char path[sizeof crash_dir];
    memcpy(path, crash_dir, sizeof path);
    for (char *at = path + 1; *at != 0; at++) {
        if (*at != '/') continue;
        *at = 0;
        mkdir(path, 0777);
        *at = '/';
    }
    mkdir(path, 0777);
}

static void write_report(int sig) {
    // Memory shared with a child that has not run its program yet is not this process's crash.
    if (crash_dir[0] == 0 || getpid() != installed_in || __sync_lock_test_and_set(&writing, 1)) return;
    struct timespec now = {0, 0};
    clock_gettime(CLOCK_REALTIME, &now);
    uint64_t now_ms = (uint64_t)now.tv_sec * 1000 + (uint64_t)now.tv_nsec / 1000000;
    const char *kind = sig ? "signal" : "panic";
    // The path is put together in the buffer that the report uses after it.
    static char path[PATH_MAX];
    struct out o = {.file = -1};
    put(&o, "/native-");
    put(&o, kind);
    put(&o, "-");
    put_number(&o, (uint64_t)getpid(), 10, 0);
    put(&o, "-");
    put_number(&o, now_ms, 10, 0);
    put(&o, ".log");
    size_t dir = strlen(crash_dir);
    memcpy(path, crash_dir, dir);
    memcpy(path + dir, o.room, o.have);
    path[dir + o.have] = 0;
    o.have = 0;
    make_directories();
    o.file = open(path, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0666);
    if (o.file < 0) return;

#if defined(__APPLE__)
    char name[64] = {0};
    if (pthread_getname_np(pthread_self(), name, sizeof name) != 0 || !name[0]) {
        if (proc_name(getpid(), name, sizeof name) <= 0) name[0] = 0;
    }
#else
    char name[17] = {0};
    prctl(PR_GET_NAME, name);
#endif
    put(&o, "omb ");
    put(&o, kind);
    put(&o, " crash\npid:       ");
    put_number(&o, (uint64_t)getpid(), 10, 0);
    put(&o, "\nthread:    ");
    put(&o, name);
    put(&o, "\ntimestamp: ");
    put_number(&o, now_ms, 10, 0);
    put(&o, " (unix ms)\n");
    put_module(&o, (void *)write_report, 0);
    if (sig) {
        put(&o, "signal:    ");
        put_number(&o, (uint64_t)sig, 10, 0);
        put(&o, "\n");
    }
    // A failure in here is not worth more than what is known already.
    flush_out(&o);
    void *frames[MAX_FRAMES];
    int n = backtrace(frames, MAX_FRAMES);
    put(&o, "raw_frames:\n");
    for (int i = 0; i < n; i++) {
        put(&o, "  ");
        put_number(&o, (uint64_t)i, 10, 2);
        put(&o, ": 0x");
        put_number(&o, (uintptr_t)frames[i], 16, 0);
        put_module(&o, frames[i], 1);
        put(&o, "\n");
    }
    flush_out(&o);
#if defined(__APPLE__)
    fsync(o.file);
#else
    fdatasync(o.file);
#endif
    close(o.file);
    o.file = 2;
    put(&o, "omb crash report written to ");
    put(&o, path);
    put(&o, "\n");
    flush_out(&o);
}

__attribute__((noreturn)) void _exit(int status) {
    if (status == TRAP_EXIT) write_report(0);
#if defined(__APPLE__)
    _Exit(status);
#else
    for (;;) syscall(SYS_exit_group, status);
#endif
}

static void on_signal(int sig) {
    write_report(sig);
    // The default action was put back; the signal comes again when this returns.
    raise(sig);
}

// Leaves a report in directory `dir`, made when it is needed, when this process crashes.
int64_t omb_natives_sys_install_crash_reports(const uint8_t *dir, size_t len) {
    if (len == 0 || len >= sizeof crash_dir || memchr(dir, 0, len) != NULL) return -EINVAL;
    memcpy(crash_dir, dir, len);
    crash_dir[len] = 0;
    installed_in = getpid();
    // The first call loads the unwinder, which a broken process should not have to do.
    void *frame[1];
    backtrace(frame, 1);
    // For a stack that overflowed. Other threads have none and die without a report.
    stack_t old;
    if (sigaltstack(NULL, &old) == 0 && (old.ss_flags & SS_DISABLE)) {
        stack_t mine = {.ss_sp = handler_stack, .ss_size = sizeof handler_stack};
        sigaltstack(&mine, NULL);
    }
    static const int fatal[] = {SIGSEGV, SIGBUS, SIGILL, SIGFPE, SIGABRT};
    for (size_t i = 0; i < sizeof fatal / sizeof *fatal; i++) {
        struct sigaction now, mine;
        memset(&mine, 0, sizeof mine);
        mine.sa_handler = on_signal;
        mine.sa_flags = SA_ONSTACK | (int)SA_RESETHAND;
        // Whoever handles it already keeps it.
        if (sigaction(fatal[i], NULL, &now) == 0 && !(now.sa_flags & SA_SIGINFO) && now.sa_handler == SIG_DFL) sigaction(fatal[i], &mine, NULL);
    }
    return 0;
}
