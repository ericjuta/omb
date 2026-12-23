/* Makes the calls of vault_calls.ts through vault_shim.c. */
#include <stdint.h>
#include <stdio.h>
#include <string.h>
int64_t omb_ai_auth_secret_get(const uint8_t *, const uint8_t *, uint8_t *, uint64_t);
int64_t omb_ai_auth_secret_set(const uint8_t *, const uint8_t *, const uint8_t *, uint8_t *, uint64_t);

int main(int argc, char **argv) {
    const uint8_t *service = (const uint8_t *)"sh.omp.agent", *name = (const uint8_t *)"credential-key";
    uint8_t out[4096] = {0};
    int is_set = argc > 1;
    int64_t n = is_set ? omb_ai_auth_secret_set(service, name, (const uint8_t *)argv[1], out, sizeof out) : omb_ai_auth_secret_get(service, name, out, sizeof out);
    if (n == -2) printf("error %s\n", out);
    else if (n == -1) printf("null\n");
    else if (is_set) printf("stored\n");
    else printf("%.*s\n", (int)n, out);
    return 0;
}
