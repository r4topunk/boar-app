import { requireOptionalNativeModule } from "expo-modules-core";

export interface BoarZstdNativeModule {
  /** "1.5.7" */
  version(): string;
  /** One zstd frame with a recorded content size -> its bytes (a native-owned ArrayBuffer). Throws E_ZSTD otherwise. */
  decompress(src: Uint8Array): ArrayBuffer;
}

// Optional: builds without this module (Expo Go, old dev clients, Node tests) keep using fzstd.
export const BoarZstdNative = requireOptionalNativeModule<BoarZstdNativeModule>("BoarZstd");
