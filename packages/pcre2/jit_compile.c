// PCRE2's compiler to machine code, without the inline assembly with which sljit asks what the processor can do.
//
// Blood 0.0.25 does not know which other files inline assembly reads. It compiles a C file that holds any anew for
// every program and every package's tests that it links, and this one takes 6 to 8 s. So `cpu_shim.c` asks: that is
// compiled each time too, in no time.
//
// Built with Intel's compiler, sljit calls the functions of two headers for it. Nothing else in PCRE2 or sljit asks for
// that compiler. The headers of the system come first, because they might.
#if defined(__x86_64__)
#include <ctype.h>
#include <limits.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/types.h>
#include <unistd.h>

#include "cpu_shim.h"

#define __INTEL_COMPILER 2021
#define __INTEL_COMPILER_UPDATE 7
// Those two headers hold inline assembly themselves. These names say that they have been read.
#define __CPUID_H
#define __IMMINTRIN_H
#define __cpuidex omb_pcre2_cpuid
#define _xgetbv omb_pcre2_xgetbv
#endif

#include "pcre2-10.50/src/pcre2_jit_compile.c"
