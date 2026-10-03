// The vendored single-file decoder is compiled as part of this translation unit only (it is never listed as its own
// source), so its symbols stay internal to the module.
// zstd.h marks its API visibility("default"); empty these so -fvisibility=hidden keeps zstd's symbols out of the
// module's exports (only the boar_zstd_* / JNI entry points are public).
#define ZSTDLIB_VISIBLE
#define ZSTDERRORLIB_VISIBLE
#include "vendor/zstddeclib.c"
#include "boar_zstd.h"

// One decompression context per thread: the JS thread in practice. Created on first use, never freed (~100 KB).
static _Thread_local ZSTD_DCtx *dctx = NULL;

__attribute__((visibility("default"))) int64_t boar_zstd_frame_size(const void *src, size_t src_len) {
  if (src == NULL || src_len == 0) return -1;
  if (ZSTD_findFrameCompressedSize(src, src_len) != src_len) return -1; // not exactly one frame
  unsigned long long n = ZSTD_getFrameContentSize(src, src_len);
  if (n == ZSTD_CONTENTSIZE_UNKNOWN || n == ZSTD_CONTENTSIZE_ERROR || n > (unsigned long long)BOAR_ZSTD_MAX_OUT) return -1;
  return (int64_t)n;
}

__attribute__((visibility("default"))) int64_t boar_zstd_decompress(void *dst, size_t dst_cap, const void *src, size_t src_len) {
  if (dctx == NULL && (dctx = ZSTD_createDCtx()) == NULL) return -1;
  size_t r = ZSTD_decompressDCtx(dctx, dst, dst_cap, src, src_len);
  return ZSTD_isError(r) ? -1 : (int64_t)r;
}

__attribute__((visibility("default"))) const char *boar_zstd_version(void) { return ZSTD_versionString(); }
