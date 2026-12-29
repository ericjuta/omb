// What only the C library knows about locales and the utilities need. No call changes the locale of
// the process, and none keeps a pointer after it returns.
#define _GNU_SOURCE
#include <errno.h>
#include <locale.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// The categories in the order of `LocaleSys.loads`.
static const int CATEGORIES[] = {
    LC_CTYPE_MASK, LC_NUMERIC_MASK, LC_TIME_MASK, LC_COLLATE_MASK, LC_MONETARY_MASK, LC_MESSAGES_MASK,
#if !defined(__APPLE__)
    LC_PAPER_MASK, LC_NAME_MASK, LC_ADDRESS_MASK, LC_TELEPHONE_MASK, LC_MEASUREMENT_MASK, LC_IDENTIFICATION_MASK,
#endif
};

// Whether the system has locale `name` for the category with that number.
int32_t omb_builtins_host_locale_loads(const uint8_t *name, size_t len, int32_t category) {
    if (category < 0) return 0;
    if ((size_t)category >= sizeof CATEGORIES / sizeof *CATEGORIES) {
#if defined(__APPLE__)
        if (category < 12) return -ENOTSUP; // The extra GNU categories are not part of LC_ALL.
#endif
        return 0;
    }
    // `newlocale` reads a name with `;` as a list of categories; no single locale is named so.
    if (len != 0 && (memchr(name, 0, len) != NULL || memchr(name, ';', len) != NULL)) return 0;
    char *text = malloc(len + 1);
#if defined(__APPLE__)
    if (text == NULL) return -ENOMEM;
#else
    if (text == NULL) return 0;
#endif
    if (len != 0) memcpy(text, name, len);
    text[len] = 0;
    locale_t found = newlocale(CATEGORIES[category], text, (locale_t)0);
#if defined(__APPLE__)
    int code = errno;
    free(text);
    if (!found) return code == ENOENT ? 0 : -code;
    if (freelocale(found) != 0) return -errno;
#else
    free(text);
    if (found == (locale_t)0) return 0;
    freelocale(found);
#endif
    return 1;
}

// Whether `path` is the `LOCPATH` of this process, where `newlocale` searches; empty is none.
int32_t omb_builtins_host_locale_searches(const uint8_t *path, size_t len) {
    const char *ours = getenv("LOCPATH");
    if (ours == NULL) ours = "";
    return strlen(ours) == len && (len == 0 || memcmp(ours, path, len) == 0);
}
