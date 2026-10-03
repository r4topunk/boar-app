// JNI glue for BoarZstdModule.kt: both buffers are direct ByteBuffers (the JS Uint8Array's own memory and a fresh
// direct buffer that becomes the returned ArrayBuffer), so nothing is copied on the way in or out.
#include <jni.h>
#include "../../../../cpp/boar_zstd.h"

JNIEXPORT jlong JNICALL Java_expo_modules_boarzstd_BoarZstdModule_nativeFrameSize(JNIEnv *env, jclass cls, jobject src, jint len) {
  void *p = (*env)->GetDirectBufferAddress(env, src);
  return p == NULL ? -1 : (jlong)boar_zstd_frame_size(p, (size_t)len);
}

JNIEXPORT jlong JNICALL Java_expo_modules_boarzstd_BoarZstdModule_nativeDecompress(JNIEnv *env, jclass cls, jobject dst, jint cap, jobject src, jint len) {
  void *d = (*env)->GetDirectBufferAddress(env, dst);
  void *s = (*env)->GetDirectBufferAddress(env, src);
  if (d == NULL || s == NULL) return -1;
  return (jlong)boar_zstd_decompress(d, (size_t)cap, s, (size_t)len);
}

JNIEXPORT jstring JNICALL Java_expo_modules_boarzstd_BoarZstdModule_nativeVersion(JNIEnv *env, jclass cls) {
  return (*env)->NewStringUTF(env, boar_zstd_version());
}
