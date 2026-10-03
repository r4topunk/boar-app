import ExpoModulesCore

/**
 iOS counterpart of BoarZstdModule.kt: synchronous decompress(Uint8Array) -> ArrayBuffer over the vendored libzstd
 1.5.7 decoder (../cpp, reached through the pod's umbrella header). The input is read in place; the output buffer is
 malloc'ed here and handed to JS without a copy. Throws E_ZSTD for anything that isn't one frame with a recorded
 content size, so the JS side falls back to fzstd for that block.
 */
public class BoarZstdModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BoarZstd")

    Function("version") { () -> String in
      String(cString: boar_zstd_version())
    }

    Function("decompress") { (src: Uint8Array) -> NativeArrayBuffer in
      let input = UnsafeRawPointer(src.rawPointer)
      let len = src.byteLength
      let size = boar_zstd_frame_size(input, len)
      if size < 0 {
        throw ZstdException("not a single frame with a known content size")
      }
      let out = malloc(max(Int(size), 1))!
      let written = boar_zstd_decompress(out, Int(size), input, len)
      if written != size {
        free(out)
        throw ZstdException("decompression failed")
      }
      return try NativeArrayBuffer.wrap(dataWithoutCopy: UnsafeMutableRawBufferPointer(start: out, count: Int(size))) {
        free(out)
      }
    }
  }
}

private final class ZstdException: GenericException<String> {
  override var code: String { "E_ZSTD" }
  override var reason: String { param }
}
