/* C behind `omb_openssl`: TLS over buffers in memory, with the system's OpenSSL 3.
 *
 * The library is loaded with dlopen at first use, so a system without it still starts omb and gets a clear message.
 * The declarations below are OpenSSL's, written out so that building needs no OpenSSL headers. `oracle/headers.sh`
 * compiles this file against the real headers and fails on any difference. */
#include <dlfcn.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef OMB_OPENSSL_HEADERS
#include <openssl/err.h>
#include <openssl/pem.h>
#include <openssl/ssl.h>
#include <openssl/x509v3.h>
#define SAME(name, value) _Static_assert((name) == (value), #name)
#else
typedef struct ssl_st SSL;
typedef struct ssl_ctx_st SSL_CTX;
typedef struct ssl_method_st SSL_METHOD;
typedef struct ossl_init_settings_st OPENSSL_INIT_SETTINGS;
typedef struct bio_st BIO;
typedef struct bio_method_st BIO_METHOD;
typedef struct x509_st X509;
typedef struct x509_store_st X509_STORE;
typedef struct x509_store_ctx_st X509_STORE_CTX;
typedef struct X509_VERIFY_PARAM_st X509_VERIFY_PARAM;
typedef struct evp_pkey_st EVP_PKEY;
typedef struct evp_pkey_ctx_st EVP_PKEY_CTX;
typedef struct evp_md_ctx_st EVP_MD_CTX;
typedef struct ossl_lib_ctx_st OSSL_LIB_CTX;
typedef struct ossl_param_st OSSL_PARAM;
typedef int pem_password_cb(char *, int, int, void *);
typedef int (*SSL_verify_cb)(int, X509_STORE_CTX *);
typedef int (*SSL_CTX_alpn_select_cb_func)(SSL *, const unsigned char **, unsigned char *, const unsigned char *,
                                           unsigned int, void *);
#define SAME(name, value) enum { name = (value) }
#endif

SAME(OPENSSL_INIT_NO_ATEXIT, 0x00080000);
SAME(SSL_OP_NO_RENEGOTIATION, 1 << 30);
SAME(SSL_VERIFY_PEER, 1);
SAME(SSL_VERIFY_FAIL_IF_NO_PEER_CERT, 2);
SAME(SSL_ERROR_WANT_READ, 2);
SAME(SSL_ERROR_ZERO_RETURN, 6);
SAME(SSL_CTRL_MODE, 33);
SAME(SSL_MODE_RELEASE_BUFFERS, 16);
SAME(SSL_CTRL_SET_SESS_CACHE_MODE, 44);
SAME(SSL_SESS_CACHE_OFF, 0);
SAME(SSL_CTRL_SET_TLSEXT_HOSTNAME, 55);
SAME(SSL_CTRL_CHAIN_CERT, 89);
SAME(SSL_CTRL_SET_MIN_PROTO_VERSION, 123);
SAME(SSL_CTRL_SET_MAX_PROTO_VERSION, 124);
SAME(SSL_CTRL_GET_MIN_PROTO_VERSION, 130);
SAME(TLSEXT_NAMETYPE_host_name, 0);
SAME(SSL_TLSEXT_ERR_OK, 0);
SAME(SSL_TLSEXT_ERR_ALERT_FATAL, 2);
SAME(SSL_AD_REASON_OFFSET, 1000);
SAME(TLS1_2_VERSION, 0x0303);
SAME(TLS1_3_VERSION, 0x0304);
SAME(BIO_CTRL_PENDING, 10);
SAME(X509_V_OK, 0);
SAME(X509_V_ERR_UNSPECIFIED, 1);
SAME(X509_CHECK_FLAG_NO_PARTIAL_WILDCARDS, 4);
SAME(PEM_R_NO_START_LINE, 108);

#define FUNCTIONS(F)                                                                                                   \
	F(int, OPENSSL_init_ssl, (uint64_t, const OPENSSL_INIT_SETTINGS *))                                            \
	F(const SSL_METHOD *, TLS_client_method, (void))                                                               \
	F(const SSL_METHOD *, TLS_server_method, (void))                                                               \
	F(SSL_CTX *, SSL_CTX_new, (const SSL_METHOD *))                                                                \
	F(void, SSL_CTX_free, (SSL_CTX *))                                                                             \
	F(long, SSL_CTX_ctrl, (SSL_CTX *, int, long, void *))                                                          \
	F(uint64_t, SSL_CTX_set_options, (SSL_CTX *, uint64_t))                                                        \
	F(void, SSL_CTX_set_verify, (SSL_CTX *, int, SSL_verify_cb))                                                   \
	F(int, SSL_CTX_set_default_verify_paths, (SSL_CTX *))                                                          \
	F(X509_STORE *, SSL_CTX_get_cert_store, (const SSL_CTX *))                                                     \
	F(int, SSL_CTX_use_certificate, (SSL_CTX *, X509 *))                                                           \
	F(int, SSL_CTX_use_PrivateKey, (SSL_CTX *, EVP_PKEY *))                                                        \
	F(int, SSL_CTX_check_private_key, (const SSL_CTX *))                                                           \
	F(int, SSL_CTX_set_cipher_list, (SSL_CTX *, const char *))                                                     \
	F(int, SSL_CTX_set_ciphersuites, (SSL_CTX *, const char *))                                                    \
	F(void, SSL_CTX_set_alpn_select_cb, (SSL_CTX *, SSL_CTX_alpn_select_cb_func, void *))                          \
	F(SSL *, SSL_new, (SSL_CTX *))                                                                                 \
	F(void, SSL_free, (SSL *))                                                                                     \
	F(void, SSL_set_bio, (SSL *, BIO *, BIO *))                                                                    \
	F(void, SSL_set_connect_state, (SSL *))                                                                        \
	F(void, SSL_set_accept_state, (SSL *))                                                                         \
	F(long, SSL_ctrl, (SSL *, int, long, void *))                                                                  \
	F(int, SSL_set_alpn_protos, (SSL *, const unsigned char *, unsigned int))                                      \
	F(X509_VERIFY_PARAM *, SSL_get0_param, (SSL *))                                                                \
	F(int, SSL_do_handshake, (SSL *))                                                                              \
	F(int, SSL_read, (SSL *, void *, int))                                                                         \
	F(int, SSL_write, (SSL *, const void *, int))                                                                  \
	F(int, SSL_shutdown, (SSL *))                                                                                  \
	F(int, SSL_renegotiate, (SSL *))                                                                               \
	F(int, SSL_get_error, (const SSL *, int))                                                                      \
	F(long, SSL_get_verify_result, (const SSL *))                                                                  \
	F(X509 *, SSL_get1_peer_certificate, (const SSL *))                                                            \
	F(void, SSL_get0_alpn_selected, (const SSL *, const unsigned char **, unsigned int *))                         \
	F(int, SSL_version, (const SSL *))                                                                             \
	F(int, SSL_set_ex_data, (SSL *, int, void *))                                                                  \
	F(void *, SSL_get_ex_data, (const SSL *, int))                                                                 \
	F(int, SSL_get_ex_data_X509_STORE_CTX_idx, (void))                                                             \
	F(void *, X509_STORE_CTX_get_ex_data, (const X509_STORE_CTX *, int))                                           \
	F(int, X509_STORE_CTX_get_error, (const X509_STORE_CTX *))                                                     \
	F(int, X509_STORE_CTX_get_error_depth, (const X509_STORE_CTX *))                                               \
	F(int, X509_STORE_add_cert, (X509_STORE *, X509 *))                                                            \
	F(void, X509_VERIFY_PARAM_set_hostflags, (X509_VERIFY_PARAM *, unsigned int))                                  \
	F(int, X509_VERIFY_PARAM_set1_host, (X509_VERIFY_PARAM *, const char *, size_t))                               \
	F(int, X509_VERIFY_PARAM_set1_ip_asc, (X509_VERIFY_PARAM *, const char *))                                     \
	F(const char *, X509_verify_cert_error_string, (long))                                                         \
	F(void, X509_free, (X509 *))                                                                                   \
	F(void, EVP_PKEY_free, (EVP_PKEY *))                                                                           \
	F(X509 *, PEM_read_bio_X509, (BIO *, X509 **, pem_password_cb *, void *))                                      \
	F(EVP_PKEY *, PEM_read_bio_PrivateKey, (BIO *, EVP_PKEY **, pem_password_cb *, void *))                        \
	F(EVP_PKEY *, d2i_AutoPrivateKey, (EVP_PKEY **, const unsigned char **, long))                                 \
	F(EVP_PKEY *, d2i_PUBKEY, (EVP_PKEY **, const unsigned char **, long))                                         \
	F(int, i2d_PrivateKey, (const EVP_PKEY *, unsigned char **))                                                   \
	F(EVP_PKEY *, EVP_PKEY_Q_keygen, (OSSL_LIB_CTX *, const char *, const char *, ...))                            \
	F(int, EVP_PKEY_is_a, (const EVP_PKEY *, const char *))                                                        \
	F(EVP_PKEY_CTX *, EVP_PKEY_CTX_new_from_pkey, (OSSL_LIB_CTX *, EVP_PKEY *, const char *))                      \
	F(void, EVP_PKEY_CTX_free, (EVP_PKEY_CTX *))                                                                   \
	F(int, EVP_PKEY_check, (EVP_PKEY_CTX *))                                                                       \
	F(EVP_MD_CTX *, EVP_MD_CTX_new, (void))                                                                        \
	F(void, EVP_MD_CTX_free, (EVP_MD_CTX *))                                                                       \
	F(int, EVP_DigestSignInit_ex,                                                                                  \
	  (EVP_MD_CTX *, EVP_PKEY_CTX **, const char *, OSSL_LIB_CTX *, const char *, EVP_PKEY *, const OSSL_PARAM *))  \
	F(int, EVP_DigestSign, (EVP_MD_CTX *, unsigned char *, size_t *, const unsigned char *, size_t))               \
	F(int, EVP_DigestVerifyInit_ex,                                                                                \
	  (EVP_MD_CTX *, EVP_PKEY_CTX **, const char *, OSSL_LIB_CTX *, const char *, EVP_PKEY *, const OSSL_PARAM *))  \
	F(int, EVP_DigestVerify, (EVP_MD_CTX *, const unsigned char *, size_t, const unsigned char *, size_t))         \
	F(void, OPENSSL_cleanse, (void *, size_t))                                                                     \
	F(BIO *, BIO_new, (const BIO_METHOD *))                                                                        \
	F(BIO *, BIO_new_mem_buf, (const void *, int))                                                                 \
	F(const BIO_METHOD *, BIO_s_mem, (void))                                                                       \
	F(int, BIO_free, (BIO *))                                                                                      \
	F(int, BIO_read, (BIO *, void *, int))                                                                         \
	F(int, BIO_write, (BIO *, const void *, int))                                                                  \
	F(long, BIO_ctrl, (BIO *, int, long, void *))                                                                  \
	F(unsigned long, ERR_get_error, (void))                                                                        \
	F(unsigned long, ERR_peek_last_error, (void))                                                                  \
	F(void, ERR_clear_error, (void))                                                                               \
	F(const char *, ERR_reason_error_string, (unsigned long))

/* Every call goes through this table. */
#define SLOT(result, name, arguments) result(*name) arguments;
static struct { FUNCTIONS(SLOT) } lib;

#ifdef OMB_OPENSSL_HEADERS
#define CHECK(result, name, arguments)                                                                                 \
	_Static_assert(__builtin_types_compatible_p(result(*) arguments, __typeof__(&name)), #name);
FUNCTIONS(CHECK)
#endif

/* Reasons of SSL and PEM errors are the low bits; system errors have the top bit. */
static int reason_of(unsigned long error) { return error & 0x80000000UL ? 0 : (int)(error & 0x7fffff); }

/* ---- Loading ---- */

static pthread_once_t load_once = PTHREAD_ONCE_INIT;
static char load_error[300];

static void load(void) {
#if defined(__APPLE__)
	static const char *const NAMES[] = {
		"libssl.3.dylib",
		"/opt/homebrew/lib/libssl.3.dylib",
		"/opt/homebrew/opt/openssl@3/lib/libssl.3.dylib",
		"/usr/local/lib/libssl.3.dylib",
		"/usr/local/opt/openssl@3/lib/libssl.3.dylib",
	};
	const char *library = "libssl";
	void *handle = NULL;
	for (size_t i = 0; i < sizeof NAMES / sizeof *NAMES && !handle; i++) handle = dlopen(NAMES[i], RTLD_NOW | RTLD_LOCAL);
#else
	const char *library = "libssl.so.3";
	void *handle = dlopen(library, RTLD_NOW | RTLD_LOCAL);
#endif
	if (!handle) {
		const char *why = dlerror();
		snprintf(load_error, sizeof load_error, "%s", why ? why : "dlopen failed");
		return;
	}
	/* Looking in libssl also looks in the libcrypto it is linked with. */
#define FIND(result, name, arguments)                                                                                  \
	if (!(*(void **)&lib.name = dlsym(handle, #name))) {                                                           \
		snprintf(load_error, sizeof load_error, "%s has no %s", library, #name);                          \
		return;                                                                                                \
	}
	FUNCTIONS(FIND)
	/* Threads may still be in a request while the process exits, so OpenSSL must not tear itself down then. */
	if (!lib.OPENSSL_init_ssl(OPENSSL_INIT_NO_ATEXIT, NULL)) {
		unsigned long error = lib.ERR_get_error();
		const char *why = lib.ERR_reason_error_string(error);
		snprintf(load_error, sizeof load_error, "it does not start: %s", why ? why : "no reason given");
	}
}

static int32_t copy_text(const char *text, uint8_t *out, size_t room) {
	size_t n = strlen(text);
	if (n > room) n = room;
	memcpy(out, text, n);
	return (int32_t)n;
}

/* Loads the library once. Returns 0, or the length of the reason why that failed, in `out`. */
int32_t omb_openssl_load(uint8_t *out, size_t room) {
	pthread_once(&load_once, load);
	return copy_text(load_error, out, room);
}

/* ---- Contexts: the settings that connections share ---- */

/* How many contexts and connections exist, for the tests that look for leaks. */
static atomic_long live;

int64_t omb_openssl_live(void) { return atomic_load(&live); }

typedef struct {
	SSL_CTX *ctx;
	atomic_int uses;
	int server;
	/* What a server chooses, as a length and a name. */
	unsigned char alpn[256];
	unsigned int alpn_len;
} context;

typedef struct {
	SSL *ssl;
	/* Bytes from and for the peer. The SSL owns both. */
	BIO *in, *out;
	context *shared;
	/* The first certificate error, and how deep in the chain. */
	int verify, depth;
	unsigned long error;
	int done, dead;
} conn;

/* Never asks for a password: the default would read one from the terminal. */
static int no_password(char *out, int room, int writing, void *arg) {
	(void)out, (void)room, (void)writing, (void)arg;
	return -1;
}

static BIO *reader(const uint8_t *text, size_t len) {
	return len > 0 && len <= INT32_MAX ? lib.BIO_new_mem_buf(text, (int)len) : NULL;
}

static int add_roots(SSL_CTX *ctx, const uint8_t *text, size_t len) {
	BIO *bio = reader(text, len);
	int count = 0, ok = bio != NULL;
	X509 *x;
	while (ok && (x = lib.PEM_read_bio_X509(bio, NULL, no_password, NULL))) {
		ok = lib.X509_STORE_add_cert(lib.SSL_CTX_get_cert_store(ctx), x) == 1;
		lib.X509_free(x);
		count++;
	}
	/* The end of the text is an error like any other; a broken certificate is another one. */
	ok = ok && count > 0 && reason_of(lib.ERR_peek_last_error()) == PEM_R_NO_START_LINE;
	if (bio) lib.BIO_free(bio);
	return ok;
}

/* The certificate itself, and then those of the authorities between it and a root. */
static int use_chain(SSL_CTX *ctx, const uint8_t *text, size_t len) {
	BIO *bio = reader(text, len);
	int count = 0, ok = bio != NULL;
	X509 *x;
	while (ok && (x = lib.PEM_read_bio_X509(bio, NULL, no_password, NULL))) {
		ok = (count++ == 0 ? lib.SSL_CTX_use_certificate(ctx, x)
		                   : lib.SSL_CTX_ctrl(ctx, SSL_CTRL_CHAIN_CERT, 1, x)) == 1;
		lib.X509_free(x);
	}
	ok = ok && count > 0 && reason_of(lib.ERR_peek_last_error()) == PEM_R_NO_START_LINE;
	if (bio) lib.BIO_free(bio);
	return ok;
}

/* 1, 0 for a key that cannot be read, -1 for one of another certificate. */
static int use_key(SSL_CTX *ctx, const uint8_t *text, size_t len) {
	BIO *bio = reader(text, len);
	EVP_PKEY *key = bio ? lib.PEM_read_bio_PrivateKey(bio, NULL, no_password, NULL) : NULL;
	int result = 0;
	if (key) result = lib.SSL_CTX_use_PrivateKey(ctx, key) == 1 && lib.SSL_CTX_check_private_key(ctx) == 1 ? 1 : -1;
	lib.EVP_PKEY_free(key);
	if (bio) lib.BIO_free(bio);
	return result;
}

/* Keeps the first error of a certificate check, whose result it does not change. */
static int note_verify(int ok, X509_STORE_CTX *store) {
	if (!ok) {
		SSL *ssl = lib.X509_STORE_CTX_get_ex_data(store, lib.SSL_get_ex_data_X509_STORE_CTX_idx());
		conn *c = ssl ? lib.SSL_get_ex_data(ssl, 0) : NULL;
		if (c && c->verify == X509_V_OK) {
			c->verify = lib.X509_STORE_CTX_get_error(store);
			c->depth = lib.X509_STORE_CTX_get_error_depth(store);
		}
	}
	return ok;
}

static int choose_alpn(SSL *ssl, const unsigned char **out, unsigned char *out_len, const unsigned char *in,
                       unsigned int in_len, void *arg) {
	context *c = arg;
	(void)ssl;
	for (unsigned int i = 0; i < in_len; i += in[i] + 1u) {
		if (in[i] + 1u == c->alpn_len && i + c->alpn_len <= in_len && !memcmp(in + i, c->alpn, c->alpn_len)) {
			*out = in + i + 1;
			*out_len = in[i];
			return SSL_TLSEXT_ERR_OK;
		}
	}
	return SSL_TLSEXT_ERR_ALERT_FATAL;
}

static int32_t release(context *c) {
	if (atomic_fetch_sub(&c->uses, 1) == 1) {
		lib.SSL_CTX_free(c->ctx);
		free(c);
		atomic_fetch_sub(&live, 1);
	}
	return 0;
}

static context *new_context(int server) {
	lib.ERR_clear_error();
	context *c = calloc(1, sizeof *c);
	if (!c) return NULL;
	c->ctx = lib.SSL_CTX_new(server ? lib.TLS_server_method() : lib.TLS_client_method());
	if (!c->ctx) {
		free(c);
		return NULL;
	}
	atomic_store(&c->uses, 1);
	atomic_fetch_add(&live, 1);
	c->server = server;
	/* The system's own configuration may ask for more than TLS 1.2, never for less. */
	if (lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_GET_MIN_PROTO_VERSION, 0, NULL) < TLS1_2_VERSION)
		lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_SET_MIN_PROTO_VERSION, TLS1_2_VERSION, NULL);
	lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_SET_SESS_CACHE_MODE, SSL_SESS_CACHE_OFF, NULL);
	lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_MODE, SSL_MODE_RELEASE_BUFFERS, NULL);
	return c;
}

/* What `omb_openssl_client` and `omb_openssl_server` give in place of a context. */
enum { BAD_LIBRARY = -1, BAD_ROOTS = -2, BAD_CERTIFICATE = -3, BAD_KEY = -4, OTHER_KEY = -5, BAD_CIPHERS = -6 };

static int64_t refuse(context *c, int64_t why) {
	if (c) release(c);
	lib.ERR_clear_error();
	return why;
}

/* Settings of clients. Each text is empty for none: authorities besides the system's, a certificate with its key, and
 * ciphers for TLS 1.2 and for TLS 1.3, which end with a zero byte. */
int64_t omb_openssl_client(const uint8_t *roots, size_t roots_len, const uint8_t *cert, size_t cert_len,
                           const uint8_t *key, size_t key_len, const uint8_t *old, size_t old_len, const uint8_t *now,
                           size_t now_len) {
	context *c = new_context(0);
	if (!c || !lib.SSL_CTX_set_default_verify_paths(c->ctx)) return refuse(c, BAD_LIBRARY);
	/* No caller can turn this off. */
	lib.SSL_CTX_set_verify(c->ctx, SSL_VERIFY_PEER, note_verify);
	lib.SSL_CTX_set_options(c->ctx, SSL_OP_NO_RENEGOTIATION);
	if (roots_len > 0 && !add_roots(c->ctx, roots, roots_len)) return refuse(c, BAD_ROOTS);
	if (cert_len > 0) {
		if (!use_chain(c->ctx, cert, cert_len)) return refuse(c, BAD_CERTIFICATE);
		int used = use_key(c->ctx, key, key_len);
		if (used != 1) return refuse(c, used == 0 ? BAD_KEY : OTHER_KEY);
	}
	if (old_len > 1 && !lib.SSL_CTX_set_cipher_list(c->ctx, (const char *)old)) return refuse(c, BAD_CIPHERS);
	if (now_len > 1 && !lib.SSL_CTX_set_ciphersuites(c->ctx, (const char *)now)) return refuse(c, BAD_CIPHERS);
	/* Ciphers of one version only leave the other version out, as in Node. */
	if (old_len > 1 && now_len <= 1) lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_SET_MAX_PROTO_VERSION, TLS1_2_VERSION, NULL);
	if (now_len > 1 && old_len <= 1) lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_SET_MIN_PROTO_VERSION, TLS1_3_VERSION, NULL);
	lib.ERR_clear_error();
	return (int64_t)(intptr_t)c;
}

/* Settings of a server. With `clients`, it asks for a certificate from one of these authorities. */
int64_t omb_openssl_server(const uint8_t *cert, size_t cert_len, const uint8_t *key, size_t key_len,
                           const uint8_t *clients, size_t clients_len, const uint8_t *alpn, size_t alpn_len,
                           int32_t newest) {
	context *c = new_context(1);
	if (!c) return refuse(c, BAD_LIBRARY);
	if (!use_chain(c->ctx, cert, cert_len)) return refuse(c, BAD_CERTIFICATE);
	int used = use_key(c->ctx, key, key_len);
	if (used != 1) return refuse(c, used == 0 ? BAD_KEY : OTHER_KEY);
	if (clients_len > 0) {
		if (!add_roots(c->ctx, clients, clients_len)) return refuse(c, BAD_ROOTS);
		lib.SSL_CTX_set_verify(c->ctx, SSL_VERIFY_PEER | SSL_VERIFY_FAIL_IF_NO_PEER_CERT, note_verify);
	}
	if (alpn_len > 0 && alpn_len <= sizeof c->alpn) {
		memcpy(c->alpn, alpn, alpn_len);
		c->alpn_len = (unsigned int)alpn_len;
		lib.SSL_CTX_set_alpn_select_cb(c->ctx, choose_alpn, c);
	}
	if (newest) lib.SSL_CTX_ctrl(c->ctx, SSL_CTRL_SET_MAX_PROTO_VERSION, newest, NULL);
	lib.ERR_clear_error();
	return (int64_t)(intptr_t)c;
}

/* One more user of a context. Each one releases it. */
void omb_openssl_context_share(int64_t handle) { atomic_fetch_add(&((context *)(intptr_t)handle)->uses, 1); }

void omb_openssl_context_free(int64_t handle) { release((context *)(intptr_t)handle); }

/* ---- Connections ---- */

void omb_openssl_free(int64_t handle) {
	conn *c = (conn *)(intptr_t)handle;
	lib.SSL_free(c->ssl);
	release(c->shared);
	free(c);
	atomic_fetch_sub(&live, 1);
	lib.ERR_clear_error();
}

/* A connection in the state before its handshake, or 0. A client names its server: `name` ends with a zero byte, and is an
 * address when `is_ip` is set. */
int64_t omb_openssl_new(int64_t shared, const uint8_t *name, size_t name_len, int32_t is_ip, const uint8_t *alpn,
                        size_t alpn_len) {
	context *shared_context = (context *)(intptr_t)shared;
	lib.ERR_clear_error();
	conn *c = calloc(1, sizeof *c);
	SSL *ssl = c ? lib.SSL_new(shared_context->ctx) : NULL;
	BIO *in = ssl ? lib.BIO_new(lib.BIO_s_mem()) : NULL, *out = in ? lib.BIO_new(lib.BIO_s_mem()) : NULL;
	if (!out) {
		if (in) lib.BIO_free(in);
		lib.SSL_free(ssl);
		free(c);
		return 0;
	}
	lib.SSL_set_bio(ssl, in, out);
	*c = (conn){.ssl = ssl, .in = in, .out = out, .shared = shared_context};
	omb_openssl_context_share(shared);
	atomic_fetch_add(&live, 1);
	int ok = lib.SSL_set_ex_data(ssl, 0, c) == 1;
	if (shared_context->server) {
		lib.SSL_set_accept_state(ssl);
	} else {
		lib.SSL_set_connect_state(ssl);
		/* Without a name OpenSSL checks none, and one that starts with a dot stands for all names below it. */
		ok = ok && name_len > 1 && name[0] != '.' && strlen((const char *)name) == name_len - 1;
		X509_VERIFY_PARAM *param = lib.SSL_get0_param(ssl);
		lib.X509_VERIFY_PARAM_set_hostflags(param, X509_CHECK_FLAG_NO_PARTIAL_WILDCARDS);
		if (is_ip)
			ok = ok && lib.X509_VERIFY_PARAM_set1_ip_asc(param, (const char *)name) == 1;
		else
			ok = ok && lib.X509_VERIFY_PARAM_set1_host(param, (const char *)name, name_len - 1) == 1 &&
			     lib.SSL_ctrl(ssl, SSL_CTRL_SET_TLSEXT_HOSTNAME, TLSEXT_NAMETYPE_host_name, (void *)name) == 1;
		/* This one gives 0 when it works. */
		if (alpn_len > 0) ok = ok && lib.SSL_set_alpn_protos(ssl, alpn, (unsigned int)alpn_len) == 0;
	}
	if (!ok) {
		omb_openssl_free((int64_t)(intptr_t)c);
		return 0;
	}
	return (int64_t)(intptr_t)c;
}

/* Hands over bytes from the peer. Returns 0 without memory. */
int32_t omb_openssl_feed(int64_t handle, const uint8_t *bytes, size_t len) {
	conn *c = (conn *)(intptr_t)handle;
	while (len > 0) {
		int n = len > 1 << 30 ? 1 << 30 : (int)len;
		if (lib.BIO_write(c->in, bytes, n) != n) return 0;
		bytes += n;
		len -= (size_t)n;
	}
	return 1;
}

static BIO *side(conn *c, int32_t incoming) { return incoming ? c->in : c->out; }

/* How many bytes wait for the peer, or, with `incoming`, came from it and are not read yet. */
int64_t omb_openssl_pending(int64_t handle, int32_t incoming) {
	return lib.BIO_ctrl(side((conn *)(intptr_t)handle, incoming), BIO_CTRL_PENDING, 0, NULL);
}

int32_t omb_openssl_drain(int64_t handle, int32_t incoming, uint8_t *out, size_t room) {
	int n = lib.BIO_read(side((conn *)(intptr_t)handle, incoming), out, room > 1 << 30 ? 1 << 30 : (int)room);
	return n > 0 ? n : 0;
}

/* What a call came to. */
enum { FAILED = 0, FINE = 1, WANTS_MORE = 2, CLOSED = 3 };

static int32_t settle(conn *c, int result) {
	switch (lib.SSL_get_error(c->ssl, result)) {
	case SSL_ERROR_WANT_READ: return WANTS_MORE;
	case SSL_ERROR_ZERO_RETURN: return CLOSED;
	}
	/* The last error is the one of TLS itself; those before it are of the parts it used. */
	c->error = lib.ERR_peek_last_error();
	c->dead = 1;
	lib.ERR_clear_error();
	return FAILED;
}

int32_t omb_openssl_handshake(int64_t handle) {
	conn *c = (conn *)(intptr_t)handle;
	if (c->dead) return FAILED;
	lib.ERR_clear_error();
	int result = lib.SSL_do_handshake(c->ssl);
	if (result != 1) return settle(c, result);
	if (!c->shared->server && !c->done) {
		/* OpenSSL has checked the certificate by now. This makes sure that there was one. */
		X509 *peer = lib.SSL_get1_peer_certificate(c->ssl);
		long verified = lib.SSL_get_verify_result(c->ssl);
		if (!peer || verified != X509_V_OK) {
			c->verify = verified != X509_V_OK ? (int)verified : X509_V_ERR_UNSPECIFIED;
			c->dead = 1;
			lib.X509_free(peer);
			return FAILED;
		}
		lib.X509_free(peer);
	}
	c->done = 1;
	return FINE;
}

/* Decrypts into `out`. `moved` gets the count when the result is FINE. */
int32_t omb_openssl_read(int64_t handle, uint8_t *out, size_t room, uint64_t *moved) {
	conn *c = (conn *)(intptr_t)handle;
	if (c->dead || !c->done) return FAILED;
	lib.ERR_clear_error();
	int n = lib.SSL_read(c->ssl, out, room > 1 << 30 ? 1 << 30 : (int)room);
	if (n <= 0) return settle(c, n);
	moved[0] = (uint64_t)n;
	return FINE;
}

/* Encrypts all of `bytes`. */
int32_t omb_openssl_write(int64_t handle, const uint8_t *bytes, size_t len) {
	conn *c = (conn *)(intptr_t)handle;
	if (c->dead || !c->done) return FAILED;
	lib.ERR_clear_error();
	while (len > 0) {
		int n = lib.SSL_write(c->ssl, bytes, len > 1 << 30 ? 1 << 30 : (int)len);
		if (n <= 0) {
			settle(c, n);
			c->dead = 1;
			return FAILED;
		}
		bytes += n;
		len -= (size_t)n;
	}
	return FINE;
}

/* Tells the peer that no more comes, when the connection is in a state to say so. */
void omb_openssl_goodbye(int64_t handle) {
	conn *c = (conn *)(intptr_t)handle;
	if (c->dead || !c->done) return;
	lib.SSL_shutdown(c->ssl);
	lib.ERR_clear_error();
}

/* A server asks for another handshake in TLS 1.2. For the tests: a client here refuses that. */
int32_t omb_openssl_renegotiate(int64_t handle) {
	conn *c = (conn *)(intptr_t)handle;
	lib.ERR_clear_error();
	int ok = lib.SSL_renegotiate(c->ssl) == 1 && lib.SSL_do_handshake(c->ssl) == 1;
	lib.ERR_clear_error();
	return ok;
}

/* The version of the protocol, such as 0x0304. */
int32_t omb_openssl_version(int64_t handle) { return lib.SSL_version(((conn *)(intptr_t)handle)->ssl); }

int32_t omb_openssl_alpn(int64_t handle, uint8_t *out, size_t room) {
	const unsigned char *name = NULL;
	unsigned int len = 0;
	lib.SSL_get0_alpn_selected(((conn *)(intptr_t)handle)->ssl, &name, &len);
	if (len > room) return 0;
	if (len > 0) memcpy(out, name, len);
	return (int32_t)len;
}

/* Why a call failed. `numbers` gets the certificate error or 0, its depth, the peer's alert or -1, and whether the
 * handshake was complete; `out` gets OpenSSL's text for it, whose length is returned. */
int32_t omb_openssl_fault(int64_t handle, int32_t *numbers, uint8_t *out, size_t room) {
	conn *c = (conn *)(intptr_t)handle;
	int reason = reason_of(c->error);
	numbers[0] = c->verify;
	numbers[1] = c->depth;
	numbers[2] = reason >= SSL_AD_REASON_OFFSET && reason < SSL_AD_REASON_OFFSET + 256 ? reason - SSL_AD_REASON_OFFSET : -1;
	numbers[3] = c->done;
	const char *text = c->verify != X509_V_OK ? lib.X509_verify_cert_error_string(c->verify)
	                   : c->error             ? lib.ERR_reason_error_string(c->error)
	                                          : NULL;
	return copy_text(text ? text : "", out, room);
}

/* ---- Signatures ---- */

/* What the calls below give when they do not succeed. */
enum { SIGN_FAILED = -1, SIGN_BAD_KEY = -2, SIGN_OTHER_TYPE = -3, SIGN_NOT_A_PAIR = -4 };

/* Signs with SHA-256. Returns the length of the signature in `out`, or SIGN_FAILED. */
static int32_t sign_sha256(EVP_PKEY *key, const uint8_t *data, size_t len, uint8_t *out, size_t room) {
	EVP_MD_CTX *ctx = lib.EVP_MD_CTX_new();
	size_t n = room;
	int ok = ctx && lib.EVP_DigestSignInit_ex(ctx, NULL, "SHA256", NULL, NULL, key, NULL) == 1 &&
	         lib.EVP_DigestSign(ctx, out, &n, data, len) == 1;
	lib.EVP_MD_CTX_free(ctx);
	lib.ERR_clear_error();
	return ok ? (int32_t)n : SIGN_FAILED;
}

/* Whether the numbers of a key pair belong together. */
static int is_sound(EVP_PKEY *key) {
	EVP_PKEY_CTX *ctx = lib.EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
	int ok = ctx && lib.EVP_PKEY_check(ctx) == 1;
	lib.EVP_PKEY_CTX_free(ctx);
	return ok;
}

/* RSASSA-PKCS1-v1_5 with SHA-256, by the RSA key in a PEM text. Returns the length of the signature. */
int32_t omb_openssl_sign_rs256(const uint8_t *pem, size_t pem_len, const uint8_t *data, size_t len, uint8_t *out,
                               size_t room) {
	lib.ERR_clear_error();
	BIO *bio = reader(pem, pem_len);
	EVP_PKEY *key = bio ? lib.PEM_read_bio_PrivateKey(bio, NULL, no_password, NULL) : NULL;
	if (bio) lib.BIO_free(bio);
	int32_t n = !key ? SIGN_BAD_KEY : !lib.EVP_PKEY_is_a(key, "RSA") ? SIGN_OTHER_TYPE : 0;
	/* Reading a key does not notice a damaged number in it. The check takes a while, but a token lasts for an hour. */
	if (n == 0) n = is_sound(key) ? sign_sha256(key, data, len, out, room) : SIGN_NOT_A_PAIR;
	lib.EVP_PKEY_free(key);
	lib.ERR_clear_error();
	return n;
}

/* A P-256 key as i2d_PrivateKey writes it (RFC 5915), with 32 bytes for the private number and 64 for the point. */
enum { P256_PRIVATE = 7, P256_POINT = 57, P256_DER = 121 };
static const unsigned char P256_KEY[P256_DER] = {
	0x30, 0x77, 0x02, 0x01, 0x01, 0x04, 0x20,
	[39] = 0xa0, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0xa1, 0x44, 0x03, 0x42, 0x00, 0x04,
};
/* A public P-256 key (RFC 5480), whose last 64 bytes are the point. */
static const unsigned char P256_PUBLIC[27] = {
	0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06,
	0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
};

/* The key pair, unchecked but for the point being on the curve. NULL without one. */
static EVP_PKEY *p256_pair(const uint8_t *secret, const uint8_t *point) {
	unsigned char der[P256_DER];
	memcpy(der, P256_KEY, sizeof der);
	memcpy(der + P256_PRIVATE, secret, 32);
	memcpy(der + P256_POINT, point, 64);
	const unsigned char *at = der;
	EVP_PKEY *key = lib.d2i_AutoPrivateKey(NULL, &at, sizeof der);
	lib.OPENSSL_cleanse(der, sizeof der);
	return key;
}

static EVP_PKEY *p256_public(const uint8_t *point) {
	unsigned char der[sizeof P256_PUBLIC + 64];
	memcpy(der, P256_PUBLIC, sizeof P256_PUBLIC);
	memcpy(der + sizeof P256_PUBLIC, point, 64);
	const unsigned char *at = der;
	return lib.d2i_PUBKEY(NULL, &at, sizeof der);
}

/* Makes a key pair: 32 bytes of the private number, and the point's x and y in 64. Returns 1, or SIGN_FAILED. */
int32_t omb_openssl_p256_generate(uint8_t *secret, size_t secret_len, uint8_t *point, size_t point_len) {
	if (secret_len != 32 || point_len != 64) return SIGN_FAILED;
	lib.ERR_clear_error();
	EVP_PKEY *key = lib.EVP_PKEY_Q_keygen(NULL, NULL, "EC", "P-256");
	unsigned char der[P256_DER];
	unsigned char *at = der;
	int ok = key && lib.i2d_PrivateKey(key, NULL) == P256_DER && lib.i2d_PrivateKey(key, &at) == P256_DER &&
	         !memcmp(der, P256_KEY, P256_PRIVATE) && !memcmp(der + 39, P256_KEY + 39, P256_POINT - 39);
	if (ok) {
		memcpy(secret, der + P256_PRIVATE, 32);
		memcpy(point, der + P256_POINT, 64);
	}
	lib.OPENSSL_cleanse(der, sizeof der);
	lib.EVP_PKEY_free(key);
	lib.ERR_clear_error();
	return ok ? 1 : SIGN_FAILED;
}

/* Whether the point is on the curve (else SIGN_BAD_KEY) and belongs to the private number (else SIGN_NOT_A_PAIR). */
int32_t omb_openssl_p256_check(const uint8_t *secret, size_t secret_len, const uint8_t *point, size_t point_len) {
	if (secret_len != 32 || point_len != 64) return SIGN_FAILED;
	lib.ERR_clear_error();
	EVP_PKEY *public = p256_public(point);
	EVP_PKEY *key = public ? p256_pair(secret, point) : NULL;
	int32_t result = !public ? SIGN_BAD_KEY : key && is_sound(key) ? 1 : SIGN_NOT_A_PAIR;
	lib.EVP_PKEY_free(key);
	lib.EVP_PKEY_free(public);
	lib.ERR_clear_error();
	return result;
}

/* Reads a DER integer of at most 32 bytes into 32. Returns where it ends, or NULL. */
static const unsigned char *der_number(const unsigned char *at, const unsigned char *end, uint8_t *out) {
	if (end - at < 2 || at[0] != 2 || at[1] == 0 || at[1] > 33 || end - at - 2 < at[1]) return NULL;
	int n = at[1];
	at += 2;
	if (n == 33) {
		if (*at++ != 0) return NULL;
		n--;
	}
	memset(out, 0, 32);
	memcpy(out + 32 - n, at, (size_t)n);
	return at + n;
}

/* ECDSA with SHA-256. `out` gets r and s, 32 bytes each, as JOSE and WebCrypto write them. Returns 1, or an error. */
int32_t omb_openssl_p256_sign(const uint8_t *secret, size_t secret_len, const uint8_t *point, size_t point_len,
                              const uint8_t *data, size_t len, uint8_t *out, size_t room) {
	if (secret_len != 32 || point_len != 64 || room != 64) return SIGN_FAILED;
	lib.ERR_clear_error();
	EVP_PKEY *key = p256_pair(secret, point);
	unsigned char der[80];
	int32_t n = key ? sign_sha256(key, data, len, der, sizeof der) : SIGN_BAD_KEY;
	lib.EVP_PKEY_free(key);
	lib.ERR_clear_error();
	if (n < 0) return n;
	const unsigned char *end = der + n;
	if (n < 2 || der[0] != 0x30 || der[1] != n - 2) return SIGN_FAILED;
	const unsigned char *at = der_number(der + 2, end, out);
	at = at ? der_number(at, end, out + 32) : NULL;
	return at == end ? 1 : SIGN_FAILED;
}

static unsigned char *put_number(unsigned char *at, const uint8_t *number) {
	int skip = 0;
	while (skip < 31 && number[skip] == 0) skip++;
	int pad = number[skip] >= 0x80;
	*at++ = 2;
	*at++ = (unsigned char)(32 - skip + pad);
	if (pad) *at++ = 0;
	memcpy(at, number + skip, (size_t)(32 - skip));
	return at + 32 - skip;
}

/* 1 for a signature of the key's owner, 0 for another one, or SIGN_BAD_KEY for a point that is not on the curve. */
int32_t omb_openssl_p256_verify(const uint8_t *point, size_t point_len, const uint8_t *data, size_t len,
                                const uint8_t *signature, size_t signature_len) {
	if (point_len != 64) return SIGN_BAD_KEY;
	if (signature_len != 64) return 0;
	lib.ERR_clear_error();
	EVP_PKEY *key = p256_public(point);
	unsigned char der[72];
	unsigned char *end = put_number(put_number(der + 2, signature), signature + 32);
	der[0] = 0x30;
	der[1] = (unsigned char)(end - der - 2);
	EVP_MD_CTX *ctx = key ? lib.EVP_MD_CTX_new() : NULL;
	int ok = ctx && lib.EVP_DigestVerifyInit_ex(ctx, NULL, "SHA256", NULL, NULL, key, NULL) == 1 &&
	         lib.EVP_DigestVerify(ctx, der, (size_t)(end - der), data, len) == 1;
	int32_t result = key ? ok : SIGN_BAD_KEY;
	lib.EVP_MD_CTX_free(ctx);
	lib.EVP_PKEY_free(key);
	lib.ERR_clear_error();
	return result;
}
