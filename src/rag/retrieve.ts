import { getDb } from "./db";
import { embeddingEngine } from "./embed";
import {
  buildLexicalQuery,
  cosineSimilarity,
  filterByMinScore,
  filterByTermCoverage,
  fuseRetrievalResults,
  gateByRelevance,
  MIN_SEMANTIC_SIMILARITY,
} from "./pure";
import type { RetrievedChunk } from "./retrieve.types";
import { packHitToChunk, searchPacks, searchWikiPacks } from "./packs";
import { englishNamesIn, looksPortuguese, type Lexicon } from "./ptLexicon";
import { ACTION_INTENT, LAY_SOURCES } from "./wikiPack";
import { EXPLAIN_INTENT } from "./explain";
import { identifiersIn, titleHasIdentifier } from "./identifiers";
import { ptLexicon } from "./ptLexiconAsset";
import { dedupeArticleCopies } from "./dedupe";
import { perfFlags } from "./perfFlags";
import { stageClock, stages, timedAsync } from "./retrievalStages";

export type { RetrievedChunk } from "./retrieve.types";

// Extra BM25 candidates fetched so the term-coverage gate has something to
// choose from; the result is still capped at `limit`.
const LEXICAL_CANDIDATE_MULTIPLIER = 4;

/**
 * BM25-ranked FTS5 lexical search over the local knowledge base. The query
 * is reduced to its content words, OR-ed (buildLexicalQuery), and hits
 * must cover enough of those words to count (filterByTermCoverage). That
 * coverage rule is this search's relevance gate. No numeric bm25 floor is
 * applied: bm25's scale depends on the corpus and query.
 */
async function lexicalSearch(query: string, queryVec: Float32Array, limit: number): Promise<RetrievedChunk[]> {
  const lexicalQuery = buildLexicalQuery(query);
  if (!lexicalQuery) return [];
  const db = await getDb();
  const rows = await db.getAllAsync<{
    chunk_id: string;
    doc_id: string;
    title: string;
    body: string;
    rank: number;
    embedding: Uint8Array | null;
  }>(
    `SELECT f.chunk_id, f.doc_id, f.title, f.body, bm25(chunks_fts) AS rank, e.embedding
     FROM chunks_fts f
     JOIN chunks c ON c.chunk_id = f.chunk_id
     LEFT JOIN chunk_embeddings e ON e.chunk_id = f.chunk_id
     LEFT JOIN custom_collections cc ON cc.id = c.collection_id
     WHERE chunks_fts MATCH ? AND (c.collection_id IS NULL OR cc.active = 1)
     ORDER BY rank LIMIT ?`,
    [lexicalQuery.match, limit * LEXICAL_CANDIDATE_MULTIPLIER]
  );
  return filterByTermCoverage(rows, lexicalQuery.terms).slice(0, limit).map((r) => ({
    chunkId: r.chunk_id,
    docId: r.doc_id,
    title: r.title,
    body: r.body,
    score: -r.rank, // bm25() returns lower-is-better; invert for consistent "higher is better"
    // The relevance gate needs a similarity; without it a keyword-only hit would always be dropped.
    similarity: r.embedding ? cosineSimilarity(queryVec, toVector(r.embedding)) : undefined,
    matchType: "lexical" as const,
  }));
}

function toVector(blob: Uint8Array): Float32Array {
  return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
}

type CorpusRow = { chunk_id: string; doc_id: string; title: string; body: string; embedding: Uint8Array };

const CORPUS_FROM = `FROM chunk_embeddings e
     JOIN chunks c ON c.chunk_id = e.chunk_id
     LEFT JOIN custom_collections cc ON cc.id = c.collection_id
     WHERE c.collection_id IS NULL OR cc.active = 1`;

/**
 * perfFlags().vectorCache: the corpus rows (and each vector's squared norm) stay in JS memory between questions,
 * so a question costs one aggregate query instead of pulling every chunk with its 1.5 KB vector across the bridge.
 * The signature (row count and rowid sums over the same join and filter) changes on any insert, replace, delete
 * or collection toggle, and the next question reloads. Row order is the uncached query's, so results are identical.
 */
/** dim: the vectors' common length (-1 if they differ: the cache then only saves the transfer, scoring takes the plain path). */
let corpusCache: { sig: string; rows: CorpusRow[]; norms: Float64Array; dim: number } | null = null;

async function corpusRows(db: Awaited<ReturnType<typeof getDb>>): Promise<CorpusRow[]> {
  const load = () =>
    timedAsync(
      (s, ms) => (s.corpusSqlMs += ms),
      () => db.getAllAsync<CorpusRow>(`SELECT c.chunk_id, c.doc_id, c.title, c.body, e.embedding\n     ${CORPUS_FROM}`)
    );
  if (!perfFlags().vectorCache) {
    corpusCache = null;
    return load();
  }
  let sigRow: { n: number; e: number; c: number } | null;
  try {
    sigRow = await db.getFirstAsync<{ n: number; e: number; c: number }>(
      `SELECT COUNT(*) AS n, TOTAL(e.rowid) AS e, TOTAL(c.rowid) AS c ${CORPUS_FROM}`
    );
  } catch {
    // On by default in the ship candidate: any failure of the signature query falls back to the uncached scan.
    corpusCache = null;
    return load();
  }
  const sig = `${sigRow?.n}:${sigRow?.e}:${sigRow?.c}`;
  if (corpusCache?.sig === sig) {
    const s = stages();
    if (s) s.corpusCacheHit = true;
    return corpusCache.rows;
  }
  const rows = await load();
  const norms = new Float64Array(rows.length);
  let dim = rows.length ? toVector(rows[0].embedding).length : 0;
  for (let r = 0; r < rows.length; r++) {
    const v = toVector(rows[r].embedding);
    if (v.length !== dim) dim = -1;
    let n = 0;
    for (let i = 0; i < v.length; i++) n += v[i] * v[i];
    norms[r] = n;
  }
  corpusCache = { sig, rows, norms, dim };
  return rows;
}

/** cosineSimilarity(a, b) with both squared norms precomputed: same accumulation order, so the same double result. */
function cosineCached(a: Float32Array, normA: number, b: Float32Array, normB: number): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Brute-force cosine search over stored embeddings; fine at knowledge-base scale on-device. */
async function semanticSearch(queryVec: Float32Array, limit: number): Promise<RetrievedChunk[]> {
  const db = await getDb();

  const rows = await corpusRows(db);
  const st = stages();
  const t = st ? stageClock() : 0;
  const cache = corpusCache && corpusCache.rows === rows && corpusCache.dim === queryVec.length ? corpusCache : null;
  const toChunk = (r: CorpusRow, similarity: number) => ({
    chunkId: r.chunk_id,
    docId: r.doc_id,
    title: r.title,
    body: r.body,
    score: similarity,
    similarity,
    matchType: "semantic" as const,
  });
  let result: RetrievedChunk[];
  if (cache) {
    // Same result as the plain path below, without an object per row: score into an array, keep the rows that pass
    // the floor (in row order), then sort only those. Array sort is stable, so ties keep row order, as they do when
    // the full list is sorted and then filtered.
    let normQ = 0;
    for (let i = 0; i < queryVec.length; i++) normQ += queryVec[i] * queryVec[i];
    const sc = new Float64Array(rows.length);
    const keep: number[] = [];
    for (let idx = 0; idx < rows.length; idx++) {
      sc[idx] = cosineCached(queryVec, normQ, toVector(rows[idx].embedding), cache.norms[idx]);
      if (sc[idx] >= MIN_SEMANTIC_SIMILARITY) keep.push(idx);
    }
    keep.sort((a, b) => sc[b] - sc[a]);
    result = keep.slice(0, limit).map((idx) => toChunk(rows[idx], sc[idx]));
  } else {
    const scored = rows.map((r) => toChunk(r, cosineSimilarity(queryVec, toVector(r.embedding))));
    scored.sort((a, b) => b.score - a.score);
    result = filterByMinScore(scored, MIN_SEMANTIC_SIMILARITY).slice(0, limit);
  }
  if (st) {
    st.corpusScoreMs += stageClock() - t;
    st.corpusRows += rows.length;
  }
  return result;
}

/**
 * Hybrid retrieval: union lexical (BM25, exact-phrase-gated) + semantic
 * (cosine, MIN_SEMANTIC_SIMILARITY-gated) results, re-ranked by a simple
 * weighted-sum fusion (fuseRetrievalResults, src/rag/pure.ts — extracted
 * there so the fusion/threshold mechanics are unit-testable without a real
 * device; see retrieve.relevance.test.ts). No network calls. If neither
 * source has anything relevant, this returns [] — never a forced top-K of
 * whatever happened to be least-irrelevant.
 */
export async function retrieve(
  query: string,
  topK = 6,
  opts: { queryVec?: Float32Array; includeWikiPacks?: boolean; lexicon?: Lexicon } = {}
): Promise<RetrievedChunk[]> {
  const main = await retrieveOne(query, topK, opts);
  // A Portuguese question against English sources: search again with the English names it mentions
  // (Wikipedia's own interlanguage links, src/rag/ptLexicon.ts), and put those results first. The English
  // embedder and keyword index barely match Portuguese words, so the first search alone finds noise.
  if (!looksPortuguese(query)) return main;
  // A standard's number in the question (EIP-1559, ERC-20, BIP-32) names its page exactly: it goes before any
  // lexicon name, which for these questions is often only the generic "Ethereum".
  const ids = identifiersIn(query);
  const names = [...ids, ...englishNamesIn(query, opts.lexicon ?? ptLexicon()).filter((n) => !ids.includes(n))];
  if (!names.length) return main;
  // The names alone ("Earthquake") don't say the question asks what to do; the question does.
  const found = await retrieveOne(names.join(" "), topK, {
    includeWikiPacks: opts.includeWikiPacks,
    titles: names,
    action: ACTION_INTENT.test(query),
    explain: EXPLAIN_INTENT.test(query),
  });
  // Sources without a title boost (bundled corpus, format-1 packs): the article whose title is one of the names first.
  const named = new Set(names.map((n) => n.toLowerCase()));
  // A what-to-do question: passages from a section that says what to do (the preparedness pack's Treatment,
  // First aid, During…) first; then articles named exactly; disambiguation lists never.
  const action = ACTION_INTENT.test(query);
  const rank = (c: RetrievedChunk) => (action && c.action ? 0 : named.has(c.title.toLowerCase()) ? 1 : 2);
  const english = found.filter((c) => !isDisambiguation(c)).sort((a, b) => rank(a) - rank(b));
  const seen = new Set<string>();
  // In a what-to-do question only steps go first: a generic name ("estrada" -> Road) must not put its article
  // ahead of everything else.
  const first = action ? english.filter((c) => c.action) : english;
  const merged = [...first.slice(0, Math.ceil((topK * 2) / 3)), ...main, ...english].filter(
    (c) => !isDisambiguation(c) && !seen.has(c.chunkId) && (seen.add(c.chunkId), true)
  );
  // The page of a standard the question names by number first, from either search.
  const byId = (c: RetrievedChunk) => ids.some((id) => titleHasIdentifier(c.title, id));
  return dedupeArticleCopies([...merged.filter(byId), ...merged.filter((c) => !byId(c))]).slice(0, topK);
}

/** A "may refer to" list or a "(disambiguation)" page: never a source. */
export function isDisambiguation(c: { title: string; body: string }): boolean {
  return /\(disambiguation\)$/i.test(c.title) || /\bmay (also )?refer to\b/i.test(c.body.slice(0, 300));
}

async function retrieveOne(
  query: string,
  topK: number,
  opts: { queryVec?: Float32Array; includeWikiPacks?: boolean; titles?: string[]; action?: boolean; explain?: boolean }
): Promise<RetrievedChunk[]> {
  const { includeWikiPacks = true, titles } = opts;
  const queryVec =
    opts.queryVec ??
    (await timedAsync(
      (s, ms) => ((s.embedMs += ms), s.embedCalls++),
      () => embeddingEngine.embed(query)
    ));
  // Each concurrent search's wall time goes to retrievalStages.branches when an answer is being measured.
  const branch = <T>(k: "lexical" | "semantic" | "packs" | "wiki", work: () => Promise<T>) => timedAsync((s, ms) => (s.branches[k] += ms), work);
  const [lexical, semantic, packs, wiki] = await Promise.all([
    branch("lexical", () => lexicalSearch(query, queryVec, topK * 2)),
    branch("semantic", () => semanticSearch(queryVec, topK * 2)),
    // Downloaded knowledge packs (src/rag/packs.ts); a failing pack is skipped, never fatal.
    branch("packs", () =>
      searchPacks(query, queryVec, topK * 2, opts.explain !== undefined ? { explain: opts.explain } : {}).catch(() => ({ lexical: [], semantic: [] }))
    ),
    includeWikiPacks
      ? branch("wiki", () =>
          searchWikiPacks(query, {
            k: topK,
            queryVec,
            ...(titles ? { titles } : {}),
            ...(opts.action !== undefined ? { action: opts.action } : {}),
            ...(opts.explain !== undefined ? { explain: opts.explain } : {}),
          }).catch(() => [])
        )
      : Promise.resolve([]),
  ]);

  // Large-pack passages from articles the question names come first, in the
  // pack's own order; its keyword hits compete with everything else.
  // A named disambiguation page is a list of links, not a source to put first (any pack, any language).
  const named = wiki
    .flatMap((w) => w.hits.filter((h) => h.via === "title").map((h) => packHitToChunk(w.packId, h)))
    .filter((c) => !isDisambiguation(c));
  const wikiLexical = wiki.flatMap((w) => w.hits.filter((h) => h.via !== "title").map((h) => packHitToChunk(w.packId, h)));
  // The bundled corpus and format-1 packs pass the relevance gate first (their chunks carry the
  // question's cosine similarity): an unrelated question gets none of them, and weak chunks can't
  // take the top-K or per-article slots before the gate sees the rest. Large-pack hits have their
  // own ranking and no similarity, so they aren't gated here.
  const fused = fuseRetrievalResults(
    [...gateByRelevance([...lexical, ...packs.lexical]), ...wikiLexical],
    gateByRelevance([...semantic, ...packs.semantic]),
    topK
  );
  // A what-to-do question: a pack section that says what to do (the preparedness pack's "During an earthquake") comes
  // right after the named articles, instead of competing in the fusion with keyword noise from the bundled corpus.
  const action = opts.action ?? ACTION_INTENT.test(query);
  // Up to three, so the named article and the other sources keep room.
  const steps = action
    ? wiki.flatMap((w) => w.hits.filter((h) => h.via !== "title" && h.action).map((h) => packHitToChunk(w.packId, h))).slice(0, 3)
    : [];
  const first = [...named, ...steps];
  const seen = new Set(first.map((c) => c.chunkId));
  // One copy per article passage across libraries (src/rag/dedupe.ts), before the cut, so a dropped
  // copy makes room for the next distinct source.
  const result = dedupeArticleCopies([
    ...first.filter((c, i) => first.findIndex((x) => x.chunkId === c.chunkId) === i),
    ...fused.filter((c) => !seen.has(c.chunkId)),
  ]).slice(0, Math.max(topK, named.length));
  // A what-to-do question: the lay sources the pack search added past its limit (a first-aid manual next to the
  // clinical article) must reach the answer, not be cut here with the rest of the keyword hits.
  if (action) {
    const inResult = new Set(result.map((c) => c.chunkId));
    const lay = wiki
      .flatMap((w) => w.hits.filter((h) => LAY_SOURCES.has(h.source)).map((h) => packHitToChunk(w.packId, h)))
      .filter((c) => !inResult.has(c.chunkId));
    // Through the same copy check as the rest (result is already one copy per passage, so it all stays).
    result.push(...dedupeArticleCopies([...result, ...lay]).slice(result.length, result.length + 2));
  }
  return result;
}

export { assemblePrompt } from "./pure";
export type { ConversationTurn, ConversationHistory } from "./pure";
