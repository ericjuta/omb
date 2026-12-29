// What only the C library knows: locales, its regular expressions, and who is who.
#include "shim.h"

#include <langinfo.h>
#include <locale.h>
#include <pthread.h>
#include <regex.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/utsname.h>
#include <time.h>
#include <unistd.h>
#include <utmpx.h>
#if defined(__APPLE__)
#include <xlocale.h>
#endif

// A copy of the bytes that ends with a zero byte, or NULL.
static char *text_of(const uint8_t *bytes, size_t len) {
    char *text = malloc(len + 1);
    if (text == NULL) return NULL;
    if (len != 0) memcpy(text, bytes, len);
    text[len] = 0;
    return text;
}

// Copies `text` out if it fits; answers its length.
static int64_t give(const char *text, uint8_t *out, size_t room) {
    size_t n = strlen(text);
    if (n <= room) memcpy(out, text, n);
    return (int64_t)n;
}

// ---- Locales ----

static const int MASKS[] = {LC_CTYPE_MASK, LC_TIME_MASK, LC_NUMERIC_MASK, LC_MESSAGES_MASK, LC_MONETARY_MASK};

// A locale with category `mask` of the one named so, or of `C` when the name is empty or unknown.
static locale_t locale_of(int mask, const uint8_t *name, size_t len) {
    locale_t loc = (locale_t)0;
    if (len != 0 && memchr(name, 0, len) == NULL) {
        char *text = text_of(name, len);
        if (text != NULL) loc = newlocale(mask, text, (locale_t)0);
        free(text);
    }
    return loc != (locale_t)0 ? loc : newlocale(mask, "C", (locale_t)0);
}

#define ITEM(name) {#name, name}
static const struct { const char *name; nl_item item; } ITEMS[] = {
    ITEM(CODESET), ITEM(D_T_FMT), ITEM(D_FMT), ITEM(T_FMT), ITEM(RADIXCHAR), ITEM(THOUSEP),
    ITEM(YESEXPR), ITEM(NOEXPR), ITEM(CRNCYSTR), ITEM(ABDAY_1), ITEM(ABDAY_2), ITEM(ABDAY_3),
    ITEM(ABDAY_4), ITEM(ABDAY_5), ITEM(ABDAY_6), ITEM(ABDAY_7), ITEM(DAY_1), ITEM(DAY_2),
    ITEM(DAY_3), ITEM(DAY_4), ITEM(DAY_5), ITEM(DAY_6), ITEM(DAY_7), ITEM(ABMON_1), ITEM(ABMON_2),
    ITEM(ABMON_3), ITEM(ABMON_4), ITEM(ABMON_5), ITEM(ABMON_6), ITEM(ABMON_7), ITEM(ABMON_8),
    ITEM(ABMON_9), ITEM(ABMON_10), ITEM(ABMON_11), ITEM(ABMON_12), ITEM(MON_1), ITEM(MON_2),
    ITEM(MON_3), ITEM(MON_4), ITEM(MON_5), ITEM(MON_6), ITEM(MON_7), ITEM(MON_8), ITEM(MON_9),
    ITEM(MON_10), ITEM(MON_11), ITEM(MON_12), ITEM(T_FMT_AMPM), ITEM(AM_STR), ITEM(PM_STR),
    ITEM(ERA), ITEM(ERA_D_FMT), ITEM(ERA_D_T_FMT), ITEM(ERA_T_FMT), ITEM(ALT_DIGITS),
};

// The text of `<langinfo.h>` item `item`; `-ENOENT` for an unknown one. `category` indexes `MASKS`.
int64_t omb_shell_sys_langinfo(const uint8_t *name, size_t name_len, int32_t category, const uint8_t *item, size_t item_len,
                               uint8_t *out, size_t room) {
    for (size_t i = 0; i < sizeof ITEMS / sizeof *ITEMS; i++) {
        if (strlen(ITEMS[i].name) != item_len || memcmp(ITEMS[i].name, item, item_len) != 0) continue;
        locale_t loc = locale_of(MASKS[category], name, name_len);
        if (loc == (locale_t)0) return -ENOMEM;
        const char *text = nl_langinfo_l(ITEMS[i].item, loc);
        int64_t n = give(text == NULL ? "" : text, out, room);
        freelocale(loc);
        return n;
    }
    return -ENOENT;
}

static void to_tm(struct tm *t, const int32_t *n) {
    t->tm_sec = n[0];
    t->tm_min = n[1];
    t->tm_hour = n[2];
    t->tm_mday = n[3];
    t->tm_mon = n[4];
    t->tm_year = n[5];
    t->tm_wday = n[6];
    t->tm_yday = n[7];
}

#if defined(__APPLE__)
// macOS strftime ignores tm_gmtoff for %z and formats the process timezone instead.
static char *expand_z(const char *fmt, int64_t gmtoff) {
    // Format once, including offsets with more than two digits of hours.
    unsigned long long seconds = gmtoff < 0 ? 0ULL - (uint64_t)gmtoff : (uint64_t)gmtoff;
    char offset[32];
    int n = snprintf(offset, sizeof offset, "%c%02llu%02llu", gmtoff < 0 ? '-' : '+',
                     seconds / 3600, seconds / 60 % 60);
    if (n < 0 || (size_t)n >= sizeof offset) { errno = ENOMEM; return NULL; }

    // Count and copy the same tokens. A %% pair belongs to strftime, as does a final %.
    char *out = NULL;
    for (int pass = 0; pass < 2; pass++) {
        size_t len = 0;
        for (const char *p = fmt; *p;) {
            const char *start = p;
            int zone = 0;
            if (*p++ == '%') {
                while (*p == 'E' || *p == 'O') p++;
                zone = *p == 'z';
                if (*p) p++;
            }
            size_t size = zone ? (size_t)n : (size_t)(p - start);
            if (out) memcpy(out + len, zone ? offset : start, size);
            else if (size >= SIZE_MAX - len) { errno = ENOMEM; return NULL; }
            len += size;
        }
        if (out) out[len] = 0;
        else {
            out = malloc(len + 1);
            if (!out) return NULL;
        }
    }
    return out;
}
#endif

// `strftime` of the time `n` (seconds to day of the year), `gmtoff` seconds east of UTC in `zone`.
int64_t omb_shell_sys_strftime(const uint8_t *name, size_t name_len, const uint8_t *format, size_t format_len, const int32_t *n,
                               int64_t gmtoff, const uint8_t *zone, size_t zone_len, uint8_t *out, size_t room) {
    if (memchr(format, 0, format_len) != NULL || memchr(zone, 0, zone_len) != NULL) return -EINVAL;
    struct tm t = {0};
    to_tm(&t, n);
    char *fmt = text_of(format, format_len), *zone_text = text_of(zone, zone_len);
    locale_t loc = locale_of(LC_TIME_MASK, name, name_len);
    int64_t got = -ENOMEM;
    if (fmt != NULL && zone_text != NULL && loc != (locale_t)0) {
        t.tm_gmtoff = gmtoff;
        t.tm_zone = zone_text;
#if defined(__APPLE__)
        char *expanded = expand_z(fmt, gmtoff);
        if (expanded != NULL) {
            got = (int64_t)strftime_l((char *)out, room, expanded, &t, loc);
            free(expanded);
        }
#else
        got = (int64_t)strftime_l((char *)out, room, fmt, &t, loc);
#endif
    }
    if (loc != (locale_t)0) freelocale(loc);
    free(zone_text);
    free(fmt);
    return got;
}

// `strptime` of `input`: how many bytes it used, or `-ENOMSG` when the format does not match.
int64_t omb_shell_sys_strptime(const uint8_t *name, size_t name_len, const uint8_t *format, size_t format_len, const uint8_t *input,
                               size_t input_len, int32_t *n) {
    char *fmt = text_of(format, format_len), *text = text_of(input, input_len);
    locale_t loc = locale_of(LC_TIME_MASK, name, name_len);
    int64_t used = -ENOMEM;
    if (fmt != NULL && text != NULL && loc != (locale_t)0) {
        struct tm t = {.tm_mday = 1, .tm_isdst = -1};
        locale_t old = uselocale(loc);
        const char *end = strptime(text, fmt, &t);
        uselocale(old);
        used = end == NULL ? -ENOMSG : end - text;
        const int32_t fields[] = {t.tm_sec, t.tm_min, t.tm_hour, t.tm_mday, t.tm_mon, t.tm_year, t.tm_wday, t.tm_yday};
        memcpy(n, fields, sizeof fields);
    }
    if (loc != (locale_t)0) freelocale(loc);
    free(text);
    free(fmt);
    return used;
}

// The collation order of the locale named so, or 0.
int64_t omb_shell_sys_collation_open(const uint8_t *name, size_t len) {
    if (memchr(name, 0, len) != NULL) return 0;
    char *text = text_of(name, len);
    if (text == NULL) return 0;
    locale_t loc = newlocale(LC_COLLATE_MASK, text, (locale_t)0);
    free(text);
    return (int64_t)(intptr_t)loc;
}

void omb_shell_sys_collation_close(int64_t loc) { freelocale((locale_t)(intptr_t)loc); }

// `strxfrm` of `bytes` up to the first zero byte.
int64_t omb_shell_sys_collation_key(int64_t loc, const uint8_t *bytes, size_t len, uint8_t *out, size_t room) {
    char *text = text_of(bytes, len);
    if (text == NULL) return -ENOMEM;
    size_t n = strxfrm_l((char *)out, text, room, (locale_t)(intptr_t)loc);
    free(text);
    return (int64_t)n;
}

// ---- Regular expressions ----

static locale_t utf8_locale, c_locale;

static void make_locales(void) {
    const char *names[] = {"C.UTF-8", "UTF-8", "en_US.UTF-8"};
    for (size_t i = 0; i < 3 && utf8_locale == (locale_t)0; i++) utf8_locale = newlocale(LC_CTYPE_MASK, names[i], (locale_t)0);
    c_locale = newlocale(LC_CTYPE_MASK, "C", (locale_t)0);
}

// Matches the extended expression `pattern` against `subject`, each up to its first zero byte. Answers
// the number of groups with the whole match, and in `spans` begin and end of the first `room / 2`, -1
// for one that took no part; 0 when it does not match; -1 when the pattern is refused and -2 when
// matching failed, with the C library's words for it in `error`.
int64_t omb_shell_sys_regex(const uint8_t *pattern, size_t pattern_len, const uint8_t *subject, size_t subject_len, int32_t icase,
                            int32_t utf8, int64_t *spans, size_t room, uint8_t *error, size_t error_room) {
    static pthread_once_t once = PTHREAD_ONCE_INIT;
    pthread_once(&once, make_locales);
    char *pat = text_of(pattern, pattern_len), *text = text_of(subject, subject_len);
    regmatch_t *found = NULL;
    int64_t result = -2;
    regex_t re;
    locale_t loc = utf8 ? utf8_locale : c_locale;
    locale_t old = loc == (locale_t)0 ? (locale_t)0 : uselocale(loc);
    if (error_room > 0) error[0] = 0;
    if (pat != NULL && text != NULL) {
        int code = regcomp(&re, pat, REG_EXTENDED | (icase ? REG_ICASE : 0));
        if (code != 0) {
            regerror(code, &re, (char *)error, error_room);
            result = -1;
        } else {
            size_t groups = re.re_nsub + 1;
            found = malloc(groups * sizeof *found);
            code = found == NULL ? REG_ESPACE : regexec(&re, text, groups, found, 0);
            if (code == REG_NOMATCH) result = 0;
            else if (code != 0) regerror(code, &re, (char *)error, error_room);
            else {
                result = (int64_t)groups;
                for (size_t i = 0; i < groups && 2 * i + 1 < room; i++) {
                    spans[2 * i] = found[i].rm_so;
                    spans[2 * i + 1] = found[i].rm_eo;
                }
            }
            regfree(&re);
        }
    }
    if (loc != (locale_t)0) uselocale(old);
    free(found);
    free(text);
    free(pat);
    return result;
}

// ---- Who and where ----

// System name, release and machine, each ended by a zero byte.
int64_t omb_shell_sys_uname(uint8_t *out, size_t room) {
    struct utsname u;
    if (uname(&u) != 0) return -errno;
    const char *fields[] = {u.sysname, u.release, u.machine};
    size_t len = 0;
    for (int i = 0; i < 3; i++) {
        size_t n = strlen(fields[i]) + 1;
        if (len + n > room) return -ERANGE;
        memcpy(out + len, fields[i], n);
        len += n;
    }
    return (int64_t)len;
}

// The real, effective and group id, the effective group id, and then the supplementary groups.
// Answers how many there are.
int64_t omb_shell_sys_ids(uint32_t *out, size_t room) {
    if (room < 4) return -EINVAL;
    out[0] = getuid();
    out[1] = geteuid();
    out[2] = getgid();
    out[3] = getegid();
    int groups = getgroups(0, NULL);
    if (groups <= 0) return 4;
    if ((size_t)groups + 4 > room) return groups + 4;
    groups = getgroups((int)(room - 4), out + 4);
    return groups < 0 ? 4 : groups + 4;
}

static size_t put_field(uint8_t *out, size_t room, size_t at, const char *field, size_t size) {
    size_t n = strnlen(field, size);
    if (at + n + 1 <= room) {
        memcpy(out + at, field, n);
        out[at + n] = 0;
    }
    return at + n + 1;
}

// The login sessions: for each its time and then user, terminal and host, each ended by a zero byte.
// Answers the bytes they need.
int64_t omb_shell_sys_logins(uint8_t *out, size_t room) {
    // The walk has one cursor for the whole process.
    static pthread_mutex_t walk = PTHREAD_MUTEX_INITIALIZER;
    size_t at = 0;
    pthread_mutex_lock(&walk);
    setutxent();
    for (struct utmpx *u = getutxent(); u != NULL; u = getutxent()) {
        if (u->ut_type != USER_PROCESS) continue;
        int64_t time = u->ut_tv.tv_sec;
        if (at + 8 <= room) memcpy(out + at, &time, 8);
        at = put_field(out, room, at + 8, u->ut_user, sizeof u->ut_user);
        at = put_field(out, room, at, u->ut_line, sizeof u->ut_line);
        at = put_field(out, room, at, u->ut_host, sizeof u->ut_host);
    }
    endutxent();
    pthread_mutex_unlock(&walk);
    return (int64_t)at;
}
