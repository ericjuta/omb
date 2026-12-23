// The system calls `date` needs that no other package has. Each answers a result `>= 0`, or `-errno`.
#include <errno.h>
#include <stdint.h>
#include <time.h>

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
