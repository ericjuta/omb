// Measured spawns: a program run for `time` gets a helper process as its parent, so that the peak
// resident set `wait4` reports is the program's own.
//
// At `execve` the kernel folds the high-water mark of the replaced address space into the process's
// `ru_maxrss`, and no later exec lowers it. A child that execs from this process's address space has
// at least this process's peak. The helper takes that figure on itself: it is exec'd from here and
// makes the program with `vfork` from an address space of a page or two. As GNU time does, it stays
// the program's parent, waits for it, reports its `rusage` and exits as the program did.
//
// The helper is machine code with raw system calls, wrapped at run time in a small ELF image in a
// sealed memfd. Its code is the x86-64 one of oh-my-pi (`sys/spawn/unix/measure.rs`, MIT).
//
// It is started as `time FD PATH ARGV..`, with the program's environment, descriptors, placement and
// signals; `FD` is the write end of a pipe above every descriptor of the program. The helper
// 1. marks `FD` close-on-exec and blocks every signal but `TSTP`, `TTIN` and `TTOU`;
// 2. makes a child that unblocks every signal and execs `PATH`, reporting a failure on a pipe;
// 3. writes the exec's errno, 0 when the program runs, as an `int32_t` to `FD`, and closes every
//    descriptor below it, so that the pipes the program holds end with it;
// 4. waits for the program and writes its `struct rusage`;
// 5. exits with the program's status, or dies of the signal that killed it, without a core dump.
//
// Helper and program share a group. A signal to the group reaches the program; the helper holds it
// blocked and reports once the program is gone. The terminal stops both.
#include "shim.h"

#include <fcntl.h>
#include <sys/mman.h>
#include <unistd.h>
#if defined(__APPLE__)
// The helper is x86-64 Linux machine code; macOS measures plain spawns instead.
int64_t omb_shell_sys_time_helper(void) { return -ENOSYS; }
#else
#include <sys/syscall.h>

#ifndef MFD_EXEC
#define MFD_EXEC 0x0010U
#endif

__asm__(
    ".intel_syntax noprefix\n"
    ".pushsection .rodata.omb_time_helper, \"a\"\n"
    ".globl __omb_time_helper\n"
    ".hidden __omb_time_helper\n"
    "__omb_time_helper:\n"
    // Frame (rbx): exec errno +0, signal set +8, wait status +16, rusage
    // +24, zeroed sigaction (SIG_DFL) +168, zeroed rlimit and empty signal
    // set +200, exec pipe +216.
    "mov r12, rsp\n"
    "and rsp, -16\n"
    "sub rsp, 224\n"
    "mov rbx, rsp\n"
    "mov rdi, rbx\n"
    "xor eax, eax\n"
    "mov ecx, 28\n"
    "rep stosq\n"
    // r13 = FD, parsed from argv[1].
    "mov rsi, [r12 + 16]\n"
    "xor r13d, r13d\n"
    ".Lomb_parse:\n"
    "movzx eax, byte ptr [rsi]\n"
    "test eax, eax\n"
    "jz .Lomb_parsed\n"
    "sub eax, 48\n"
    "imul r13, r13, 10\n"
    "add r13, rax\n"
    "inc rsi\n"
    "jmp .Lomb_parse\n"
    ".Lomb_parsed:\n"
    // fcntl(FD, F_SETFD, FD_CLOEXEC)
    "mov eax, 72\n"
    "mov rdi, r13\n"
    "mov esi, 2\n"
    "mov edx, 1\n"
    "syscall\n"
    // rt_sigprocmask(SIG_BLOCK, all but TSTP, TTIN, TTOU)
    "mov rax, 0xFFFFFFFFFFC7FFFF\n"
    "mov [rbx + 8], rax\n"
    "mov eax, 14\n"
    "xor edi, edi\n"
    "lea rsi, [rbx + 8]\n"
    "xor edx, edx\n"
    "mov r10d, 8\n"
    "syscall\n"
    // pipe2(&exec pipe, O_CLOEXEC): the child's exec closes it
    "mov eax, 293\n"
    "lea rdi, [rbx + 216]\n"
    "mov esi, 0x80000\n"
    "syscall\n"
    "test rax, rax\n"
    "js .Lomb_forkfail\n"
    // vfork
    "mov eax, 58\n"
    "syscall\n"
    "test rax, rax\n"
    "jz .Lomb_child\n"
    "js .Lomb_forkfail\n"
    "mov r14, rax\n"
    // close(write end); read(read end, errno, 4): end of file once the
    // program runs (an emulated vfork may not wait for the exec)
    "mov eax, 3\n"
    "mov edi, dword ptr [rbx + 220]\n"
    "syscall\n"
    "xor eax, eax\n"
    "mov edi, dword ptr [rbx + 216]\n"
    "mov rsi, rbx\n"
    "mov edx, 4\n"
    "syscall\n"
    // write(FD, errno, 4)
    "mov eax, 1\n"
    "mov rdi, r13\n"
    "mov rsi, rbx\n"
    "mov edx, 4\n"
    "syscall\n"
    // close every fd below FD
    "xor r15d, r15d\n"
    ".Lomb_close:\n"
    "cmp r15, r13\n"
    "jae .Lomb_closed\n"
    "mov eax, 3\n"
    "mov rdi, r15\n"
    "syscall\n"
    "inc r15\n"
    "jmp .Lomb_close\n"
    ".Lomb_closed:\n"
    "cmp dword ptr [rbx], 0\n"
    "jne .Lomb_reap\n"
    // wait4(pid, &status, 0, &rusage), again on EINTR
    ".Lomb_wait:\n"
    "mov eax, 61\n"
    "mov rdi, r14\n"
    "lea rsi, [rbx + 16]\n"
    "xor edx, edx\n"
    "lea r10, [rbx + 24]\n"
    "syscall\n"
    "cmp rax, -4\n"
    "je .Lomb_wait\n"
    "cmp rax, r14\n"
    "jne .Lomb_fail\n"
    // write(FD, rusage, 144)
    "mov eax, 1\n"
    "mov rdi, r13\n"
    "lea rsi, [rbx + 24]\n"
    "mov edx, 144\n"
    "syscall\n"
    "mov eax, dword ptr [rbx + 16]\n"
    "mov r15d, eax\n"
    "and r15d, 0x7f\n"
    "jnz .Lomb_die\n"
    // exit_group(WEXITSTATUS)
    "shr eax, 8\n"
    "movzx edi, al\n"
    "mov eax, 231\n"
    "syscall\n"
    ".Lomb_die:\n"
    // prlimit64(0, RLIMIT_CORE, {0, 0}, NULL)
    "mov eax, 302\n"
    "xor edi, edi\n"
    "mov esi, 4\n"
    "lea rdx, [rbx + 200]\n"
    "xor r10d, r10d\n"
    "syscall\n"
    // rt_sigaction(sig, SIG_DFL, NULL, 8)
    "mov eax, 13\n"
    "mov edi, r15d\n"
    "lea rsi, [rbx + 168]\n"
    "xor edx, edx\n"
    "mov r10d, 8\n"
    "syscall\n"
    // kill(getpid(), sig), then unblock it
    "mov eax, 39\n"
    "syscall\n"
    "mov rdi, rax\n"
    "mov esi, r15d\n"
    "mov eax, 62\n"
    "syscall\n"
    "lea ecx, [r15 - 1]\n"
    "mov eax, 1\n"
    "shl rax, cl\n"
    "mov [rbx + 8], rax\n"
    "mov eax, 14\n"
    "mov edi, 1\n"
    "lea rsi, [rbx + 8]\n"
    "xor edx, edx\n"
    "mov r10d, 8\n"
    "syscall\n"
    // Not a deadly signal after all: exit as a shell reports it.
    "lea edi, [r15 + 128]\n"
    "mov eax, 231\n"
    "syscall\n"
    ".Lomb_forkfail:\n"
    "neg eax\n"
    "mov dword ptr [rbx], eax\n"
    "mov eax, 1\n"
    "mov rdi, r13\n"
    "mov rsi, rbx\n"
    "mov edx, 4\n"
    "syscall\n"
    ".Lomb_fail:\n"
    "mov edi, 127\n"
    "mov eax, 231\n"
    "syscall\n"
    // The exec failed: reap the child, then fail.
    ".Lomb_reap:\n"
    "mov eax, 61\n"
    "mov rdi, r14\n"
    "xor esi, esi\n"
    "xor edx, edx\n"
    "xor r10d, r10d\n"
    "syscall\n"
    "cmp rax, -4\n"
    "je .Lomb_reap\n"
    "jmp .Lomb_fail\n"
    // The vfork child: empty mask, execve(argv[2], &argv[3], envp); on
    // failure write the errno to the exec pipe.
    ".Lomb_child:\n"
    "mov eax, 14\n"
    "mov edi, 2\n"
    "lea rsi, [rbx + 200]\n"
    "xor edx, edx\n"
    "mov r10d, 8\n"
    "syscall\n"
    "mov rdi, [r12 + 24]\n"
    "lea rsi, [r12 + 32]\n"
    "mov rax, [r12]\n"
    "lea rdx, [r12 + rax * 8 + 16]\n"
    "mov eax, 59\n"
    "syscall\n"
    "neg eax\n"
    "mov dword ptr [rbx], eax\n"
    "mov eax, 1\n"
    "mov edi, dword ptr [rbx + 220]\n"
    "mov rsi, rbx\n"
    "mov edx, 4\n"
    "syscall\n"
    "mov edi, 127\n"
    "mov eax, 60\n"
    "syscall\n"
    ".globl __omb_time_helper_end\n"
    ".hidden __omb_time_helper_end\n"
    "__omb_time_helper_end:\n"
    ".popsection\n"
    ".att_syntax prefix\n");

extern const uint8_t __omb_time_helper[], __omb_time_helper_end[];

struct image {
    uint8_t ident[16];
    uint16_t type, machine;
    uint32_t version;
    uint64_t entry, segments, sections;
    uint32_t flags;
    uint16_t header_size, segment_size, segment_count, section_size, section_count, names;
    struct segment {
        uint32_t type, flags;
        uint64_t offset, address, physical, file_size, memory_size, align;
    } load, stack;
};

_Static_assert(sizeof(struct image) == 64 + 2 * 56, "an ELF header and two program headers");

// The helper's executable: a sealed memfd closed on exec, or `-errno`.
int64_t omb_shell_sys_time_helper(void) {
    const uint64_t base = 0x400000;
    size_t code = (size_t)(__omb_time_helper_end - __omb_time_helper);
    size_t size = sizeof(struct image) + code;
    struct image image = {
        .ident = {0x7f, 'E', 'L', 'F', 2, 1, 1},
        .type = 2, .machine = 62, .version = 1,
        .entry = base + sizeof image, .segments = 64,
        .header_size = 64, .segment_size = 56, .segment_count = 2,
        .load = {1, 5, 0, base, base, size, size, 0x10000},
        .stack = {0x6474e551, 6, 0, 0, 0, 0, 0, 16},
    };
    long fd = syscall(SYS_memfd_create, "time", MFD_CLOEXEC | MFD_ALLOW_SEALING | MFD_EXEC);
    // Before Linux 6.3 there is no `MFD_EXEC`: every memfd is executable.
    if (fd < 0 && errno == EINVAL) fd = syscall(SYS_memfd_create, "time", MFD_CLOEXEC | MFD_ALLOW_SEALING);
    if (fd < 0) return -errno;
    if (write((int)fd, &image, sizeof image) != (ssize_t)sizeof image
        || write((int)fd, __omb_time_helper, code) != (ssize_t)code
        || fcntl((int)fd, F_ADD_SEALS, F_SEAL_SEAL | F_SEAL_SHRINK | F_SEAL_GROW | F_SEAL_WRITE) != 0) {
        int failed = errno;
        close((int)fd);
        return -failed;
    }
    return fd;
}
#endif
