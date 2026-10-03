/**
 * Retrieval performance switches (R&D arms, Forge). All off by default: with no flag set, retrieval runs the code
 * of 0cfd4a77 unchanged. Set at build time with EXPO_PUBLIC_BOAR_PERF="nativeZstd,vectorCache,sqlBatch" (also read
 * under Node, for the desktop adapter), or per device eval request ("perf": {...}, src/eval/deviceEvalRequest.ts),
 * so one build carries every arm of a phone session.
 *
 * - nativeZstd: pack blocks are decompressed by the boar-zstd native module (vendored libzstd); fzstd stays as the
 *   fallback for a missing module or a block the module refuses (src/rag/zstd.ts).
 * - vectorCache: the bundled corpus's embeddings are read once and kept in JS memory, instead of every question
 *   pulling all chunks across the bridge (src/rag/retrieve.ts semanticSearch).
 * - sqlBatch: Sonar's P-8 title/article prefetch in the pack search (src/rag/wikiPack.ts).
 */
export interface PerfFlags {
  nativeZstd: boolean;
  vectorCache: boolean;
  sqlBatch: boolean;
}

export const PERF_FLAG_NAMES = ["nativeZstd", "vectorCache", "sqlBatch"] as const;

export function parsePerfFlags(raw: string | undefined): PerfFlags {
  const on = new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  return { nativeZstd: on.has("nativeZstd"), vectorCache: on.has("vectorCache"), sqlBatch: on.has("sqlBatch") };
}

let flags: PerfFlags = parsePerfFlags(typeof process !== "undefined" ? process.env?.EXPO_PUBLIC_BOAR_PERF : undefined);

export function perfFlags(): PerfFlags {
  return flags;
}

/** Replaces the flags (a device eval run sets them for its duration); returns the previous ones to restore. */
export function setPerfFlags(next: Partial<PerfFlags>): PerfFlags {
  const prev = flags;
  flags = { ...flags, ...next };
  return prev;
}
