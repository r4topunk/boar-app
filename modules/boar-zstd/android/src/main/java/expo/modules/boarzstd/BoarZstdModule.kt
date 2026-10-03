package expo.modules.boarzstd

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.jni.NativeArrayBuffer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Uint8Array
import java.nio.ByteBuffer

/**
 * Synchronous zstd decompression for the knowledge packs' blocks (vendored libzstd 1.5.7 decoder, ../cpp).
 * decompress(Uint8Array) -> ArrayBuffer runs on the JS thread through JSI: the input is read in place and the output
 * is a native-owned buffer handed to JS without a copy. Anything it can't do in one shot (several frames, no recorded
 * content size, > 64 MiB, a corrupt frame) throws E_ZSTD, and the JS side decodes that block with fzstd instead.
 */
class BoarZstdModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BoarZstd")

    Function("version") { nativeVersion() }

    Function("decompress") { src: Uint8Array ->
      val input = src.toDirectBuffer()
      val len = src.byteLength
      val size = nativeFrameSize(input, len)
      if (size < 0) throw ZstdException("not a single frame with a known content size")
      val out = ByteBuffer.allocateDirect(size.toInt())
      val written = nativeDecompress(out, size.toInt(), input, len)
      if (written != size) throw ZstdException("decompression failed")
      NativeArrayBuffer.wrap(out)
    }
  }

  private class ZstdException(message: String) : CodedException("E_ZSTD", message, null)

  companion object {
    init {
      System.loadLibrary("boarzstd")
    }

    @JvmStatic private external fun nativeFrameSize(src: ByteBuffer, len: Int): Long
    @JvmStatic private external fun nativeDecompress(dst: ByteBuffer, cap: Int, src: ByteBuffer, len: Int): Long
    @JvmStatic private external fun nativeVersion(): String
  }
}
