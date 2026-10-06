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
