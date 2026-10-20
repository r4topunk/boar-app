/**
 * Search over a large knowledge pack (format 2, built by
 * scripts/build-wiki-pack.mjs): Wikipedia + Wikivoyage text in zstd blocks, a
 * contentless FTS5 index, a redirects table and per-article popularity.
 *
 * Takes the database through a small interface (PackSql) so the same code
 * runs on the phone (expo-sqlite) and in tests (node:sqlite).
 *
 * The retrieval design is ported from AndroidLM's Corpus.kt / rag.py
 * (https://github.com/Phineas1500/AndroidLM, Apache-2.0): rarest-first query
 * stems with a df cut, whole-index BM25 with a title-column weight and a
 * popularity prior, titles resolved through redirects, and per-article
 * passages (lead + best sections). Additions here: title candidates taken
 * from the question itself (no LLM call), and an optional expansion callback
 * that's only used when the keyword search comes back thin.
 */

import { cosineSimilarityInt8 } from "./pure";
import { EXPLAIN_INTENT } from "./explain";

export interface PackSql {
  getAllAsync<T>(sql: string, params: any[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: any[]): Promise<T | null>;
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: any[]): Promise<unknown>;
}

export type Decompress = (data: Uint8Array) => Uint8Array;

export interface Stem {
  stem: string;
  idf: number;
}

export type PackSource = "enwiki" | "enwikivoyage" | "enwikibooks" | "appropedia" | "usgov" | "eips" | "ethspecs" | "ethereumorg" | "bips";

/** A ranked BM25 chunk before its text is read. */
export interface Candidate {
  chunkId: number;
  articleId: number;
  start: number;
  end: number;
  score: number;
}

export interface Article {
  id: number;
  title: string;
  source: PackSource;
  views: number;
  text: string;
  /** Page URL and license, when the pack records them per article (multi-source packs). */
  url?: string;
  license?: string;
}

export interface PackHit {
  articleId: number;
  chunkId: number;
  title: string;
  /** Heading path of the passage inside the article ("History > Early years"), "" for the lead. */
  section: string;
  text: string;
  start: number;
  end: number;
  score: number;
  /** "title": the article was named by the question or the planner; "bm25": whole-index keyword hit. */
  via: "title" | "bm25";
  source: PackSource;
  /** Monthly pageviews of the article (0 when unknown). */
  views: number;
  lead: boolean;
  /** The passage's section tells what to do (Treatment, First aid, During an earthquake…): see ACTION_SECTION. */
  action: boolean;
  /** The source page and its license, when the pack records them (otherwise derive from title and source). */
  url?: string;
  license?: string;
}

export interface PackSearchOptions {
  /** Article titles to look up first, e.g. proposed by the model. The question's own n-grams are always tried. */
  titles?: string[];
  k?: number;
  /**
   * The question asks what to do (first aid, emergencies), when the query alone doesn't say so: a Portuguese
   * question searched by its English names ("Earthquake"), or a canonical query. Default: read from the query.
   */
  action?: boolean;
  /** The question asks why or what causes something (same reason as `action`). Default: read from the query. */
  explain?: boolean;
  /**
   * Called only when the keyword search finds fewer than `minHits` passages:
   * returns extra titles or keywords (e.g. from one short LLM turn), which are
   * searched once more. Keeps the LLM off the common path.
   */
  expand?: (query: string) => Promise<string[]>;
  minHits?: number;
  /**
   * The question's embedding (the app's embedding model). With it, keyword
   * hits are re-ranked by how close their article's lead is to the question,
   * and a hit that misses the question's words but is semantically close
   * (>= SEMANTIC_KEEP) is kept.
   */
  queryVec?: Float32Array;
}

// Index = articles.source code written by scripts/build-wiki-pack.mjs.
const SOURCES: PackSource[] = ["enwiki", "enwikivoyage", "enwikibooks", "appropedia", "usgov", "eips", "ethspecs", "ethereumorg", "bips"];

/** Share of the question's term weight a name in it must carry to be treated as the question's subject. */
export const NAMED_MIN_SHARE = 0.5;

/** Questions that read like travel planning: a same-named Wikivoyage guide goes before the encyclopedia article. */
/** Questions asking what to do (first aid, emergencies), in English or Portuguese. */
export const ACTION_INTENT =
  /\b(what (do|should|can|must) (i|we|you) do|what to do|how (do|can|should) (i|we|you) (treat|stop|help|survive|make|purify|disinfect|respond|care)|how to (treat|stop|help|survive|make|purify|disinfect)|treat(ing|ment)?|first aid|stop (a|the)?\s*\w*\s*(bleed|nosebleed)|o que (eu )?(fa[cç]o|fazer|devo fazer)|como (tratar|parar|socorrer|fa[cç]o|agir|purificar|tornar)|primeiros socorros|socorr|\b(stop|treat|first aid)\s*[?.!]*$)/i;
/** Section headings that tell what to do, for ACTION_INTENT questions. */
export const ACTION_SECTION =
  /\b(treatment|treating|first aid|management|what to do|during|after|immediate|emergency (care|treatment|response)|how to|steps|response|survival|purification|disinfection|rescue|resuscitation|tratamento|primeiros socorros|o que fazer)\b/i;
/** Background sections that don't say what to do; ranked below everything else for ACTION_INTENT questions. */
export const BACKGROUND_SECTION =
  /\b(prevent(ion|ing)?|signs?|symptoms?|epidemiology|history|causes?|pathophysiology|diagnosis|society|culture|research|etymology|statistics|by country|quality by|in (fiction|popular culture)|terminology|classification|see also|preparation|preparedness|prepare|before|forecast\w*|predict\w*|regulation|testing)\b/i;

/**
 * What a section is for, from its heading path ("Management > Intravenous fluids"). The last heading decides first:
 * "Management > Forecasting" is background. "action" when the last heading itself says what to do, "action-sub"
 * when only a parent does.
 */
const IMPERATIVE =
  /^(?:["“]?)(do not|don't|never|always|stay|get|keep|move|go|drop|cover|hold|take|call|apply|remove|cool|wash|press|pinch|lean|lie|sit|stand|put|place|use|avoid|check|turn|open|close|leave|seek|shelter|protect|stop|drink|boil|rinse|elevate|raise|loosen|wrap|clean|find|look|listen|help|give|try|watch|wait|walk|run|crawl|follow|make|bring|carry|tie|immobili[sz]e|monitor|reassure|if [^,]{1,60}, (?:do not|don't|stay|get|keep|move|go|drop|cover|hold|take|call|leave|use|stop))\b/i;

/** Share of a passage's sentences that tell the reader what to do ("Stay indoors.", "Do not run!"). */
export function instructionShare(text: string): number {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim()).filter((s) => s.length > 3);
  return sentences.length ? sentences.filter((s) => IMPERATIVE.test(s)).length / sentences.length : 0;
}

/**
 * For a what-to-do question: the best what-to-do section with its own subsections first, the section before its
 * subsections ("During an earthquake", then "During > If you are indoors"; "Treatment", then "Treatment > Nasal
 * packing"), then the next section's. Sections are grouped by their top heading, groups ordered by their best score.
 */
export function stepsFirst<T extends { s: number }>(items: T[], sectionOf: (x: T) => string): T[] {
  const top = (x: T) => sectionOf(x).split(" > ")[0];
  const best = new Map<string, number>();
  for (const x of items) best.set(top(x), Math.max(best.get(top(x)) ?? -Infinity, x.s));
  const byScore = [...items].sort((a, b) => best.get(top(b))! - best.get(top(a))! || b.s - a.s);
  // Within a group the order is by score, except that a section listed here comes before its own subsections.
  const out: T[] = [];
  for (const x of byScore) {
    const path = sectionOf(x).split(" > ");
    for (let d = 1; d < path.length; d++) {
      const ancestor = byScore.find((y) => sectionOf(y) === path.slice(0, d).join(" > "));
      if (ancestor && !out.includes(ancestor)) out.push(ancestor);
    }
    if (!out.includes(x)) out.push(x);
  }
  return out;
}

/** Sources written for lay readers (first-aid manuals, government guidance, travel guides), not clinical articles. */
export const LAY_SOURCES = new Set<PackSource>(["enwikibooks", "usgov", "enwikivoyage"]);

/** Share of imperative sentences above which a section with a neutral heading counts as steps (lay first-aid manuals). */
const STEPS_SHARE = 0.35;

/**
 * Whether a passage tells what to do: its heading says so (Treatment, First aid, During…), or its heading is neutral
 * ("Hypothermia", "Animal bites > Snakes" in a first-aid manual) and most of it is instructions.
 */
export function isActionPassage(section: string, text: string): boolean {
  const kind = sectionKind(section);
  return kind.startsWith("action") || (kind === "other" && instructionShare(text) >= STEPS_SHARE);
}

export function sectionKind(section: string): "action" | "action-sub" | "background" | "other" {
  const path = section.split(" > ");
  const leaf = path[path.length - 1];
  if (BACKGROUND_SECTION.test(leaf)) return "background";
  if (ACTION_SECTION.test(leaf)) return "action";
  const parents = path.slice(0, -1).join(" > ");
  if (ACTION_SECTION.test(parents)) return "action-sub";
  return BACKGROUND_SECTION.test(parents) ? "background" : "other";
}

const TRAVEL_INTENT = /\b(visit|visiting|things to (see|do)|what (can|should) (i|we) (see|do)|see and do|travel|trip|get (to|there|around)|getting (to|around)|stay|hotel|hostel|eat|restaurants?|sights?|tourists?|itinerary|by (train|bus|car|ferry)|airport)\b/i;

/**
 * Practical travel questions TRAVEL_INTENT doesn't word as a trip ("What plug type does Brazil use?", "Is tap
 * water safe in Mexico City?", "How do I say thank you in Thai?"), EN and PT. With TRAVEL_INTENT, the only
 * questions whose capitalized destination goes first (see titlesInQuestion). Specific phrases only: a bare
 * generic word makes other questions look like travel ("Em que época Roma caiu?", "Tips for learning Rust").
 */
const TRAVEL_PRACTICAL =
  /\b(plugs?|plug types?|voltage|what currency|currency (is )?used|atms?|pay (by|with) (a )?card|tipping|tap water|drinking water|emergency numbers?|visas?|driving licen[cs]e|drive on the (left|right)|ride-?hailing|say .+ in|phrasebook|best time to (visit|go|travel)|tomadas?|voltagem|moeda|pagar com cart[aã]o|gorjetas?|[aá]gua da torneira|preciso de visto|visto de turista|como (se )?diz|melhor [eé]poca para)\b/i;
/** Trip-specific TRAVEL_INTENT phrases; not bare travel/trip/stay/eat ("Where did Darwin travel on the Beagle?"). */
const TRIP_INTENT = /\b(visit|visiting|things to (see|do)|see and do|get (to|there|around)|getting (to|around)|hotels?|hostels?|airports?|tourists?|itinerary|sightseeing)\b/i;

/**
 * A travel question: the only kind whose capitalized Wikivoyage destination goes first. Narrower than
 * TRAVEL_INTENT, which only orders sources (the guide before the encyclopedia article).
 */
export function isTravelQuestion(query: string): boolean {
  return TRIP_INTENT.test(query) || TRAVEL_PRACTICAL.test(query);
}

/** Words right before a place that make it where the traveller comes from, not where they go (EN, PT). */
const ORIGIN_CUE =
  /\b(from|live in|living in|lives in|resident of|citizens? of|passport holders? of|compared (to|with)|saindo de|vindo de|partindo de|morando em|moro em|cidad[ãa]os? d[aeo]s?|comparad[oa] (a|com))\s+(the\s+|a\s+|an\s+|o\s+|os\s+|as\s+)?$/i;

/**
 * Words right before a place that make it where the question goes (EN, PT): "in Norway", "a visa for Japan",
 * "visit Chiang Mai", "does Brazil use", "para o Brasil". A destination needs one, so the capitalized opening
 * word ("Camping in Norway…", "Hotels in Tokyo…", "Moro em Lisboa…") never is one.
 */
const PLACE_CUE =
  /\b(in|to|for|at|around|near|into|across|visit|visiting|does|do|is|are|em|para|pra|no|na|nos|nas|[àa]|ao|aos|[àa]s|visitar|conhecer)\s+(the\s+|a\s+|an\s+|o\s+|os\s+|as\s+)?$/i;

/** Question words that open an EN or PT question: capitalized there, never a destination ("Como tratar…"). */
const QUESTION_WORDS = new Set([
  "what", "when", "where", "why", "how", "who", "which", "whose", "is", "are", "can", "do", "does", "did", "should", "tell",
  "como", "quando", "onde", "porque", "por", "qual", "quais", "quem", "quanto", "quantos", "o", "a", "os", "as", "é", "existe",
]);

/** Cosine (bge-small) of a lead that's about the question even without its words. */
export const SEMANTIC_KEEP = 0.7;

/** Monthly views below which a topic is "long tail": answer from the sources, not the model's memory. */
export const LONG_TAIL_VIEWS = 5000;

/** Portuguese and Spanish function words, left out of a question's subject weight (not of its search terms). */
const FOREIGN_FUNCTION_WORDS = new Set(
  "o os a as um uma uns umas de do da dos das em no na nos nas num numa por para com sem que como qual quais quando onde porque se ao aos el la los las un una del al en con por para que como cual cuando donde es son y e ou".split(" ")
);

/** Stems of words that only make a question a what-to-do one; they carry no subject. */
const ACTION_WORDS = new Set(["stop", "treat", "help", "first", "aid", "handl", "respond", "surviv"]);

const STOPWORDS = new Set(
  (
    "a about above after again against all also am an and any are as at be because been before being below " +
    "between both but by can could compare comparison describe did difference differences do does doing down " +
    "during each explain few for from further give had has have having he her here hers him his how i if in " +
    "into is it its itself just know like me mean means more most much my no nor not now of off on once only " +
    "or other our out over own please same she should show so some such summarize tell than that the their " +
    "them then there these they this those through to too under until up us very versus vs was we were what " +
    "when where which while who whom whose why will with would you your"
  ).split(" ")
);

const HEADING = /^(#{1,6})\s+(.*)$/gm;
const BLOCK_CACHE = 16;
const ARTICLE_CACHE = 16;
// Batched lookups (BATCHRET): on the phone every SQL call is a JS<->native round trip (7-9 ms for a one-row read on a
// Pixel 8a, LITELAT), so per-term, per-title and per-article lookups are fetched with one IN (...) query each and kept
// in small caches. Every cached value is what the one-row query returns (the pack is read-only), so results don't change.
/** Stemmed terms per question text, df per term, article rows per id (no text), article titles per id. */
const STEM_CACHE = 512;
const DF_CACHE = 8192;
const ROW_CACHE = 2048;
const TITLE_CACHE = 8192;
const RESOLVED_CACHE = 8192;
/** Compressed blocks fetched per round trip: the block asked for plus the next ones the ranked candidates will read. */
const BLOCK_WINDOW = 8;
/** Bound parameters per IN (...) query (SQLite's limit is 32766 since 3.32; older builds 999). */
const IN_CHUNK = 500;

/** The content words of a text that stems() tokenizes, joined (the key of the stem cache). */
function stemWords(text: string): string {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOPWORDS.has(w)).join(" ");
}

interface ArticleRow {
  title: string;
  source: number;
  views: number;
  block_id: number;
  off: number;
  len: number;
  meta: { url: string | null; license: string | null } | null;
}

/** Heading path in force at UTF-16 offset `start` of an article's text (chunks store offsets only). */
export function sectionAt(text: string, start: number): string {
  const path: string[] = [];
  // Same result as matching HEADING over text.slice(0, start), from a heading index built once per text:
  // articlePassages asks this for every chunk of an article (and pairs of them), which rescanned a big
  // Wikivoyage guide from the top each time (Thailand, 257 chunks: 1.8 s on an M1).
  for (const h of headingsOf(text)) {
    if (h.at >= start) break;
    const level = h.level;
    path.length = level - 1;
    // A heading line cut by `start` reads as far as `start`, as the sliced match did.
    path[level - 1] = (h.lineEnd > start ? text.slice(h.titleAt, start) : h.title).trim();
  }
  return path.slice(1).filter(Boolean).join(" > ");
}

let headingsText: string | null = null;
let headingsCache: Array<{ at: number; level: number; titleAt: number; lineEnd: number; title: string }> = [];

/** Every heading of `text` in order; the last text's index is kept (articlePassages works one article at a time). */
function headingsOf(text: string) {
  if (text === headingsText) return headingsCache;
  const out: typeof headingsCache = [];
  for (const m of text.matchAll(HEADING)) {
    const at = m.index!;
    const lineEnd = at + m[0].length;
    out.push({ at, level: m[1].length, titleAt: lineEnd - m[2].length, lineEnd, title: m[2] });
  }
  headingsText = text;
  headingsCache = out;
  return out;
}

/**
 * FTS5 term for a stem. Porter turns a final y into i ("purify" → "purifi")
 * but "purification" into "purif", so a stem ending in "i" is matched as a
 * prefix of the stem without it; others match exactly (a prefix on every stem
 * would let "water" match "watermelon").
 */
export function matchTerm(stem: string): string {
  const q = (t: string) => `"${t.replace(/"/g, '""')}"`;
  return stem.endsWith("i") && stem.length > 4 ? `${q(stem.slice(0, -1))}*` : q(stem);
}

/** Surface-form prefix of a porter stem (porter turns a final y into i: energy → energi). */
export function prefixOf(stem: string): string {
  return stem.endsWith("i") && stem.length > 3 ? stem.slice(0, -1) : stem;
}

const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Occurrences of `prefix` starting at a word boundary in `text` (both lower-cased). */
export function countAtBoundary(prefix: string, text: string, firstOnly = false): number {
  let n = 0;
  for (let i = text.indexOf(prefix); i >= 0; i = text.indexOf(prefix, i + 1)) {
    if (isWordChar(text[i - 1])) continue;
    n++;
    if (firstOnly) break;
  }
  return n;
}

/** Share of the question's idf mass whose terms occur in `text`. */
/**
 * Whether two passages say nearly the same thing (one article copying another's paragraph:
 * "NSA cryptography" and "NSA Suite B Cryptography"): Jaccard similarity of their word 5-grams.
 */
export function nearDuplicate(a: string, b: string, threshold = 0.5): boolean {
  const grams = (t: string) => {
    const w = t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const out = new Set<string>();
    for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(" "));
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (!ga.size || !gb.size) return false;
  let both = 0;
  for (const g of ga) if (gb.has(g)) both++;
  return both / (ga.size + gb.size - both) >= threshold;
}

export function coverage(text: string, stems: Stem[]): number {
  const low = text.toLowerCase();
  const total = stems.reduce((s, x) => s + x.idf, 0) || 1;
  return stems.filter((s) => countAtBoundary(prefixOf(s.stem), low, true) > 0).reduce((s, x) => s + x.idf, 0) / total;
}

/**
 * Word n-grams of the question that could be article titles, longest first:
 * no leading/trailing stopword, at least one capitalized or rare-looking word.
 */
export function titleCandidates(query: string, maxLen = 5): string[] {
  const words = query.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? [];
  const clean = words.map((w) => w.replace(/[.'’-]+$/, ""));
  const out: string[] = [];
  const seen = new Set<string>();
  for (let len = Math.min(maxLen, clean.length); len >= 1; len--) {
    for (let i = 0; i + len <= clean.length; i++) {
      const gram = clean.slice(i, i + len);
      const first = gram[0].toLowerCase();
      const last = gram[len - 1].toLowerCase();
      if (STOPWORDS.has(first) || STOPWORDS.has(last)) continue;
      if (gram.every((w) => STOPWORDS.has(w.toLowerCase()))) continue;
      const title = gram.join(" ");
      const key = title.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(title);
      }
    }
  }
  return out;
}

/** Plural → singular guesses for title lookup ("vaccines" → "vaccine"). */
function singularTitle(title: string): string | null {
  if (/ies$/i.test(title)) return title.replace(/ies$/i, "y");
  if (/[^s]s$/i.test(title) && title.length > 4) return title.slice(0, -1);
  return null;
}

class Lru<K, V> extends Map<K, V> {
  constructor(private max: number) {
    super();
  }
  put(k: K, v: V): V {
    this.delete(k);
    this.set(k, v);
    if (this.size > this.max) this.delete(this.keys().next().value as K);
    return v;
  }
}

function utf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(bytes);
  // Fallback for runtimes without TextDecoder.
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let cp: number;
    if (b < 0x80) cp = b;
    else if (b < 0xe0) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b < 0xf0) cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    else cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    out += String.fromCodePoint(cp);
  }
  return out;
}

/** Ranking constants, measured on eval/retrieval (docs/KNOWLEDGE_PACKS.md). */
export interface PackTuning {
  /** bm25() column weights: title, section heading, body. */
  weights: [number, number, number];
  /** Popularity prior: + prior × log10(1 + monthly views). */
  prior: number;
  /** Share of the question's term weight a name in it must carry to go first. */
  namedMinShare: number;
  /** BM25 candidate chunks before the per-article cap and relevance gate. */
  pool: number;
  /** Weight of the lead-embedding similarity when a query vector is given (0 = keyword order only). */
  semanticWeight: number;
}

// Chosen on the dev half of eval/retrieval/questions.v1 (2026-09-26): AndroidLM's title
// weight 8 and prior 2 cost 6 points of test recall@1 on these questions.
export const DEFAULT_TUNING: PackTuning = { weights: [2, 1, 1], prior: 0.5, namedMinShare: NAMED_MIN_SHARE, pool: 80, semanticWeight: 0 };

export class WikiPack {
  tuning: PackTuning = { ...DEFAULT_TUNING };
  private blocks = new Lru<number, Uint8Array>(BLOCK_CACHE);
  private articles = new Lru<number, Article>(ARTICLE_CACHE);
  private resolved = new Lru<string, number | null>(RESOLVED_CACHE);
  private stemCache = new Lru<string, string[]>(STEM_CACHE);
  private dfCache = new Lru<string, number | null>(DF_CACHE);
  private rows = new Lru<number, ArticleRow>(ROW_CACHE);
  private titlesById = new Lru<number, string>(TITLE_CACHE);
  /** Compressed blocks fetched ahead for the current search, and the order its candidates will read them in. */
  private zblocks = new Map<number, Uint8Array>();
  private blockPlan: number[] = [];

  private constructor(
    private db: PackSql,
    private decompress: Decompress,
    readonly meta: Record<string, string>,
    private nIndexed: number,
    private hasRedirects: boolean,
    private hasDf: boolean,
    private hasMeta: boolean,
    /** Sources besides Wikipedia and Wikivoyage in a multi-source pack (EIPs, BIPs…): their titles count as names too. */
    private topicSources: PackSource[] = []
  ) {}

  static async open(db: PackSql, decompress: Decompress): Promise<WikiPack> {
    const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM meta", []);
    const meta = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    if (meta.format !== "boar-knowledge-pack" || meta.formatVersion !== "2") {
      throw new Error("not a format-2 knowledge pack");
    }
    // Vocabulary views: fts_v gives each stem's document count, qtok stems a question with the index's tokenizer.
    await db.execAsync(`
      CREATE VIRTUAL TABLE IF NOT EXISTS temp.fts_v USING fts5vocab(main, fts, row);
      CREATE VIRTUAL TABLE IF NOT EXISTS temp.qtok USING fts5(x, tokenize='porter unicode61 remove_diacritics 2');
      CREATE VIRTUAL TABLE IF NOT EXISTS temp.qtok_v USING fts5vocab(temp, qtok, row);
      CREATE VIRTUAL TABLE IF NOT EXISTS temp.qtok_i USING fts5vocab(temp, qtok, instance);
    `);
    const tables = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'", []);
    const has = (n: string) => tables.some((t) => t.name === n);
    // Only multi-source packs (small topic packs) record article_meta, so the scan stays cheap.
    const topicSources = has("article_meta")
      ? (await db.getAllAsync<{ source: number }>("SELECT DISTINCT source FROM articles", []))
          .map((r) => SOURCES[r.source])
          .filter((x): x is PackSource => !!x && x !== "enwiki" && x !== "enwikivoyage")
      : [];
    return new WikiPack(db, decompress, meta, Number(meta.indexedChunks) || 1, has("redirects"), has("df"), has("article_meta"), topicSources);
  }

  /** [stem, idf] for the content words of `text`, stemmed by FTS5 itself. */
  async stems(text: string): Promise<Stem[]> {
    return (await this.stemsMany([text]))[0];
  }

  /**
   * stems() of several texts with one tokenizer pass (one row per text, read back through the instance vocabulary in
   * the row vocabulary's term order) and one df query for all their terms. Texts seen before cost no SQL.
   */
  async stemsMany(texts: string[]): Promise<Stem[][]> {
    const keys = texts.map(stemWords);
    const terms = new Map<string, string[]>();
    const todo: string[] = [];
    for (const k of keys) {
      if (!k || terms.has(k)) continue;
      const hit = this.stemCache.get(k);
      if (hit) terms.set(k, hit);
      else if (!todo.includes(k)) todo.push(k);
    }
    for (let i = 0; i < todo.length; i += IN_CHUNK / 2) {
      const part = todo.slice(i, i + IN_CHUNK / 2);
      await this.db.execAsync("DELETE FROM temp.qtok");
      await this.db.runAsync(`INSERT INTO temp.qtok (rowid, x) VALUES ${part.map(() => "(?, ?)").join(", ")}`, part.flatMap((k, j) => [j + 1, k]));
      const rows = await this.db.getAllAsync<{ doc: number; term: string }>("SELECT DISTINCT doc, term FROM temp.qtok_i ORDER BY doc, term", []);
      const per = part.map(() => [] as string[]);
      for (const r of rows) per[r.doc - 1].push(r.term);
      part.forEach((k, j) => (terms.set(k, per[j]), this.stemCache.put(k, per[j])));
    }
    const df = await this.docFreqs([...new Set([...terms.values()].flat())]);
    return keys.map((k) => {
      const out: Stem[] = [];
      for (const term of k ? terms.get(k)! : []) {
        const doc = df.get(term);
        if (doc != null && doc > 0) out.push({ stem: term, idf: Math.log(this.nIndexed / doc) });
      }
      return out;
    });
  }

  /** Document count per term: the df table's when it has the term, else the index's own (null when neither has it). */
  private async docFreqs(terms: string[]): Promise<Map<string, number | null>> {
    const out = new Map<string, number | null>();
    const need: string[] = [];
    for (const t of terms) {
      if (this.dfCache.has(t)) out.set(t, this.dfCache.get(t)!);
      else need.push(t);
    }
    if (!need.length) return out;
    const found = new Map<string, number>();
    // A common term's count is precomputed in df; a rarer one's posting list is short enough to count.
    if (this.hasDf) for (const r of await this.inQuery<{ term: string; doc: number }>("SELECT term, doc FROM df WHERE term IN", need)) found.set(r.term, r.doc);
    const rest = need.filter((t) => !found.has(t));
    if (rest.length) for (const r of await this.inQuery<{ term: string; doc: number }>("SELECT term, doc FROM temp.fts_v WHERE term IN", rest)) found.set(r.term, r.doc);
    for (const t of need) {
      const doc = found.get(t) ?? null;
      this.dfCache.put(t, doc);
      out.set(t, doc);
    }
    return out;
  }

  /** `sql` ending in "IN" (optionally followed by `tail`), run over `values` in chunks of IN_CHUNK. */
  private async inQuery<T>(sql: string, values: Array<string | number>, tail = "", tailParams: Array<string | number> = []): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < values.length; i += IN_CHUNK) {
      const part = values.slice(i, i + IN_CHUNK);
      out.push(...(await this.db.getAllAsync<T>(`${sql} (${part.map(() => "?").join(",")})${tail}`, [...part, ...tailParams])));
    }
    return out;
  }

  /** Rarest-first stems, dropping those in more than `maxDf` of all chunks while `keepMin` rarer ones remain. */
  queryTerms(stems: Stem[], maxDf = 0.02, keepMin = 3): string[] {
    const ranked = [...stems].sort((a, b) => b.idf - a.idf);
    const kept = ranked.filter((s) => s.idf >= Math.log(1 / maxDf)).map((s) => s.stem);
    return kept.length >= keepMin ? kept : ranked.slice(0, keepMin).map((s) => s.stem);
  }

  private async block(id: number): Promise<Uint8Array> {
    const hit = this.blocks.get(id);
    if (hit) return hit;
    if (!this.zblocks.has(id)) await this.fetchBlocks(id);
    const z = this.zblocks.get(id);
    if (!z) throw new Error(`pack block ${id} missing`);
    return this.blocks.put(id, this.decompress(new Uint8Array(z)));
  }

  /** Block `id` (compressed) and, in one query, the next BLOCK_WINDOW - 1 the current search's candidates will read. */
  private async fetchBlocks(id: number): Promise<void> {
    const want = [id];
    const at = this.blockPlan.indexOf(id);
    if (at >= 0) {
      for (const b of this.blockPlan.slice(at + 1)) {
        if (want.length >= BLOCK_WINDOW) break;
        if (!this.blocks.has(b) && !this.zblocks.has(b) && !want.includes(b)) want.push(b);
      }
    }
    for (const r of await this.inQuery<{ id: number; zdata: Uint8Array }>("SELECT id, zdata FROM blocks WHERE id IN", want)) this.zblocks.set(r.id, r.zdata);
  }

  /**
   * Rows (no text) of these articles, in one query (plus one for their url/license), for article() to read; their
   * blocks go on the plan in this order, so a block fetch also brings the ones read next. Unknown ids are left out
   * (article() then fails as it always did).
   */
  async prefetchArticles(ids: number[]): Promise<void> {
    const order = [...new Set(ids)];
    const need = order.filter((id) => !this.articles.has(id) && !this.rows.has(id));
    if (need.length) {
      const rows = await this.inQuery<{ id: number; title: string; source: number; views: number; block_id: number; off: number; len: number }>(
        "SELECT id, title, source, views, block_id, off, len FROM articles WHERE id IN",
        need
      );
      const metas = new Map<number, { url: string | null; license: string | null }>();
      if (this.hasMeta && rows.length) {
        const m = await this.inQuery<{ article_id: number; url: string | null; license: string | null }>(
          "SELECT article_id, url, license FROM article_meta WHERE article_id IN",
          rows.map((r) => r.id)
        );
        for (const r of m) metas.set(r.article_id, { url: r.url, license: r.license });
      }
      for (const r of rows) {
        this.rows.put(r.id, { title: r.title, source: r.source, views: r.views, block_id: r.block_id, off: r.off, len: r.len, meta: metas.get(r.id) ?? null });
        this.titlesById.put(r.id, r.title);
      }
    }
    for (const id of order) {
      const r = this.rows.get(id);
      if (r && !this.blockPlan.includes(r.block_id)) this.blockPlan.push(r.block_id);
    }
  }

  /** Forgets what was fetched ahead for one search (compressed blocks and their read order). */
  private clearPrefetch(): void {
    this.zblocks.clear();
    this.blockPlan = [];
  }

  async article(id: number): Promise<Article> {
    const hit = this.articles.get(id);
    if (hit) return hit;
    let a = this.rows.get(id);
    if (!a) {
      const r = await this.db.getFirstAsync<{ title: string; source: number; views: number; block_id: number; off: number; len: number }>(
        "SELECT title, source, views, block_id, off, len FROM articles WHERE id = ?",
        [id]
      );
      if (!r) throw new Error(`pack article ${id} missing`);
      const meta = this.hasMeta
        ? await this.db.getFirstAsync<{ url: string | null; license: string | null }>("SELECT url, license FROM article_meta WHERE article_id = ?", [id])
        : null;
      a = { title: r.title, source: r.source, views: r.views, block_id: r.block_id, off: r.off, len: r.len, meta: meta ?? null };
      this.rows.put(id, a);
    }
    const block = await this.block(a.block_id);
    const text = utf8(block.subarray(a.off, a.off + a.len));
    const m = a.meta;
    return this.articles.put(id, {
      id,
      title: a.title,
      source: SOURCES[a.source] ?? "enwiki",
      views: a.views,
      text,
      ...(m?.url ? { url: m.url } : {}),
      ...(m?.license ? { license: m.license } : {}),
    });
  }

  /**
   * Article id for a title: exact (case-insensitive), then redirects, then,
   * when `fuzzy`, a title search preferring the most-read candidate with at
   * most one extra word. One-word titles never go fuzzy (too often another entity).
   */
  async resolveTitle(title: string, opts: { fuzzy?: boolean; source?: PackSource } = {}): Promise<number | null> {
    const { fuzzy = true, source = "enwiki" } = opts;
    const key = `${fuzzy ? "f" : "x"}:${source}:${title}`;
    if (this.resolved.has(key)) return this.resolved.get(key)!;
    const src = SOURCES.indexOf(source);
    let id =
      (await this.db.getFirstAsync<{ id: number }>(
        "SELECT id FROM articles WHERE title = ? COLLATE NOCASE AND source = ? ORDER BY views DESC LIMIT 1",
        [title, src]
      ))?.id ?? null;
    if (id === null && this.hasRedirects) {
      id =
        (await this.db.getFirstAsync<{ article_id: number }>(
          `SELECT r.article_id FROM redirects r JOIN articles a ON a.id = r.article_id
           WHERE r.title = ? AND a.source = ? ORDER BY a.views DESC LIMIT 1`,
          [title, src]
        ))?.article_id ?? null;
    }
    const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (id === null && fuzzy && words.length >= 2) {
      const match = `title:(${words.map((w) => `"${w}"`).join(" AND ")})`;
      const rows = await this.db.getAllAsync<{ title: string; views: number; id: number }>(
        `SELECT a.id, a.title, a.views FROM (SELECT rowid FROM fts WHERE fts MATCH ? ORDER BY bm25(fts, 8.0, 0.0, 0.0) LIMIT 30) f
         JOIN chunks c ON c.id = f.rowid JOIN articles a ON a.id = c.article_id WHERE a.source = ?`,
        [match, src]
      );
      let best = -Infinity;
      for (const r of rows) {
        const extra = Math.max(0, (r.title.match(/[\p{L}\p{N}]+/gu) ?? []).length - words.length);
        if (extra > 1) continue;
        const k = Math.log10(10 + r.views) - 0.5 * extra;
        if (k > best) [best, id] = [k, r.id];
      }
    }
    this.resolved.put(key, id);
    return id;
  }

  /**
   * resolveTitle(title, { fuzzy: false, source }) for every title and source, in one query on articles and one on
   * redirects, each matching the titles with the same comparison as resolveTitle's own query (the titles are joined
   * as a VALUES list, so a column's collation applies exactly as with a bound parameter). A title whose best match is
   * a tie (two articles with the same views) is left to resolveTitle's own query.
   */
  async prefetchTitles(titles: string[], sources: PackSource[]): Promise<void> {
    const srcs = [...new Set(sources)].map((s) => [s, SOURCES.indexOf(s)] as const);
    const list = [...new Set(titles)].filter((t) => srcs.some(([s]) => !this.resolved.has(`x:${s}:${t}`)));
    if (!list.length) return;
    type Best = { id: number; views: number; tie: boolean };
    const pick = (m: Map<string, Best>, key: string, id: number, views: number) => {
      const b = m.get(key);
      if (!b || views > b.views) m.set(key, { id, views, tie: false });
      else if (views === b.views && id !== b.id) b.tie = true;
    };
    const srcParams = srcs.map(([, i]) => i);
    const srcIn = `(${srcParams.map(() => "?").join(",")})`;
    const exact = new Map<string, Best>();
    const redirect = new Map<string, Best>();
    for (let i = 0; i < list.length; i += IN_CHUNK) {
      const part = list.slice(i, i + IN_CHUNK);
      const q = `WITH q(t) AS (VALUES ${part.map(() => "(?)").join(", ")})`;
      for (const r of await this.db.getAllAsync<{ t: string; id: number; title: string; source: number; views: number }>(
        `${q} SELECT q.t AS t, a.id, a.title, a.source, a.views FROM q JOIN articles a ON a.title = q.t COLLATE NOCASE WHERE a.source IN ${srcIn}`,
        [...part, ...srcParams]
      )) {
        pick(exact, `${r.source}\u0000${r.t}`, r.id, r.views);
        this.titlesById.put(r.id, r.title);
      }
      if (!this.hasRedirects) continue;
      for (const r of await this.db.getAllAsync<{ t: string; id: number; title: string; source: number; views: number }>(
        `${q} SELECT q.t AS t, r.article_id AS id, a.title, a.source, a.views FROM q JOIN redirects r ON r.title = q.t JOIN articles a ON a.id = r.article_id WHERE a.source IN ${srcIn}`,
        [...part, ...srcParams]
      )) {
        pick(redirect, `${r.source}\u0000${r.t}`, r.id, r.views);
        this.titlesById.put(r.id, r.title);
      }
    }
    for (const t of list) {
      for (const [s, i] of srcs) {
        const key = `x:${s}:${t}`;
        if (this.resolved.has(key)) continue;
        const e = exact.get(`${i}\u0000${t}`);
        if (e) {
          if (!e.tie) this.resolved.put(key, e.id);
          continue;
        }
        const r = this.hasRedirects ? redirect.get(`${i}\u0000${t}`) : undefined;
        if (r?.tie) continue;
        this.resolved.put(key, r ? r.id : null);
      }
    }
  }

  /** BM25-like score of a passage for the question, 0..1; question terms in the heading count double. */
  private passageScore(text: string, start: number, end: number, stems: Stem[]): number {
    const body = text.slice(start, end).toLowerCase();
    const heading = sectionAt(text, start).toLowerCase();
    const total = stems.reduce((s, x) => s + x.idf, 0) || 1;
    let score = 0;
    for (const { stem, idf } of stems) {
      const p = prefixOf(stem);
      const tf = countAtBoundary(p, body) + 2 * countAtBoundary(p, heading);
      score += (idf * tf) / (tf + 1.5);
    }
    return score / total;
  }

  private async hit(articleId: number, chunkId: number, start: number, end: number, score: number, via: PackHit["via"], lead = false): Promise<PackHit> {
    const a = await this.article(articleId);
    return {
      articleId,
      chunkId,
      title: a.title,
      section: sectionAt(a.text, start),
      text: a.text.slice(start, end).trim(),
      start,
      end,
      score: Math.round(score * 100) / 100,
      via,
      source: a.source,
      views: a.views,
      lead,
      action: !lead && isActionPassage(sectionAt(a.text, start), a.text.slice(start, end)),
      ...(a.url ? { url: a.url } : {}),
      ...(a.license ? { license: a.license } : {}),
    };
  }

  /** The article's lead chunk plus its `nSections` chunks that best cover the question. */
  async articlePassages(articleId: number, stems: Stem[], nSections = 2, action = false, explain = false): Promise<PackHit[]> {
    const a = await this.article(articleId);
    const rows = await this.db.getAllAsync<{ id: number; start: number; end: number }>(
      "SELECT id, start, end FROM chunks WHERE article_id = ? ORDER BY id",
      [articleId]
    );
    if (!rows.length) return [];
    // The first chunk is often only the infobox facts; the prose lead follows it.
    const lead = a.text.startsWith("Key facts:", rows[0].start) && rows.length > 1 ? rows[1] : rows[0];
    const scored = rows
      .filter((r) => r !== lead)
      .map((r) => {
        // The section is read once per chunk here: the one-per-section filter below compared it for every pair.
        const sec = sectionAt(a.text, r.start);
        const s = this.passageScore(a.text, r.start, r.end, stems);
        if (!action) return { r, s, sec };
        // A what-to-do question wants the article's Treatment/First aid/During section, not its Prevention or History.
        const kind = sectionKind(sec);
        if (kind === "background") return { r, s: s * 0.3, sec };
        // Among what-to-do sections, the one that gives steps ("Stay indoors. Get down… Hold on…") over context; a
        // neutral heading whose text is mostly steps counts as a what-to-do section.
        const share = instructionShare(a.text.slice(r.start, r.end));
        if (kind === "other") return { r, s: share >= STEPS_SHARE ? s + 0.5 + 0.4 * share : s, sec };
        return { r, s: s + (kind === "action" ? 0.5 : 0.25) + 0.4 * share, sec };
      })
      .sort((x, y) => y.s - x.s || y.r.start - x.r.start)
      // One passage per section (the best-scored, first after the sort): two chunks of "Intravenous fluids" would
      // crowd out another section.
      .filter(
        (
          (seen) => (x: { sec: string }) =>
            !seen.has(x.sec) && (seen.add(x.sec), true)
        )(new Set<string>())
      );
    const ordered = action ? stepsFirst(scored, (x) => x.sec) : scored;
    const picked = ordered.slice(0, nSections).filter((x) => x.s > 0.15);
    const leadHit = () => this.hit(articleId, lead.id, lead.start, lead.end, 1, "title", true);
    if (explain) {
      // A why/what-causes question (RF-1): the section with more of the question's words that aren't the title
      // ("earthquake", "boundary" in Plate tectonics) goes before the lead, which usually just defines the subject.
      const beyond = stems.filter((s) => countAtBoundary(prefixOf(s.stem), a.title.toLowerCase(), true) === 0);
      const cover = (start: number, end: number) =>
        beyond.filter((s) => countAtBoundary(prefixOf(s.stem), a.text.slice(start, end).toLowerCase(), true) > 0).length;
      const best = [...picked].sort((x, y) => cover(y.r.start, y.r.end) - cover(x.r.start, x.r.end))[0];
      if (best && cover(best.r.start, best.r.end) > cover(lead.start, lead.end)) {
        return Promise.all([
          this.hit(articleId, best.r.id, best.r.start, best.r.end, best.s, "title"),
          leadHit(),
          ...picked.filter((x) => x !== best).map((x) => this.hit(articleId, x.r.id, x.r.start, x.r.end, x.s, "title")),
        ]);
      }
    }
    return Promise.all([leadHit(), ...picked.map((x) => this.hit(articleId, x.r.id, x.r.start, x.r.end, x.s, "title"))]);
  }

  /** Whole-index BM25 (column weights and popularity prior from `tuning`); at most `perArticle` per article. */
  async bm25(stems: Stem[], pool = this.tuning.pool, prior = this.tuning.prior, perArticle = 2): Promise<PackHit[]> {
    const out: PackHit[] = [];
    const cands = await this.bm25Candidates(stems, pool, prior, perArticle);
    await this.prefetchArticles(cands.map((c) => c.articleId));
    for (const c of cands) out.push(await this.materialize(c));
    return out;
  }

  /** bm25()'s ranking without reading any article text (cheap: index and table rows only). */
  async bm25Candidates(stems: Stem[], pool = this.tuning.pool, prior = this.tuning.prior, perArticle = 2): Promise<Candidate[]> {
    const terms = this.queryTerms(stems);
    if (!terms.length) return [];
    const rows = await this.db.getAllAsync<{ id: number; s: number; article_id: number; start: number; end: number; views: number }>(
      `SELECT f.rowid AS id, f.s, c.article_id, c.start, c.end, a.views
       FROM (SELECT rowid, bm25(fts, ${this.tuning.weights.map(Number).join(", ")}) AS s FROM fts WHERE fts MATCH ? ORDER BY s LIMIT ?) f
       JOIN chunks c ON c.id = f.rowid JOIN articles a ON a.id = c.article_id`,
      [terms.map(matchTerm).join(" OR "), pool]
    );
    const sorted = rows
      .map((r) => ({ chunkId: r.id, articleId: r.article_id, start: r.start, end: r.end, score: -r.s + prior * Math.log10(1 + r.views) }))
      .sort((a, b) => b.score - a.score || b.articleId - a.articleId || b.start - a.start);
    const per = new Map<number, number>();
    return sorted.filter((c) => {
      const n = per.get(c.articleId) ?? 0;
      per.set(c.articleId, n + 1);
      return n < perArticle;
    });
  }

  private materialize(c: Candidate): Promise<PackHit> {
    return this.hit(c.articleId, c.chunkId, c.start, c.end, c.score, "bm25");
  }

  private async isDisambiguationPage(id: number): Promise<boolean> {
    const known = this.titlesById.get(id);
    if (known !== undefined) return /\(disambiguation\)$/i.test(known);
    const row = await this.db.getFirstAsync<{ title: string }>("SELECT title FROM articles WHERE id = ?", [id]);
    if (row) this.titlesById.put(id, row.title);
    return !!row && /\(disambiguation\)$/i.test(row.title);
  }

  /**
   * Articles named by the question itself: its longest n-grams that are
   * titles or redirects, in Wikipedia and in Wikivoyage (the guide first when
   * the question sounds like travel). `share` is the part of the question's
   * term weight the name accounts for: "Daily Bugle" in a long question
   * about an actor is a side mention, "Fort Naroa" in "Where was Fort Naroa?"
   * is the subject.
   */
  async titlesInQuestion(query: string, stems: Stem[], max = 4): Promise<Array<{ id: number; share: number }>> {
    const rare = new Set(stems.filter((s) => s.idf >= Math.log(1 / 0.002)).map((s) => s.stem));
    // Portuguese/Spanish function words carry no subject; some packs index them (Appropedia's pages in those languages).
    // Nor do the words that only say the question wants steps ("nosebleed stop", "burn treat").
    const content = stems.filter((s) => !FOREIGN_FUNCTION_WORDS.has(s.stem) && !ACTION_WORDS.has(s.stem));
    const weight = new Map(content.map((s) => [s.stem, s.idf]));
    const total = content.reduce((n, s) => n + s.idf, 0) || 1;
    const sources: PackSource[] = [
      ...(TRAVEL_INTENT.test(query) ? ["enwikivoyage", "enwiki"] as const : ["enwiki", "enwikivoyage"] as const),
      ...this.topicSources,
    ];
    // Every title probe and stem lookup below, fetched up front in a few queries (the loop then reads the caches).
    const cands = titleCandidates(query);
    await this.prefetchTitles(
      cands.flatMap((c) => (singularTitle(c) ? [c, singularTitle(c)!] : [c])),
      [...sources, "enwikivoyage"]
    );
    await this.stemsMany(cands);
    const found: Array<{ id: number; share: number }> = [];
    const used: string[] = [];
    // A destination only counts in a travel question (#34: "When did Darwin publish…" -> Darwin, Australia), and
    // the opening question word is never a name ("Como tratar uma queimadura?" -> Como, Italy).
    const travel = isTravelQuestion(query);
    const opening = (query.match(/[\p{L}\p{N}]+/u)?.[0] ?? "").toLowerCase();
    // Capitalized multi-word names that resolved to nothing ("Charles Darwin" in a Wikivoyage-only pack):
    // their inner words are part of a person's or thing's name, never a destination.
    const unresolvedNames: string[][] = [];
    // A travel question's destination goes first even though its name is common across the guides (low idf):
    // "plug type in Brazil", "ride-hailing in Bangkok". One per question, chosen by its role (destinationOf).
    const destination = travel ? await this.destinationOf(query, opening) : null;
    for (const cand of cands) {
      if (used.length >= max) break;
      const lower = cand.toLowerCase();
      if (used.some((u) => u.includes(lower))) continue; // inside a longer title already found
      const single = !cand.includes(" ");
      // The question's opening word is capitalized because it opens the sentence, not because it's a name:
      // "Como funciona a fotossíntese?" never names Como (Lombardy), in any pack.
      if (single && lower === opening && QUESTION_WORDS.has(lower)) continue;
      // A lone word only counts when it's capitalized in the question, rare in the index, or not in the index at all
      // (then only an exact title or alias can match it: "queimadura" -> Burn through its Portuguese alias).
      if (single && !/^\p{Lu}/u.test(cand) && !(await this.isRare(lower, rare)) && (await this.stems(lower)).length) continue;
      const ids: Array<{ id: number; primary: boolean }> = [];
      // A word of a longer capitalized name that resolved to nothing is part of that name ("Darwin" in "Charles
      // Darwin", "Jordan" in "Michael Jordan"): never an article of its own, destination or not.
      if (single && unresolvedNames.some((words) => words.includes(lower))) continue;
      for (const source of sources) {
        const id =
          (await this.resolveTitle(cand, { fuzzy: false, source })) ??
          (singularTitle(cand) ? await this.resolveTitle(singularTitle(cand)!, { fuzzy: false, source }) : null);
        // A disambiguation page ("Georgia" -> "Georgia (disambiguation)") is a list of links, never the subject.
        if (id !== null && (await this.isDisambiguationPage(id))) continue;
        if (id !== null && !found.some((f) => f.id === id)) ids.push({ id, primary: this.topicSources.includes(source) });
      }
      if (!ids.length) {
        const words = lower.split(/\s+/);
        if (words.length > 1 && cand.split(/\s+/).every((w) => /^\p{Lu}/u.test(w))) unresolvedNames.push(words);
        continue;
      }
      const own = await this.stems(cand);
      const words = new Set((lower.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOPWORDS.has(w)));
      // A name with a word the index doesn't know ("ERC20", "sangramento nasal") can only have matched an exact
      // title or alias: it's the subject, whatever else the question says.
      const share = own.length < words.size ? 1 : own.reduce((n, s) => n + (weight.get(s.stem) ?? 0), 0) / total;
      // So is an exact title or alias of a primary source in a topic pack ("ERC-20", "BIP 32"), however common its words are there.
      for (const { id, primary } of ids) found.push({ id, share: primary ? 1 : share });
      used.push(lower);
    }
    if (destination) {
      const at = found.findIndex((f) => f.id === destination);
      if (at >= 0) found.splice(at, 1);
      found.unshift({ id: destination, share: 1 });
    }
    return found;
  }

  /**
   * The destination of a travel question: the first place it names, in reading order, that is a Wikivoyage
   * guide in the destination role, right after a place cue (PLACE_CUE: never the opening word). Not where the traveller comes from ("a visa for Japan if I live in the United
   * States", "to Kyoto from Tokyo Station"), not a region qualifying the place before it ("Victoria, British
   * Columbia", tried first as the guide "Victoria (British Columbia)"), not a word of a longer name that isn't
   * a guide ("Charles Darwin"), not the opening question word, never a disambiguation page.
   */
  private async destinationOf(query: string, opening: string): Promise<number | null> {
    const at = (c: string) => {
      const m = new RegExp(`(^|[^\\p{L}\\p{N}])${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").exec(query);
      return m ? m.index + m[1].length : -1;
    };
    const cands = titleCandidates(query)
      .filter((c) => /^\p{Lu}/u.test(c))
      .map((c) => ({ c, at: at(c) }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => a.at - b.at || b.c.length - a.c.length);
    const unresolved: Array<[number, number]> = [];
    for (const { c, at: pos } of cands) {
      const end = pos + c.length;
      if (unresolved.some(([s, e]) => pos >= s && end <= e)) continue;
      const single = !c.includes(" ");
      const lower = c.toLowerCase();
      if (single && lower === opening && QUESTION_WORDS.has(lower)) continue;
      const before = query.slice(0, pos);
      if (ORIGIN_CUE.test(before) || !PLACE_CUE.test(before)) continue;
      if (/\p{Lu}[\p{L}\p{N}.'’-]*,\s*$/u.test(before)) continue;
      const region = query.slice(end).match(/^,\s*(\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){0,3})/u)?.[1];
      const guide = { fuzzy: false, source: "enwikivoyage" as const };
      const id = (region ? await this.resolveTitle(`${c} (${region})`, guide) : null) ?? (await this.resolveTitle(c, guide));
      if (id === null) {
        if (!single && c.split(/\s+/).every((w) => /^\p{Lu}/u.test(w))) unresolved.push([pos, end]);
        continue;
      }
      if (await this.isDisambiguationPage(id)) continue;
      return id;
    }
    return null;
  }

  private async isRare(word: string, rare: Set<string>): Promise<boolean> {
    const [s] = await this.stems(word);
    return !!s && rare.has(s.stem);
  }

  /**
   * Passages for a question: articles it names (and `titles`) first, their
   * lead and best sections round-robin so each side of a comparison shows up,
   * then BM25 hits that cover at least half of the topic's terms.
   */
  async search(query: string, opts: PackSearchOptions = {}): Promise<PackHit[]> {
    return (await this.searchDetailed(query, opts)).hits;
  }

  /** search(), plus the question's stems (for scoring sentences with the same term weights). */
  async searchDetailed(query: string, opts: PackSearchOptions = {}): Promise<{ hits: PackHit[]; stems: Stem[] }> {
    this.clearPrefetch();
    try {
      return await this.searchBatched(query, opts);
    } finally {
      this.clearPrefetch();
    }
  }

  private async searchBatched(query: string, opts: PackSearchOptions): Promise<{ hits: PackHit[]; stems: Stem[] }> {
    const { k = 6, titles = [], expand, minHits = 2, queryVec } = opts;
    // The question's stems and every title n-gram's, in one tokenizer pass and one df query (titlesInQuestion reads them).
    const stems = (await this.stemsMany([query, ...titleCandidates(query)]))[0];
    // Only a name that carries enough of the question goes first; side mentions compete in BM25.
    const ids = (await this.titlesInQuestion(query, stems)).filter((t) => t.share >= this.tuning.namedMinShare).map((t) => t.id);
    for (const t of titles) {
      const id = await this.resolveTitle(t);
      if (id !== null && !ids.includes(id)) ids.push(id);
    }
    const action = opts.action ?? ACTION_INTENT.test(query);
    let lay = 0;
    await this.prefetchArticles(ids);
    let hits = await this.titleHits(ids, stems, 5, action, opts.explain ?? EXPLAIN_INTENT.test(query));
    const limit = Math.max(k, ids.length * 2);
    const topic = titles.length ? await this.stems(titles.join(" ")) : stems;
    const seen = new Set(hits.map((h) => h.chunkId));
    let keyword: Candidate[] | null = null;
    if (hits.length < limit) {
      keyword = await this.bm25Candidates(stems);
      await this.prefetchArticles(keyword.map((c) => c.articleId));
      const sem = queryVec ? await this.leadSimilarity(keyword.map((c) => c.articleId), queryVec) : null;
      const w = this.tuning.semanticWeight;
      if (sem && sem.size && w > 0 && keyword.length) {
        // Only the most-read articles have embeddings: one without gets the candidates' median
        // similarity, so a missing vector neither sinks a long-tail article nor lifts it.
        const known = [...sem.values()].sort((a, b) => a - b);
        const median = known[Math.floor(known.length / 2)];
        const max = Math.max(...keyword.map((c) => c.score), 1e-9);
        const blended = (c: Candidate) => (1 - w) * (c.score / max) + w * (sem.get(c.articleId) ?? median);
        keyword = [...keyword].sort((a, b) => blended(b) - blended(a));
      }
      // Text is read only for candidates in rank order, until the result is full.
      for (const c of keyword) {
        if (hits.length >= limit) break;
        if (seen.has(c.chunkId)) continue;
        const h = await this.materialize(c);
        const relevant =
          coverage(`${h.title} ${h.text}`, topic.length ? topic : stems) >= 0.5 || (sem?.get(c.articleId) ?? 0) >= SEMANTIC_KEEP;
        // A what-to-do question: at most three passages per article, so a lay manual's steps (Wikibooks First Aid)
        // get a place next to the clinical article's sections.
        const perArticle = hits.filter((x) => x.articleId === c.articleId).length;
        if (action && perArticle >= 3) continue;
        if (relevant && !hits.some((x) => nearDuplicate(x.text, h.text))) {
          // What-to-do question, passage from another section: the same article's action section instead, if it has one.
          // Up to three of them: a section's first chunk is often context ("Earthquakes are unpredictable…") and the
          // steps ("Drop, Cover and Hold") sit in the next one or in a subsection.
          if (action) {
            const acts = (await this.articlePassages(c.articleId, stems, 3, true)).filter((p) => p.action && !seen.has(p.chunkId));
            // Swapped unless this passage already is the article's best what-to-do section: a subsection the keywords
            // found ("Treatment > Nasal packing") brings its article's main one ("Treatment") first.
            if (acts.length && acts[0].chunkId !== h.chunkId) {
              for (const act of acts.slice(0, 3 - perArticle)) {
                hits.push({ ...act, via: "bm25", score: h.score });
                seen.add(act.chunkId);
              }
              continue;
            }
          }
          hits.push(h);
          seen.add(c.chunkId);
        }
      }
    }
    if (action) {
      // The keyword candidates, also when the named articles filled the passages and the keyword search didn't run.
      const pool = keyword ?? (await this.bm25Candidates(stems));
      if (!keyword) await this.prefetchArticles(pool.map((c) => c.articleId));
      // A what-to-do question: official guidance (a government page's steps: Ready.gov "Protect Yourself During
      // Earthquakes") ranks above other sources' sections on the same topic, so it's among the first passages even
      // when other articles repeat the question's words more. Its best what-to-do sections go right after the first hit.
      if (action && !hits.some((x) => x.source === "usgov")) {
        for (const c of pool) {
          if (seen.has(c.chunkId)) continue;
          const h = await this.materialize(c);
          if (h.source !== "usgov" || coverage(`${h.title} ${h.text}`, topic.length ? topic : stems) < 0.5) continue;
          const acts = (await this.articlePassages(c.articleId, stems, 3, true)).filter((p) => p.action && !seen.has(p.chunkId)).slice(0, 2);
          if (!acts.length) continue;
          hits.splice(Math.min(1, hits.length), 0, ...acts.map((p) => ({ ...p, via: "bm25" as const })));
          for (const p of acts) seen.add(p.chunkId);
          lay += acts.length;
          break;
        }
      }
      // A what-to-do question answered only by clinical articles: add up to two lay sources from further down the
      // keyword list (a first-aid manual, a government page, a travel guide's "Stay safe"), past the usual limit.
      if (action && !hits.some((x) => LAY_SOURCES.has(x.source))) {
        for (const c of pool) {
          if (lay >= 2) break;
          if (seen.has(c.chunkId)) continue;
          const h = await this.materialize(c);
          if (!LAY_SOURCES.has(h.source) || coverage(`${h.title} ${h.text}`, topic.length ? topic : stems) < 0.5) continue;
          if (hits.some((x) => nearDuplicate(x.text, h.text))) continue;
          hits.push(h);
          seen.add(c.chunkId);
          lay++;
        }
      }
    }
    if (hits.length < minHits && expand) {
      const extra = (await expand(query)).filter((t) => t.trim());
      if (extra.length) {
        const more = await this.search(`${query} ${extra.join(" ")}`, { k, titles: [...titles, ...extra] });
        const seen = new Set(hits.map((h) => h.chunkId));
        hits = [...hits, ...more.filter((h) => !seen.has(h.chunkId))];
      }
    }
    return { hits: hits.slice(0, limit + lay), stems };
  }

  private async titleHits(ids: number[], stems: Stem[], ranks = 5, action = false, explain = false): Promise<PackHit[]> {
    const perTitle: PackHit[][] = [];
    for (const id of ids) perTitle.push(await this.articlePassages(id, stems, 2, action, !action && explain));
    const hits: PackHit[] = [];
    const seen = new Set<number>();
    const add = (h: PackHit) => {
      if (!seen.has(h.chunkId)) (seen.add(h.chunkId), hits.push(h));
    };
    perTitle[0]?.slice(0, 2).forEach(add);
    for (let r = 0; r < ranks; r++) for (const p of perTitle) if (p[r]) add(p[r]);
    return hits;
  }

  /** Cosine similarity of each article's lead embedding to the question (articles without one are left out). */
  async leadSimilarity(ids: number[], queryVec: Float32Array): Promise<Map<number, number>> {
    const vecs = await this.leadVectors([...new Set(ids)]);
    return new Map([...vecs].map(([id, v]) => [id, cosineSimilarityInt8(queryVec, v)]));
  }

  /** int8 lead embeddings for these articles (only when the pack has them). */
  async leadVectors(ids: number[]): Promise<Map<number, Uint8Array>> {
    const out = new Map<number, Uint8Array>();
    if (!ids.length) return out;
    const rows = await this.db
      .getAllAsync<{ article_id: number; vec: Uint8Array }>(
        `SELECT article_id, vec FROM lead_vecs WHERE article_id IN (${ids.map(() => "?").join(",")})`,
        ids
      )
      .catch(() => []);
    for (const r of rows) out.set(r.article_id, new Uint8Array(r.vec));
    return out;
  }
}
