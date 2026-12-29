/* C behind `omb_http`: brotli and deflate decoding, and a host name lookup that can be given up. */
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
#if !defined(__APPLE__)
#include <sys/eventfd.h>
#endif

#include <brotli/decode.h>
#include <zlib.h>

int64_t omb_http_brotli_new(void) { return (int64_t)(intptr_t)BrotliDecoderCreateInstance(NULL, NULL, NULL); }

void omb_http_brotli_free(int64_t state) { BrotliDecoderDestroyInstance((BrotliDecoderState *)(intptr_t)state); }

/* Decodes from `in` to `out`. `moved` gets the bytes read and the bytes written.
 * Returns 1 at the end of the stream, 2 to ask for input, 3 to ask for room, 0 on an error. */
int32_t omb_http_brotli_step(int64_t state, const uint8_t *in, size_t in_len, uint8_t *out, size_t out_len,
                             uint64_t *moved) {
	size_t left = in_len, room = out_len;
	BrotliDecoderResult r =
		BrotliDecoderDecompressStream((BrotliDecoderState *)(intptr_t)state, &left, &in, &room, &out, NULL);
	moved[0] = in_len - left;
	moved[1] = out_len - room;
	return (int32_t)r;
}

/* `bits` as in inflateInit2: 31 for gzip, 15 for zlib, -15 for bare deflate data. 0 without memory. */
int64_t omb_http_inflate_new(int32_t bits) {
	z_stream *z = calloc(1, sizeof *z);
	if (z && inflateInit2(z, bits) != Z_OK) {
		free(z);
		z = NULL;
	}
	return (int64_t)(intptr_t)z;
}

void omb_http_inflate_free(int64_t state) {
	z_stream *z = (z_stream *)(intptr_t)state;
	if (z) inflateEnd(z);
	free(z);
}

/* Starts over, for the next member of a gzip stream. */
void omb_http_inflate_reset(int64_t state) { inflateReset((z_stream *)(intptr_t)state); }

/* As omb_http_brotli_step. */
int32_t omb_http_inflate_step(int64_t state, const uint8_t *in, size_t in_len, uint8_t *out, size_t out_len,
                              uint64_t *moved) {
	z_stream *z = (z_stream *)(intptr_t)state;
	uInt give = in_len > 1u << 30 ? 1u << 30 : (uInt)in_len;
	z->next_in = (Bytef *)in;
	z->avail_in = give;
	z->next_out = out;
	z->avail_out = (uInt)out_len;
	int r = inflate(z, Z_SYNC_FLUSH);
	moved[0] = give - z->avail_in;
	moved[1] = out_len - z->avail_out;
	if (r == Z_STREAM_END) return 1;
	if (r != Z_OK && r != Z_BUF_ERROR) return 0;
	return z->avail_out == 0 ? 3 : 2;
}

/* A lookup runs `getaddrinfo` on a thread of its own, because nothing can interrupt it. The thread and
 * the caller each hold a reference, so either may finish first. With a dead name server a lookup takes half
 * a minute, long after its request was given up, so there is a limit on how many run at once. */
#define MOST_LOOKUPS 64
static atomic_int lookups_running;

struct lookup {
	atomic_int refs;
	int done; /* eventfd or pipe read end, readable once `status` and `list` are set */
#if defined(__APPLE__)
	int done_write; /* worker only; drop closes just the read end */
#endif
	atomic_int status; /* publishes list to the caller */
	struct addrinfo *list;
	char host[256];
};

static void lookup_unref(struct lookup *l) {
	if (atomic_fetch_sub(&l->refs, 1) != 1) return;
	if (l->list) freeaddrinfo(l->list);
#if !defined(__APPLE__)
	close(l->done);
#endif
	free(l);
}

static void *lookup_run(void *arg) {
	struct lookup *l = arg;
	struct addrinfo hints = {.ai_family = AF_UNSPEC, .ai_socktype = SOCK_STREAM};
	l->status = getaddrinfo(l->host, NULL, &hints, &l->list);
#if defined(__APPLE__)
	uint64_t one = 1;
	ssize_t sent;
	do {
		sent = write(l->done_write, &one, sizeof one);
	} while (sent < 0 && errno == EINTR);
	/* EPIPE means the caller gave up. Otherwise EOF still wakes the reader on failure. */
	if (sent < 0 && errno != EPIPE) l->status = EAI_SYSTEM;
	close(l->done_write);
#else
	uint64_t one = 1;
	while (write(l->done, &one, sizeof one) < 0 && errno == EINTR) {
	}
#endif
	lookup_unref(l);
	atomic_fetch_sub(&lookups_running, 1);
	return NULL;
}

/* Returns the lookup, or a negative errno: `EAGAIN` when too many still run. */
int64_t omb_http_lookup_start(const uint8_t *host, size_t len) {
	if (len == 0 || len >= sizeof((struct lookup *)0)->host || memchr(host, 0, len)) return -EINVAL;
	if (atomic_fetch_add(&lookups_running, 1) >= MOST_LOOKUPS) {
		atomic_fetch_sub(&lookups_running, 1);
		return -EAGAIN;
	}
	struct lookup *l = calloc(1, sizeof *l);
	if (!l) {
		atomic_fetch_sub(&lookups_running, 1);
		return -ENOMEM;
	}
	memcpy(l->host, host, len);
	atomic_init(&l->refs, 2);
	atomic_init(&l->status, 0);
#if defined(__APPLE__)
	int bell[2];
	int err = pipe(bell) != 0 ? errno : 0;
	/* Darwin sends SIGPIPE to the process, even if the worker blocks it. */
	if (!err && (fcntl(bell[0], F_SETFD, FD_CLOEXEC) < 0 || fcntl(bell[1], F_SETFD, FD_CLOEXEC) < 0 ||
	             fcntl(bell[1], F_SETNOSIGPIPE, 1) < 0)) {
		err = errno;
		close(bell[0]);
		close(bell[1]);
	}
	if (!err) {
		l->done = bell[0];
		l->done_write = bell[1];
	}
#else
	l->done = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
	int err = l->done < 0 ? errno : 0;
#endif
	if (!err) {
		pthread_attr_t attr;
		pthread_t thread;
		sigset_t all, old;
		sigfillset(&all);
		pthread_attr_init(&attr);
		pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
		pthread_attr_setstacksize(&attr, 1 << 20);
		/* Signals stay with the threads that expect them. */
		pthread_sigmask(SIG_SETMASK, &all, &old);
		err = pthread_create(&thread, &attr, lookup_run, l);
		pthread_sigmask(SIG_SETMASK, &old, NULL);
		pthread_attr_destroy(&attr);
		if (err) {
			close(l->done);
#if defined(__APPLE__)
			close(l->done_write);
#endif
		}
	}
	if (err) {
		atomic_fetch_sub(&lookups_running, 1);
		free(l);
		return -err;
	}
	return (int64_t)(intptr_t)l;
}

int32_t omb_http_lookup_fd(int64_t lookup) { return ((struct lookup *)(intptr_t)lookup)->done; }

/* Once the descriptor is readable: how many addresses `out` got, 21 bytes each (4 or 6, the address,
 * the scope), or an `EAI_*` error, always negative. */
int32_t omb_http_lookup_take(int64_t lookup, uint8_t *out, size_t out_len) {
	const struct lookup *l = (const struct lookup *)(intptr_t)lookup;
	int status = atomic_load(&l->status);
	if (status != 0) return status > 0 ? -status : status;
	int32_t n = 0;
	for (const struct addrinfo *a = l->list; a && (size_t)(n + 1) * 21 <= out_len; a = a->ai_next) {
		uint8_t *to = out + n * 21;
		memset(to, 0, 21);
		if (a->ai_family == AF_INET) {
			to[0] = 4;
			memcpy(to + 1, &((const struct sockaddr_in *)a->ai_addr)->sin_addr, 4);
		} else if (a->ai_family == AF_INET6) {
			const struct sockaddr_in6 *sin6 = (const struct sockaddr_in6 *)a->ai_addr;
			to[0] = 6;
			memcpy(to + 1, &sin6->sin6_addr, 16);
			memcpy(to + 17, &sin6->sin6_scope_id, 4);
		} else {
			continue;
		}
		n++;
	}
	return n;
}

void omb_http_lookup_drop(int64_t lookup) {
	struct lookup *l = (struct lookup *)(intptr_t)lookup;
#if defined(__APPLE__)
	close(l->done);
#endif
	lookup_unref(l);
}
