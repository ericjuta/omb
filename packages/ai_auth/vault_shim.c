/* The desktop's keyring behind `CredentialVault`: macOS Keychain or libsecret, found at the first use.
 *
 * Schema, attributes and label are those of `Bun.secrets` (Bun 1.5.0, `SecretsLinux.cpp`), so that omp and omb share
 * an entry. The declarations are libsecret's and GLib's, written out so that building needs neither. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int64_t failed(const char *why, uint8_t *out, uint64_t cap) {
    snprintf((char *)out, cap, "%s", why);
    return -2;
}

#if defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>

static void wipe(void *p, size_t n) {
    volatile unsigned char *v = p;
    while (n--) *v++ = 0;
}

static int pipe_flags(int fd, int flags) {
    if ((flags & O_CLOEXEC) && fcntl(fd, F_SETFD, FD_CLOEXEC) < 0) return -1;
    if (flags & O_NONBLOCK) {
        int fl = fcntl(fd, F_GETFL);
        if (fl < 0 || fcntl(fd, F_SETFL, fl | O_NONBLOCK) < 0) return -1;
    }
    return 0;
}

static int omb_pipe2(int ends[2], int flags) {
    if (pipe(ends) != 0) return -1;
    if (pipe_flags(ends[0], flags) == 0 && pipe_flags(ends[1], flags) == 0) return 0;
    int error = errno;
    close(ends[0]);
    close(ends[1]);
    errno = error;
    return -1;
}

static int64_t failed_status(OSStatus status, uint8_t *out, uint64_t cap) {
    CFStringRef message = SecCopyErrorMessageString(status, NULL);
    char text[512];
    if (message && CFStringGetCString(message, text, sizeof text, kCFStringEncodingUTF8)) {
        snprintf((char *)out, cap, "Keychain error %d: %s", (int)status, text);
    } else {
        snprintf((char *)out, cap, "Keychain error %d", (int)status);
    }
    if (message) CFRelease(message);
    return -2;
}

/* Search just this keychain when given one. Never fall back to the user's list on failure. */
static CFMutableDictionaryRef keychain_query(SecKeychainRef chain, const char *service, const char *name) {
    CFStringRef svc = CFStringCreateWithCString(NULL, service, kCFStringEncodingUTF8);
    CFStringRef acct = CFStringCreateWithCString(NULL, name, kCFStringEncodingUTF8);
    const void *chains[] = {chain};
    CFArrayRef list = chain ? CFArrayCreate(NULL, chains, 1, &kCFTypeArrayCallBacks) : NULL;
    CFMutableDictionaryRef query = NULL;
    if (svc && acct && (!chain || list)) {
        query = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
        if (query) {
            CFDictionarySetValue(query, kSecClass, kSecClassGenericPassword);
            CFDictionarySetValue(query, kSecAttrService, svc);
            CFDictionarySetValue(query, kSecAttrAccount, acct);
            if (list) CFDictionarySetValue(query, kSecMatchSearchList, list);
        }
    }
    if (list) CFRelease(list);
    if (acct) CFRelease(acct);
    if (svc) CFRelease(svc);
    return query;
}

/* The length, -1 for no such item, or -2 with the reason in `out`. */
static int64_t keychain_get(SecKeychainRef chain, const char *service, const char *name, uint8_t *out, uint64_t cap) {
    CFMutableDictionaryRef query = keychain_query(chain, service, name);
    if (!query) return failed("Keychain allocation failed", out, cap);
    CFDictionarySetValue(query, kSecReturnData, kCFBooleanTrue);
    CFDictionarySetValue(query, kSecMatchLimit, kSecMatchLimitOne);
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching(query, &result);
    CFRelease(query);
    int64_t answer;
    if (status == errSecItemNotFound) answer = -1;
    else if (status != errSecSuccess) answer = failed_status(status, out, cap);
    else if (!result || CFGetTypeID(result) != CFDataGetTypeID()) answer = failed("Keychain returned no data", out, cap);
    else {
        CFDataRef data = (CFDataRef)result;
        CFIndex length = CFDataGetLength(data);
        if ((uint64_t)length > cap) answer = failed("The stored secret is too long", out, cap);
        else {
            if (length) memcpy(out, CFDataGetBytePtr(data), (size_t)length);
            answer = length;
        }
    }
    if (result) CFRelease(result);
    return answer;
}

/* Add needs a full item. Update matches only on the search attributes. */
static int64_t keychain_set(SecKeychainRef chain, const char *service, const char *name, const char *value,
                            uint8_t *out, uint64_t cap) {
    CFMutableDictionaryRef query = keychain_query(chain, service, name);
    if (!query) return failed("Keychain allocation failed", out, cap);
    CFDataRef data = CFDataCreate(NULL, (const UInt8 *)value, (CFIndex)strlen(value));
    CFMutableDictionaryRef item = CFDictionaryCreateMutableCopy(NULL, 0, query);
    OSStatus status = errSecAllocate;
    if (data && item) {
        if (chain) {
            CFDictionaryRemoveValue(item, kSecMatchSearchList);
            CFDictionarySetValue(item, kSecUseKeychain, chain);
        }
        CFDictionarySetValue(item, kSecValueData, data);
        status = SecItemAdd(item, NULL);
        if (status == errSecDuplicateItem) {
            const void *keys[] = {kSecValueData}, *values[] = {data};
            CFDictionaryRef attrs = CFDictionaryCreate(NULL, keys, values, 1, &kCFTypeDictionaryKeyCallBacks,
                                                       &kCFTypeDictionaryValueCallBacks);
            status = attrs ? SecItemUpdate(query, attrs) : errSecAllocate;
            if (attrs) CFRelease(attrs);
        }
    }
    if (item) CFRelease(item);
    if (data) CFRelease(data);
    CFRelease(query);
    return status == errSecSuccess ? 0 : failed_status(status, out, cap);
}

static int64_t secret_get(const char *service, const char *name, uint8_t *out, uint64_t cap) {
    return keychain_get(NULL, service, name, out, cap);
}

static int64_t secret_set(const char *service, const char *name, const char *value, uint8_t *out, uint64_t cap) {
    return keychain_set(NULL, service, name, value, out, cap);
}
#else
#define wipe explicit_bzero

typedef struct {
    uint32_t domain;
    int code;
    char *message;
} GError;

typedef struct {
    const char *name;
    int flags;
    struct {
        const char *name;
        int type;
    } attributes[32];
    int reserved;
    void *reserved1, *reserved2, *reserved3, *reserved4, *reserved5, *reserved6, *reserved7;
} SecretSchema;

static const SecretSchema schema = {"com.oven-sh.bun.Secret", 0, {{"service", 0}, {"account", 0}, {NULL, 0}}, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL};

static void (*error_free)(GError *);
static int (*store_sync)(const SecretSchema *, const char *, const char *, const char *, void *, GError **, ...);
static char *(*lookup_sync)(const SecretSchema *, void *, GError **, ...);
static void (*password_free)(char *);
static int is_loaded;

static void *open_either(const char *name, const char *other) {
    void *lib = dlopen(name, RTLD_LAZY | RTLD_GLOBAL);
    return lib ? lib : dlopen(other, RTLD_LAZY | RTLD_GLOBAL);
}

static void load(void) {
    void *glib = open_either("libglib-2.0.so.0", "libglib-2.0.so");
    void *gobject = open_either("libgobject-2.0.so.0", "libgobject-2.0.so");
    void *secret = glib && gobject ? dlopen("libsecret-1.so.0", RTLD_LAZY | RTLD_LOCAL) : NULL;
    if (!secret) return;
    *(void **)&error_free = dlsym(glib, "g_error_free");
    *(void **)&store_sync = dlsym(secret, "secret_password_store_sync");
    *(void **)&lookup_sync = dlsym(secret, "secret_password_lookup_sync");
    *(void **)&password_free = dlsym(secret, "secret_password_free");
    is_loaded = error_free && store_sync && lookup_sync && password_free;
}

static int available(void) {
    static pthread_once_t once = PTHREAD_ONCE_INIT;
    pthread_once(&once, load);
    return is_loaded;
}

/* Reports `error`, in Bun's words, and frees it. */
static int64_t failed_with(GError *error, uint8_t *out, uint64_t cap) {
    const char *why = error->message ? error->message : "";
    if (error->code) snprintf((char *)out, cap, "%s (code: %d)", why, error->code);
    else failed(why, out, cap);
    error_free(error);
    return -2;
}

/* The secret of `name` in `out`: its length, -1 when there is none, or -2 with the reason in `out`. */
static int64_t secret_get(const char *service, const char *name, uint8_t *out, uint64_t cap) {
    if (!available()) return failed("libsecret not available", out, cap);
    GError *error = NULL;
    char *found = lookup_sync(&schema, NULL, &error, "service", service, "account", name, NULL);
    if (error) {
        if (found) password_free(found);
        return failed_with(error, out, cap);
    }
    if (!found) return -1;
    size_t length = strlen(found);
    int64_t result;
    if (length > cap) {
        result = failed("The stored secret is too long", out, cap);
    } else {
        memcpy(out, found, length);
        result = (int64_t)length;
    }
    explicit_bzero(found, length);
    password_free(found);
    return result;
}

/* Stores `value`: 0, or -2 with the reason in `out`. */
static int64_t secret_set(const char *service, const char *name, const char *value, uint8_t *out, uint64_t cap) {
    if (!available()) return failed("libsecret not available", out, cap);
    char label[256];
    snprintf(label, sizeof label, "%s/%s", service, name);
    GError *error = NULL;
    int stored = store_sync(&schema, NULL, label, value, NULL, &error, "service", service, "account",
                            name, NULL);
    if (error) return failed_with(error, out, cap);
    return stored ? 0 : failed("Failed to store password", out, cap);
}
#endif

/* One call of the keyring. It can last for as long as a password prompt is open, so it has a thread of its own. */
struct secret_call {
    atomic_int is_done;
    int end;
    int64_t result;
    char *service, *name, *value;
    uint8_t out[4096];
};

static void free_call(struct secret_call *c) {
    if (c->value) wipe(c->value, strlen(c->value));
    wipe(c->out, sizeof c->out);
    free(c->service);
    free(c->name);
    free(c->value);
    free(c);
}

static void *run_call(void *arg) {
    struct secret_call *c = arg;
    int end = c->end;
    c->result = c->value ? secret_set(c->service, c->name, c->value, c->out, sizeof c->out)
                         : secret_get(c->service, c->name, c->out, sizeof c->out);
    /* From here on `c` belongs to `omb_ai_auth_secret_finish`. */
    atomic_store(&c->is_done, 1);
    close(end);
    return NULL;
}

/* Begins to read the secret of `name`, or to store `value` when it is not empty. Answers a handle for the other two calls, or
 * `-errno`. `done` gets a descriptor that can be read once the call has ended; the caller closes it. */
int64_t omb_ai_auth_secret_start(const uint8_t *service, const uint8_t *name, const uint8_t *value, int32_t *done) {
    struct secret_call *c = calloc(1, sizeof *c);
    if (!c) return -ENOMEM;
    c->service = strdup((const char *)service);
    c->name = strdup((const char *)name);
    if (value[0]) c->value = strdup((const char *)value);
    int ends[2];
#if defined(__APPLE__)
    if (!c->service || !c->name || (value[0] && !c->value) || omb_pipe2(ends, O_CLOEXEC | O_NONBLOCK) != 0) {
#else
    if (!c->service || !c->name || (value[0] && !c->value) || pipe2(ends, O_CLOEXEC | O_NONBLOCK) != 0) {
#endif
        int why = errno;
        free_call(c);
        return -why;
    }
    c->end = ends[1];
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    /* The program's signals are for its own threads. */
    sigset_t all, old;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, &old);
    pthread_t thread;
    int failed = pthread_create(&thread, &attr, run_call, c);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (failed) {
        close(ends[0]);
        close(ends[1]);
        free_call(c);
        return -failed;
    }
    *done = ends[0];
    return (int64_t)(intptr_t)c;
}

int32_t omb_ai_auth_secret_is_done(int64_t call) { return atomic_load(&((struct secret_call *)(intptr_t)call)->is_done); }

/* What a call that is done came to, as `secret_get` and `secret_set` say it. Frees it. */
int64_t omb_ai_auth_secret_finish(int64_t call, uint8_t *out, uint64_t cap) {
    struct secret_call *c = (struct secret_call *)(intptr_t)call;
    int64_t result = c->result;
    if (cap > sizeof c->out) cap = sizeof c->out;
    memcpy(out, c->out, cap);
    free_call(c);
    return result;
}
