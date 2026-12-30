#ifndef OMB_PCRE2_CPU_SHIM_H
#define OMB_PCRE2_CPU_SHIM_H

// As `__cpuidex` and `_xgetbv` of Intel's compiler.
void omb_pcre2_cpuid(int info[4], int leaf, int subleaf);
unsigned long long omb_pcre2_xgetbv(unsigned int index);

#endif
