/**
 * CRYPTOTRUTH rule (A), NOREC (cut 6 dev; coordinator CUT5-LOSS-REFRESH §3, criterion CRYPTOTRUTH-criterion.md).
 * The 4B answers a question about a name its passages never mention ("What is d/acc?", "Privacy Pools vs Tornado
 * Cash") with "d/acc is not a recognized term, may be a typo": a confident false denial of something that exists, in
 * the offline library's name. The library only knows that it has no passage on it. A pure check of question, answer and
 * the kept passages' text; English only; the engine runs it on a model's final answer, never health or cards.
 *
 * Fires when (1) a sentence of the answer asserts, in the closed phrase list below, that something is not recognized /
 * known / documented / defined, or may be a typo; (2) it names an entity the question names; and (3) no kept passage
 * (title or full body) mentions that entity. Then that assertion becomes the fixed line
 *   "I couldn't find <entity> in the offline library, so I can't say what it is."
 * and the rest of the answer survives only as sentences that carry a citation [n] (the engine has already checked each
 * [n] against its passage), else the line stands alone. No prompt text and no content beyond the one fixed line.
 * Anything else: null, nothing changes.
 */

/** The closed phrase list (an assertion that the thing is not recognized / not documented / may be a typo). */
export const NOREC_PHRASES: RegExp[] = [
  /(?:\b(?:is|are|was|were|seems?|appears?)(?:\s+to\s+be)?\s+not|\b(?:isn['’]t|aren['’]t))\s+(?:an?\s+|the\s+)?(?:widely\s+|commonly\s+|well[- ]|generally\s+|currently\s+)?(?:recogni[sz]ed|known|established|standard|standardi[sz]ed|documented|defined)\b/i,
  /\bnot\s+(?:an?\s+)?(?:widely\s+|commonly\s+|well[- ]|generally\s+)?(?:recogni[sz]ed|known|established|documented)\s+(?:term|concept|standard|protocol|service|project|name|acronym|abbreviation|entity|tool)\b/i,
  /\b(?:may|might|could)\s+(?:be|have\s+been)\s+(?:an?\s+)?(?:typo|misspelling|mistyped|misspelled|abbreviation)\b/i,
  /\b(?:is|are)\s+(?:possibly|probably|likely)\s+(?:an?\s+)?(?:typo|misspelling)\b/i,
  /\bno\s+(?:clear|widely\s+accepted|widely\s+known|widely\s+recogni[sz]ed|established|standard|verified|public(?:ly\s+available)?)\s+(?:definition|information|documentation|record)\b/i,
  /\bno\s+(?:clear\s+)?definition\s+(?:exists|is\s+available|is\s+known)\b/i,
];

const QUESTION_STOP = new Set(
  "what who whom whose which where when why how is are was were do does did can could would should will explain describe tell define compare summarize summarise give list show the a an and or of in on for to from with about between difference i my me we you it its this that these those please also then".split(" ")
);

/** Names a question uses for the thing it asks about: quoted spans, slashed/dashed/digit tokens, runs of capitalized words. */
export function questionEntities(query: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    const t = s.trim().replace(/^[\s"'“”‘’(]+|[\s"'“”‘’).,;:?!]+$/g, "");
    if (t.length >= 2 && t.length <= 60 && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  };
  for (const m of query.matchAll(/["“]([^"”]{2,60})["”]/g)) add(m[1]);
  for (const m of query.matchAll(/(?<![\p{L}\d])[\p{L}\d]+(?:[\/_.-][\p{L}\d]+)+(?![\p{L}\d])/gu)) {
    // A token with a slash, a digit or a capital ("d/acc", "ML-KEM", "EIP-99999"), not a plain hyphenated word.
    if (/[\/\d]|[A-Z]/.test(m[0])) add(m[0]);
  }
  for (const m of query.matchAll(/(?<![\p{L}\d])\p{Lu}[\p{L}\d]*(?:\s+\p{Lu}[\p{L}\d]*)*(?![\p{L}\d])/gu)) {
    const words = m[0].split(/\s+/);
    while (words.length && QUESTION_STOP.has(words[0].toLowerCase())) words.shift();
    if (words.length) add(words.join(" "));
  }
  // "EIP" of "EIP-99999" is part of that name, not a second one.
  return out.filter((e) => !out.some((o) => o !== e && o.toLowerCase().includes(e.toLowerCase())));
}

/** An assertion whose subject is a pronoun or "the term": it is about the question's own entity. */
const PRONOUN_SUBJECT = /^\s*(?:it|this|that|they|the\s+(?:term|name|acronym|phrase|concept|protocol|project))\b/i;

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()} `;

/** Whether any passage's title or text mentions the entity (case and punctuation ignored, whole words). */
export function passagesMention(entity: string, passages: Array<{ title: string; body: string }>): boolean {
  const e = norm(entity);
  if (e.trim().length < 2) return true;
  return passages.some((p) => norm(`${p.title} ${p.body}`).includes(e));
}

/** The fixed honest line. */
export function norecLine(entity: string): string {
  return `I couldn't find ${entity} in the offline library, so I can't say what it is.`;
}

/** Sentences of an answer with their trailing whitespace, so what stays is rebuilt byte for byte. */
function segments(text: string): string[] {
  return text.match(/[^\n]*?(?:[.!?]+["')\]]*(?:\s+|$)|\n+|$)/g)?.filter((s) => s.length > 0) ?? [text];
}

export interface NorecResult {
  entity: string;
  text: string;
  removed: number;
}

export function norecGuard(query: string, answer: string, passages: Array<{ title: string; body: string }>): NorecResult | null {
  const segs = segments(answer);
  const asserting = segs.map((s) => NOREC_PHRASES.some((re) => re.test(s)));
  if (!asserting.some(Boolean)) return null;
  const unmentioned = questionEntities(query).filter((e) => !passagesMention(e, passages));
  if (!unmentioned.length) return null;
  const lower = (s: string) => norm(s);
  // The entity the assertion names; with a pronoun ("It is not widely documented") the question's only unmentioned one.
  let entity: string | undefined;
  for (let i = 0; i < segs.length && !entity; i++) {
    if (!asserting[i]) continue;
    entity = unmentioned.find((e) => lower(segs[i]).includes(norm(e)));
  }
  if (!entity && unmentioned.length === 1 && segs.some((s, i) => asserting[i] && PRONOUN_SUBJECT.test(s))) entity = unmentioned[0];
  if (!entity) return null;
  // The rest survives only where a passage supports it: a sentence with a citation that stayed after the [n] checks.
  const kept = segs.filter((s, i) => !asserting[i] && /\[\d+\]/.test(s) && s.trim() !== "").map((s) => s.trim());
  const text = [norecLine(entity), ...kept].join("\n\n");
  return { entity, text, removed: asserting.filter(Boolean).length };
}

// ---------------------------------------------------------------------------------------------------------------
// CRYPTOTRUTH rule (B), EIPABS: "What is EIP-4444?" is answered with the EIP's own card, the 4B bypassed.
// ---------------------------------------------------------------------------------------------------------------

/** The question needs more than what the EIP's summary says: a calculation on its numbers, or another field of it. */
const EIP_CARD_CUES =
  /\b(?:calculat\w*|comput\w*|convert\w*|how\s+(?:much|many)|sum|total|multipl\w*|divid\w*|subtract\w*|percent\w*|ratio|average|minimum|maximum|who|whom|author\w*|when|date|year|implement\w*|code|deploy\w*|tutorial|step[- ]by[- ]step|how\s+(?:do|can|to|should)\s+i)\b/i;
const EIP_ID = /\b(EIP|ERC|BIP|RFC)[-\s]?(\d{1,5})\b/gi;

/** The one EIP/ERC a question names ("EIP-4444"), or null: none, several, a BIP/RFC, a calculation cue or a digit besides the number. */
export function eipCardTarget(query: string): string | null {
  const ids = [...new Set([...query.matchAll(EIP_ID)].map((m) => `${m[1].toUpperCase()}-${m[2]}`))];
  if (ids.length !== 1 || !/^(?:EIP|ERC)-/.test(ids[0])) return null;
  if (EIP_CARD_CUES.test(query)) return null;
  if (/\d/.test(query.replace(EIP_ID, " "))) return null;
  return ids[0];
}

export interface EipCard {
  text: string;
  /** The chunk the card's sentences come from: it is source [1]. */
  source: { chunkId: string };
}

const SOURCE_PREFIX = /^Ethereum EIPs\/ERCs:\s*/;
const titleId = (title: string) => title.match(/^(?:Ethereum EIPs\/ERCs:\s*)?((?:EIP|ERC)-\d{1,5})\b/)?.[1];

/** Whole sentences of the first paragraph, as written: at most 3 and 480 characters, never a code line, a list or a table row. */
function leadSentences(text: string): string {
  const para = text.split(/\n\s*\n/)[0].split("\n").filter((l) => !/^\s*(?:[-*|]|\d+[.)]\s|```)/.test(l)).join(" ").replace(/\s+/g, " ").trim();
  const sentences = para.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const ok = sentences.filter((s) => !/`[^`]*(?:0x|\|\|)[^`]*`/.test(s) && s.length <= 300);
  let out = "";
  for (const s of ok.slice(0, 3)) {
    if ((out + " " + s).trim().length > 480) break;
    out = (out + " " + s).trim();
  }
  return out;
}

/**
 * The card for `id` from the retrieved chunks of that EIP's page: its title, its status (the page's header chunk) and its
 * abstract sentences verbatim ("Abstract: …" chunk), or, when the abstract is code or was not retrieved, the one-line
 * description the page opens with. Null when the page's header is not among the chunks (no status, nothing to cite).
 */
export function eipCard(id: string, chunks: Array<{ chunkId: string; title: string; body: string }>): EipCard | null {
  const own = chunks.filter((c) => titleId(c.title) === id);
  const header = own.find((c) => /\bStatus:\s*\S/.test(c.body) && /\bType:\s*\S/.test(c.body));
  if (!header) return null;
  const status = header.body.match(/\bStatus:\s*([^\n]+?)\s*(?:\n|\s+Type:|$)/)?.[1]?.trim();
  if (!status) return null;
  const title = header.title.replace(SOURCE_PREFIX, "");
  const abs = own.find((c) => /^Abstract\s*:/i.test(c.body));
  let sentences = abs ? leadSentences(abs.body.replace(/^Abstract\s*:\s*/i, "")) : "";
  let from = abs;
  if (!sentences) {
    sentences = header.body.slice(0, header.body.search(/\bStatus:\s*\S/)).trim().replace(/\s+/g, " ");
    from = header;
  }
  if (!sentences || !from) return null;
  return { text: `${title}\nStatus: ${status}\n\n${sentences} [1]`, source: { chunkId: from.chunkId } };
}
