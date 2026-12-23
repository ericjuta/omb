// For the tests: the bytes allocated with `malloc`, in all threads.
#include <malloc.h>
#include <stdint.h>

int64_t omb_onig_test_heap(void) {
    struct mallinfo2 info = mallinfo2();
    return (int64_t)(info.uordblks + info.hblkhd);
}
