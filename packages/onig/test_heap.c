// For the tests: the bytes allocated with `malloc`, in all threads.
#if defined(__APPLE__)
#include <malloc/malloc.h>
#include <stdint.h>

int64_t omb_onig_test_heap(void) {
    malloc_statistics_t stats;
    malloc_zone_statistics(malloc_default_zone(), &stats);
    return (int64_t)stats.size_in_use;
}
#else
#include <malloc.h>
#include <stdint.h>

int64_t omb_onig_test_heap(void) {
    struct mallinfo2 info = mallinfo2();
    return (int64_t)(info.uordblks + info.hblkhd);
}
#endif
