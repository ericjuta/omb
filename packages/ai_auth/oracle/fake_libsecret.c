/* Stands in for libsecret-1.so.0 in vault.sh: writes down what it is asked and keeps one secret in a file.
 * The user's keyring is not involved. */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef struct { unsigned domain; int code; char *message; } GError;
typedef struct { const char *name; int flags; struct { const char *name; int type; } attributes[32]; int reserved; void *more[7]; } Schema;
extern GError *g_error_new_literal(unsigned domain, int code, const char *message);
extern unsigned g_quark_from_string(const char *text);

static void note(const char *what, const Schema *s, const char *collection, const char *label, const char *secret, va_list rest) {
    FILE *log = fopen(getenv("SECRET_LOG"), "a");
    fprintf(log, "%s schema=%s flags=%d", what, s->name, s->flags);
    for (int i = 0; s->attributes[i].name; i++) fprintf(log, " %s:%d", s->attributes[i].name, s->attributes[i].type);
    fprintf(log, " collection=%s label=%s secret=%s", collection ? collection : "-", label ? label : "-", secret ? secret : "-");
    for (const char *name; (name = va_arg(rest, const char *));) fprintf(log, " %s=%s", name, va_arg(rest, const char *));
    fprintf(log, "\n");
    fclose(log);
}

static char *slot(void) {
    static char path[4096];
    snprintf(path, sizeof path, "%s.secret", getenv("SECRET_LOG"));
    return path;
}

int secret_password_store_sync(const Schema *s, const char *collection, const char *label, const char *secret, void *c, GError **error, ...) {
    va_list rest;
    va_start(rest, error);
    note("store", s, collection, label, secret, rest);
    va_end(rest);
    if (!strcmp(secret, "refuse")) {
        *error = g_error_new_literal(g_quark_from_string("fake"), 3, "the collection is locked");
        return 0;
    }
    if (!strcmp(secret, "quiet")) return 0;
    FILE *f = fopen(slot(), "w");
    fputs(secret, f);
    fclose(f);
    return 1;
}

char *secret_password_lookup_sync(const Schema *s, void *c, GError **error, ...) {
    va_list rest;
    va_start(rest, error);
    note("lookup", s, NULL, NULL, NULL, rest);
    va_end(rest);
    FILE *f = fopen(slot(), "r");
    if (!f) return NULL;
    char *text = calloc(1, 8192);
    if (fread(text, 1, 8191, f)) {}
    fclose(f);
    /* As long as a password prompt is open. */
    if (!strcmp(text, "slow")) sleep(1);
    if (!strcmp(text, "broken")) {
        free(text);
        *error = g_error_new_literal(g_quark_from_string("fake"), 4, "no such interface");
        return NULL;
    }
    return text;
}

int secret_password_clear_sync(const Schema *s, void *c, GError **error, ...) { return 0; }
void secret_password_free(char *text) { free(text); }
