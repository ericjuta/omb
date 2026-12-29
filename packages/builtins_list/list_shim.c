// The system calls `date` and `uptime` need that no other package has. Each answers a result `>= 0`, or `-errno`.
#define _DEFAULT_SOURCE
#include <errno.h>
#include <stdlib.h>
#include <stddef.h>
#include <stdint.h>
#include <time.h>
#if defined(__APPLE__)
#include <pthread.h>
#include <utmpx.h>
// This clock goes on while the machine sleeps, unlike that of Linux.
#define CLOCK_BOOTTIME CLOCK_MONOTONIC
#endif

// The resolution of the clock in nanoseconds.
int64_t omb_builtins_list_clock_resolution(void) {
    struct timespec t;
    if (clock_getres(CLOCK_REALTIME, &t) != 0) return -errno;
    return (int64_t)t.tv_sec * 1000000000 + t.tv_nsec;
}

// Sets the clock of the system.
int64_t omb_builtins_list_set_clock(int64_t second, int64_t nanosecond) {
    struct timespec t = {.tv_sec = second, .tv_nsec = nanosecond};
    return clock_settime(CLOCK_REALTIME, &t) == 0 ? 0 : -errno;
}

// Nanoseconds on the clock that counts from boot, suspension included.
int64_t omb_builtins_list_since_boot(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_BOOTTIME, &t) != 0) return -errno;
    return (int64_t)t.tv_sec * 1000000000 + t.tv_nsec;
}

// How many users are logged in, when only the C library can read the login records; else -ENOSYS.
int64_t omb_builtins_list_login_count(void) {
#if defined(__APPLE__)
    static pthread_mutex_t one_reader = PTHREAD_MUTEX_INITIALIZER;
    int64_t count = 0;
    pthread_mutex_lock(&one_reader);
    setutxent();
    for (struct utmpx *u; (u = getutxent()) != NULL;) count += u->ut_type == USER_PROCESS && u->ut_user[0] != 0;
    endutxent();
    pthread_mutex_unlock(&one_reader);
    return count;
#else
    return -ENOSYS;
#endif
}

// The load averages over 1, 5 and 15 minutes, into `out`, which has room for `len`.
int64_t omb_builtins_list_load_average(double *out, size_t len) {
    return getloadavg(out, len < 3 ? (int)len : 3);
}
