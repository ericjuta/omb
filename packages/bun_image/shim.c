/* What Blood calls of libwebp: one lossy encode with the settings of `WebPEncodeRGBA`, whose result is
 * then copied into Blood's memory. */
#include <stdint.h>
#include <string.h>

#include "src/webp/encode.h"

typedef struct {
	size_t size;
	uint8_t *bytes;
} encoded;

/* Encodes `w` x `h` RGBA pixels. Returns a handle for `omb_bun_image_webp_take`, or 0. */
int64_t omb_bun_image_webp_encode(const uint8_t *rgba, uint64_t len, uint32_t w, uint32_t h, uint32_t quality)
{
	if (w == 0 || h == 0 || w > WEBP_MAX_DIMENSION || h > WEBP_MAX_DIMENSION || len != (uint64_t)w * h * 4) return 0;
	encoded *e = WebPMalloc(sizeof *e);
	if (!e) return 0;
	e->bytes = NULL;
	e->size = WebPEncodeRGBA(rgba, (int)w, (int)h, (int)w * 4, (float)quality, &e->bytes);
	if (e->size == 0) {
		WebPFree(e->bytes);
		WebPFree(e);
		return 0;
	}
	return (int64_t)(intptr_t)e;
}

uint64_t omb_bun_image_webp_size(int64_t handle) { return ((const encoded *)(intptr_t)handle)->size; }

/* Copies the file into `out`, which has room for all of it, and frees the handle. */
void omb_bun_image_webp_take(int64_t handle, uint8_t *out, uint64_t room)
{
	encoded *e = (encoded *)(intptr_t)handle;
	if (room >= e->size) memcpy(out, e->bytes, e->size);
	WebPFree(e->bytes);
	WebPFree(e);
}
