// The two questions that sljit asks the processor, for `jit_compile.c`. They need inline assembly.
#if defined(__x86_64__)
#include "cpu_shim.h"

void omb_pcre2_cpuid(int info[4], int leaf, int subleaf) {
    __asm__ __volatile__("cpuid" : "=a"(info[0]), "=b"(info[1]), "=c"(info[2]), "=d"(info[3]) : "0"(leaf), "2"(subleaf));
}

unsigned long long omb_pcre2_xgetbv(unsigned int index) {
    unsigned int low, high;
    __asm__ __volatile__("xgetbv" : "=a"(low), "=d"(high) : "c"(index));
    return (unsigned long long)high << 32 | low;
}
#else
// sljit asks nothing on other processors, and a file must declare something.
typedef int omb_pcre2_no_questions;
#endif
