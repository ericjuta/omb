/* Makes the calls of vault_calls.ts through vault_shim.c. */
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
int64_t omb_ai_auth_secret_start(const uint8_t *, const uint8_t *, const uint8_t *, int32_t *);
int32_t omb_ai_auth_secret_is_done(int64_t);
int64_t omb_ai_auth_secret_finish(int64_t, uint8_t *, uint64_t);

int main(int argc, char **argv) {
    const uint8_t *service = (const uint8_t *)"sh.omp.agent", *name = (const uint8_t *)"credential-key";
    uint8_t out[4096] = {0};
    int is_set = argc > 1;
    struct pollfd done = {.fd = -1, .events = POLLIN};
    int64_t call = omb_ai_auth_secret_start(service, name, (const uint8_t *)(is_set ? argv[1] : ""), &done.fd);
    if (call < 0) return 1;
    while (!omb_ai_auth_secret_is_done(call)) poll(&done, 1, -1);
    int64_t n = omb_ai_auth_secret_finish(call, out, sizeof out);
    if (n == -2) printf("error %s\n", out);
    else if (n == -1) printf("null\n");
    else if (is_set) printf("stored\n");
    else printf("%.*s\n", (int)n, out);
    return 0;
}
