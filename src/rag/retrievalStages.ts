/**
 * Where retrieval's time goes, per answer (Forge L0 → phone): collected between beginStages() and endStages()
 * around the answer's retrieve() call and attached to the receipt as `retrievalStages`, so device eval rows carry
 * the breakdown for release-vs-dev and desktop-vs-phone comparisons.
 *
 * Synchronous JS stages (zstd, utf8, corpusScore) are exact. SQL and embedding times are each call's await wall
 * time summed: retrieve() runs its four searches concurrently, so these sums overlap each other and the JS stages,
 * and their total can exceed retrievalMs. `branches` gives each concurrent search's own wall time.
 */
import type { PerfFlags } from "./perfFlags";

export interface RetrievalStages {
  /** Flags in effect, and whether the native zstd module was present. */
  perf: PerfFlags & { zstdModule: boolean };
  zstdMs: number;
  zstdBlocks: number;
  /** Blocks the native module refused or failed (decoded by fzstd instead). */
  zstdFallbacks: number;
  zstdOutBytes: number;
  utf8Ms: number;
  utf8Bytes: number;
  /** SQL calls through the guarded connections (knowledge base and packs), all methods. */
  sqlCalls: number;
  sqlMs: number;
  /** The bundled corpus's embedding scan: its getAllAsync (0 when served from the vector cache) and rows. */
  corpusSqlMs: number;
  corpusRows: number;
  corpusCacheHit: boolean;
  /** Cosine scoring of the corpus rows in JS. */
  corpusScoreMs: number;
  embedCalls: number;
  embedMs: number;
  /** Wall time of each concurrent search in retrieveOne (summed over retrieveOne calls: PT questions run two). */
  branches: { lexical: number; semantic: number; packs: number; wiki: number };
  /** beginStages() to endStages(). */
  totalMs: number;
}

const now: () => number = typeof performance !== "undefined" && performance.now ? () => performance.now() : () => Date.now();

let cur: RetrievalStages | null = null;
let t0 = 0;

export function beginStages(perf: RetrievalStages["perf"]): void {
  t0 = now();
  cur = {
    perf, zstdMs: 0, zstdBlocks: 0, zstdFallbacks: 0, zstdOutBytes: 0, utf8Ms: 0, utf8Bytes: 0, sqlCalls: 0, sqlMs: 0,
    corpusSqlMs: 0, corpusRows: 0, corpusCacheHit: false, corpusScoreMs: 0, embedCalls: 0, embedMs: 0,
    branches: { lexical: 0, semantic: 0, packs: 0, wiki: 0 }, totalMs: 0,
  };
}

export function endStages(): RetrievalStages | undefined {
  const s = cur;
  cur = null;
  if (!s) return undefined;
  s.totalMs = now() - t0;
  for (const k of Object.keys(s) as (keyof RetrievalStages)[]) if (typeof s[k] === "number") (s as any)[k] = Math.round((s[k] as number) * 10) / 10;
  for (const k of Object.keys(s.branches) as (keyof RetrievalStages["branches"])[]) s.branches[k] = Math.round(s.branches[k] * 10) / 10;
  return s;
}

/** The open collector, or null outside an answer's retrieval (indexing, other screens): callers skip timing then. */
export function stages(): RetrievalStages | null {
  return cur;
}

export { now as stageClock };

/** Times an async step into a numeric stage when a collector is open. */
export async function timedAsync<T>(add: (s: RetrievalStages, ms: number) => void, work: () => Promise<T>): Promise<T> {
  if (!cur) return work();
  const s = cur;
  const t = now();
  try {
    return await work();
  } finally {
    add(s, now() - t);
  }
}
