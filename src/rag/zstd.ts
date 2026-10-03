/**
 * Pack block decompression: fzstd (pure JS) by default; with perfFlags().nativeZstd, the boar-zstd native module
 * (vendored libzstd 1.5.7, synchronous JSI call), falling back to fzstd when the module is missing (Node, Expo Go,
 * builds without it) or refuses a block (several frames, no recorded content size, corrupt). Byte-identical output
 * on every block of the shipped packs: rnd/research/forge/arms/identity.
 */
import { decompress as fzstd } from "fzstd";
import type { BoarZstdNativeModule } from "../../modules/boar-zstd";
import { perfFlags } from "./perfFlags";
import { stageClock, stages } from "./retrievalStages";

// Read straight off the JSI host object (what requireOptionalNativeModule returns first for a New Architecture
// module), so this file imports nothing native: under Node (desktop adapter, unit tests) it is simply absent.
const native = (): BoarZstdNativeModule | undefined => (globalThis as any).expo?.modules?.BoarZstd;

export const zstdModuleAvailable = (): boolean => !!native();

export function decompress(data: Uint8Array): Uint8Array {
  const s = stages();
  const t = s ? stageClock() : 0;
  let out: Uint8Array | null = null;
  const mod = perfFlags().nativeZstd ? native() : undefined;
  if (mod) {
    try {
      out = new Uint8Array(mod.decompress(data));
    } catch {
      if (s) s.zstdFallbacks++;
    }
  }
  out ??= fzstd(data);
  if (s) {
    s.zstdMs += stageClock() - t;
    s.zstdBlocks++;
    s.zstdOutBytes += out.byteLength;
  }
  return out;
}
