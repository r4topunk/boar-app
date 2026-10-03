// Minimal C API over the vendored zstd decoder, shared by the Android JNI glue and the iOS Swift module.
#ifndef BOAR_ZSTD_H
#define BOAR_ZSTD_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Decompressed size of `src` if it is exactly one zstd frame that records its content size (and the size is
 *  at most BOAR_ZSTD_MAX_OUT), else -1. Callers fall back to their JS decoder on -1. */
int64_t boar_zstd_frame_size(const void *src, size_t src_len);

/** Decompresses one frame into dst; returns the bytes written, or -1 on any error. */
int64_t boar_zstd_decompress(void *dst, size_t dst_cap, const void *src, size_t src_len);

/** "1.5.7" */
const char *boar_zstd_version(void);

#define BOAR_ZSTD_MAX_OUT ((int64_t)64 * 1024 * 1024)

#ifdef __cplusplus
}
#endif
#endif
