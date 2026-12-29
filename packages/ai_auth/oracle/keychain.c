/* Standalone: the interaction setting belongs to the whole process.
 * xcrun clang -Wno-deprecated-declarations -framework Security -framework CoreFoundation oracle/keychain.c -o /tmp/omb-probe/keychain
 */
#include "../vault_shim.c"

static int exercise(SecKeychainRef chain) {
    const char *service = "omb-keychain-test", *name = "unit";
    const char first[] = "first", replacement[] = "replacement é";
    uint8_t out[256] = {0};
    if (keychain_get(chain, service, name, out, sizeof out) != -1) return 1;
    if (keychain_set(chain, service, name, first, out, sizeof out) != 0) return 2;
    if (keychain_get(chain, service, name, out, sizeof out) != sizeof first - 1 ||
        memcmp(out, first, sizeof first - 1)) return 3;
    if (keychain_set(chain, service, name, replacement, out, sizeof out) != 0) return 4;
    if (keychain_get(chain, service, name, out, sizeof out) != sizeof replacement - 1 ||
        memcmp(out, replacement, sizeof replacement - 1)) return 5;
    puts("missing, first set/get and replacement set/get passed");

    if (SecKeychainLock(chain) != errSecSuccess) return 6;
    memset(out, 0, sizeof out);
    if (keychain_get(chain, service, name, out, sizeof out) != -2 || !out[0]) return 7;
    printf("locked read: %s\n", (char *)out);
    return 0;
}

int main(void) {
    if (SecKeychainSetUserInteractionAllowed(false) != errSecSuccess) return 1;
    char dir[] = "/tmp/omb-keychain-XXXXXX";
    if (!mkdtemp(dir)) { perror("mkdtemp"); return 1; }
    /* Private keychains, unlike login.keychain, are not added to the search list. */
    char path[sizeof dir + sizeof "/private.keychain"];
    snprintf(path, sizeof path, "%s/private.keychain", dir);
    const char password[] = "only for this test";
    SecKeychainRef chain = NULL;
    OSStatus status = SecKeychainCreate(path, sizeof password - 1, password, false, NULL, &chain);
    int result = 1;
    if (status != errSecSuccess || !chain) {
        fprintf(stderr, "SecKeychainCreate: %d\n", (int)status);
    } else {
        result = exercise(chain);
        if (result) fprintf(stderr, "keychain test failed at step %d\n", result);
        status = SecKeychainDelete(chain);
        if (status != errSecSuccess) {
            fprintf(stderr, "SecKeychainDelete: %d\n", (int)status);
            if (!result) result = 1;
        }
    }
    if (chain) CFRelease(chain);
    if (rmdir(dir) != 0) {
        perror(dir);
        if (!result) result = 1;
    }
    return result;
}
