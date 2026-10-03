/**
 * Retrieval performance switches (Forge). **All on by default** in the ship candidate: each one returns the same
 * sources as the code it replaces (desktop identity 72/72, Kiln step 0) and falls back on its own (nativeZstd → fzstd).
 * Build-time override: EXPO_PUBLIC_BOAR_PERF="none" turns every arm off (the 0cfd4a77 retrieval code, the kill
 * switch); a list such as "nativeZstd,sqlBatch" turns on exactly those. Also read under Node (desktop adapter), and
 * per device eval request ("perf": {...}, src/eval/deviceEvalRequest.ts), so one build still carries every arm.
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

export const PERF_DEFAULT: PerfFlags = { nativeZstd: true, vectorCache: true, sqlBatch: true };

export function parsePerfFlags(raw: string | undefined): PerfFlags {
  const list = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) return { ...PERF_DEFAULT };
  const on = new Set(list);
  return { nativeZstd: on.has("nativeZstd"), vectorCache: on.has("vectorCache"), sqlBatch: on.has("sqlBatch") };
}

// Plain `process.env.EXPO_PUBLIC_…`, as in deviceEvalGate.ts: Expo inlines it at build time; Node/vitest read it live.
let flags: PerfFlags = parsePerfFlags(process.env.EXPO_PUBLIC_BOAR_PERF);

export function perfFlags(): PerfFlags {
  return flags;
}

/** Replaces the flags (a device eval run sets them for its duration); returns the previous ones to restore. */
export function setPerfFlags(next: Partial<PerfFlags>): PerfFlags {
  const prev = flags;
  flags = { ...flags, ...next };
  return prev;
}
