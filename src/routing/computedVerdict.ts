/**
 * CV, the computed verdict (cut 3 dev, coordinator CV-criterion). English only.
 *
 * The 4B contradicts its own facts in about 1 of 7 comparison, threshold and "is it the largest" answers, and regex repair of
 * free text stopped at 1 of 17 (VG line closed). So for a question whose verdict is arithmetic on a few numbers, the model
 * is asked for the numbers only, in a strict line format, and the engine computes the verdict:
 *
 *   router        compare (two entities, one quantity) | threshold (a number or a year) | superlative (is X the largest ...)
 *   facts call    one short model call: "<number> | <unit> | <year>" per item (llama.rn's completion takes a grammar, but
 *                 GenerateOptions doesn't pass one yet, so the format is strict and the parser is lenient)
 *   verdict       deterministic, with unit normalisation (verdictUnits.ts); any parse failure, unknown unit, unit family
 *                 mismatch, tie or missing item abstains (null) and the normal path answers
 *   render        verdict line, "Facts:" block, and at most two model sentences that may only use the facts' numbers
 *
 * Never on health, danger, card, calculator, venue or country-facts questions (the router vetoes their words, and answer.ts
 * only calls this after those paths). The distance and the literal-figure comparisons need no model at all.
 */
import { lookupCity, greatCircleKm } from "./travelDistance";
import { comparableValues, plausibleFact } from "./factSanity";
import { type Dim, type Figure, type Unit, FIGURE_RE, formatFigure, fromBase, parseFigure, parseNumber, parseUnit, parseYear, toBase } from "./verdictUnits";

export type QId =
  | "height" | "length" | "depth" | "diameter" | "area" | "size" | "population" | "mass" | "density" | "speed"
  | "temperature" | "gdp" | "gdp_pc" | "year" | "distance_earth" | "volume" | "abundance" | "count";

interface QDef {
  /** What the facts call asks for. */
  label: string;
  /** Unit the model is asked to answer in. */
  hint: string;
  /** Unit families a figure may come back in. */
  dims: Dim[];
  /** Comparative phrases: [true form, negated form] for the larger and the smaller one. */
  max: [string, string];
  min: [string, string];
}

const QDEFS: Record<QId, QDef> = {
  height: { label: "height (for a mountain: elevation above sea level)", hint: "m", dims: ["length"], max: ["is taller than", "is not taller than"], min: ["is shorter than", "is not shorter than"] },
  length: { label: "length", hint: "km", dims: ["length"], max: ["is longer than", "is not longer than"], min: ["is shorter than", "is not shorter than"] },
  depth: { label: "maximum depth", hint: "m", dims: ["length"], max: ["is deeper than", "is not deeper than"], min: ["is shallower than", "is not shallower than"] },
  diameter: { label: "diameter", hint: "km", dims: ["length"], max: ["is wider than", "is not wider than"], min: ["is narrower than", "is not narrower than"] },
  area: { label: "total area", hint: "km²", dims: ["area"], max: ["is larger in area than", "is not larger in area than"], min: ["is smaller in area than", "is not smaller in area than"] },
  size: { label: "size (for a country, state, region or lake: its area in km²; for a planet or moon: its diameter in km; for an animal: its typical adult mass in kg)", hint: "km², km or kg", dims: ["area", "length", "mass"], max: ["is bigger than", "is not bigger than"], min: ["is smaller than", "is not smaller than"] },
  population: { label: "population", hint: "people", dims: ["people"], max: ["has more people than", "does not have more people than"], min: ["has fewer people than", "does not have fewer people than"] },
  mass: { label: "mass", hint: "kg", dims: ["mass"], max: ["is more massive than", "is not more massive than"], min: ["is less massive than", "is not less massive than"] },
  density: { label: "average density", hint: "g/cm³", dims: ["density"], max: ["is denser than", "is not denser than"], min: ["is less dense than", "is not less dense than"] },
  speed: { label: "speed (top speed for an animal or a vehicle)", hint: "km/h", dims: ["speed"], max: ["is faster than", "is not faster than"], min: ["is slower than", "is not slower than"] },
  temperature: { label: "temperature", hint: "°C", dims: ["temperature"], max: ["is hotter than", "is not hotter than"], min: ["is colder than", "is not colder than"] },
  gdp: { label: "nominal GDP in US dollars", hint: "USD", dims: ["money"], max: ["has a larger economy than", "does not have a larger economy than"], min: ["has a smaller economy than", "does not have a smaller economy than"] },
  gdp_pc: { label: "nominal GDP per capita in US dollars", hint: "USD", dims: ["money"], max: ["has a higher GDP per capita than", "does not have a higher GDP per capita than"], min: ["has a lower GDP per capita than", "does not have a lower GDP per capita than"] },
  year: { label: "year", hint: "year", dims: [], max: ["is younger than", "is not younger than"], min: ["is older than", "is not older than"] },
  distance_earth: { label: "closest distance to Earth", hint: "km", dims: ["length"], max: ["gets farther from Earth than", "does not get farther from Earth than"], min: ["gets closer to Earth than", "does not get closer to Earth than"] },
  volume: { label: "volume of water", hint: "km³", dims: ["volume"], max: ["holds more water than", "does not hold more water than"], min: ["holds less water than", "does not hold less water than"] },
  abundance: { label: "share of the whole (percent)", hint: "%", dims: ["percent"], max: ["is more common than", "is not more common than"], min: ["is less common than", "is not less common than"] },
  count: { label: "number", hint: "count", dims: ["count"], max: ["has more than", "does not have more than"], min: ["has fewer than", "does not have fewer than"] },
};

export interface Ent {
  name: string;
  /** A figure the question itself gives for this entity ("Mont Whitney (14,505 ft)"): not asked of the model. */
  given?: Figure;
}

export type VerdictPlan =
  | { kind: "literal"; a: Figure; b: Figure; q: "temperature" | QId; dir: "max" | "min"; aName: string; bName: string; yesno: true }
  | { kind: "distance"; from: string; a: string; b: string; km: [number, number]; dir: "max" | "min" }
  | { kind: "compare"; q: QId; a: Ent; b: Ent; dir: "max" | "min"; form: "which" | "yesno"; factor?: number; factorWord?: string; ask: "older" | "before" | "plain"; events?: boolean; label?: string; showUnit?: string }
  | { kind: "threshold"; q: QId; item: string; subject: string; op: "gt" | "lt"; opText: string; verb: "be" | "have" | string; limit: Figure; label?: string }
  | { kind: "year"; subject: string; op: "before" | "after"; year: number; yearText: string }
  | { kind: "superlative"; q: QId; subject: string; dir: "max" | "min"; category: string; scope: string; sup: string; by: string };

export interface ComputedVerdict {
  kind: VerdictPlan["kind"];
  /** The full rendered answer (verdict line, Facts block, optional model sentences). */
  text: string;
  /** Just the verdict line, for scoring. */
  verdict: string;
  yes: boolean | null;
  winner: string | null;
  /** The facts lines (without the "- " bullets), for the CVH hint. */
  facts: string[];
}

/* ───────────────────────────── router ───────────────────────────── */

/** Words of the paths CV never takes: health and danger, cards, calculators, venues, country facts, money advice, opinion. */
const VETO = new RegExp(
  String.raw`\b(?:symptoms?|dos(?:e|age)|overdos\w*|poison\w*|toxic|medic\w*|drugs?|pills?|safe(?:ly)?|pregnan\w*|allerg\w*|infect\w*|disease|cancer|injur\w*|bleed\w*|burns?|burnt|bites?|bitten|stings?|stung|snakes?|emergenc\w*|danger\w*|lethal|fatal|deadly|cook\w*|bake|recipes?|rash|fever|pain|hurts?|sick|ill|diet|calories|vitamins?|dying|suicid\w*|panic|choking|drown\w*|heart attack|stroke|` +
    String.raw`restaurants?|cafes?|caf[eé]s?|bars?|hotels?|hostels?|near me|nearby|open now|where to (?:eat|stay|go)|menu|` +
    String.raw`convert|conversion|exchange rate|currency|mpg|battery|tip|plug|voltage|time zone|calling code|emergency number|capital of|` +
    String.raw`stocks?|invest\w*|crypto\w*|bitcoin|ethereum|eth|buy|sell|price of|` +
    String.raw`should|better|best|worth|recommend\w*|prefer|safer|healthier|cheaper|easier|worse|good|bad|my|mine|i|me|you|your)\b`,
  "i"
);

const MIN_WORDS = /\b(?:shorter|smaller|lighter|slower|colder|cooler|fewer|less|lower|closer|younger|smallest|shortest|lowest|coldest|slowest|youngest|lightest)\b/i;

interface QHit {
  q: QId;
  dir: "max" | "min";
  ask: "older" | "before" | "plain";
}

/** The quantity a comparative phrase asks about, and which end of it wins. Null when no known quantity matches. */
function inferQuantity(text: string): QHit | null {
  const t = text.toLowerCase();
  const dir: "max" | "min" = MIN_WORDS.test(t) ? "min" : "max";
  const hit = (q: QId, d = dir, ask: QHit["ask"] = "plain"): QHit => ({ q, dir: d, ask });
  if (/\bper capita\b/.test(t)) return hit("gdp_pc");
  if (/\b(?:gdp|econom(?:y|ies)|richer)\b/.test(t)) return hit("gdp");
  if (/\b(?:denser|density|dense)\b/.test(t)) return hit("density");
  if (/\b(?:population|populous|people|residents|inhabitants|citizens)\b/.test(t)) return hit("population");
  if (/\b(?:older|oldest)\b/.test(t)) return hit("year", "min", "older");
  if (/\b(?:younger|youngest|newer|more recent)\b/.test(t)) return hit("year", "max", "older");
  if (/\b(?:came first|first|earlier|before|founded first)\b/.test(t)) return hit("year", "min", "before");
  if (/\b(?:came later|later|after|came after)\b/.test(t)) return hit("year", "max", "before");
  if (/\b(?:mass|massive|heavier|heavier|heaviest|weigh\w*)\b/.test(t)) return hit("mass");
  if (/\b(?:speed|faster|slower|fastest|runs faster|top speed)\b/.test(t)) return hit("speed");
  if (/\b(?:hotter|colder|warmer|cooler|temperature|hottest|coldest)\b/.test(t)) return hit("temperature");
  if (/\b(?:closer to earth|gets closer)\b/.test(t)) return hit("distance_earth");
  if (/\b(?:diameter|wider|width|across)\b/.test(t)) return hit("diameter");
  if (/\b(?:deeper|depth|deepest)\b/.test(t)) return hit("depth");
  if (/\b(?:taller|height|tall|higher|highest|elevation|summit|altitude|tallest)\b/.test(t)) return hit("height", "max");
  if (/\b(?:longer|length|long|longest|shorter|shortest)\b/.test(t)) return hit("length");
  if (/\b(?:area|square|sq|land|covers more)\b/.test(t)) return hit("area");
  if (/\b(?:bigger|larger|smaller|biggest|largest|smallest|big|large)\b/.test(t)) return hit("size");
  return null;
}

const SMALL = new Set(["of", "the", "and", "in", "on", "de", "la", "da"]);
const ACRONYM: Record<string, string> = { uk: "UK", us: "US", usa: "USA", uae: "UAE", eu: "EU", drc: "DRC", un: "UN", dc: "DC" };

/** An entity as the question writes it, tidied: no articles' trailing junk, and title-cased when the question had no capitals. */
function tidy(raw: string, lowerCaseQuestion: boolean): string {
  let s = raw
    .trim()
    .replace(/^[\s,:;-]+|[\s,:;.!?-]+$/g, "")
    .replace(/\s+(?:as a whole|itself|overall|in total)$/i, "")
    .replace(/\s+/g, " ");
  if (lowerCaseQuestion) {
    s = s
      .split(" ")
      .map((w, i) => (ACRONYM[w] ? ACRONYM[w] : SMALL.has(w) && i > 0 ? w : w.replace(/^(\(?)([a-z])/, (_m, p: string, c: string) => p + c.toUpperCase())))
      .join(" ");
  }
  return s;
}

/** "(14,505 ft)" after a name → the figure and the bare name. */
function withGiven(raw: string): { name: string; given?: Figure } {
  const m = raw.match(/^(.*?)\s*\(\s*([^()]+?)\s*\)\s*$/);
  if (m) {
    const fig = parseFigure(m[2]);
    if (fig) return { name: m[1], given: fig };
  }
  return { name: raw };
}

const AUX = "(?:is|are|was|were|does|do|did|has|have|had)";
const COMP_TOKEN =
  /\b(?:(?:a\s+)?(?:much\s+|far\s+)?(?:bigger|larger|smaller|taller|shorter|longer|higher|lower|deeper|wider|denser|faster|slower|heavier|lighter|hotter|colder|warmer|cooler|older|younger|further|farther|closer|greater)|(?:a\s+)?(?:more|less|fewer)(?:\s+\w+)?|(?:a\s+)?(?:bigger|larger|higher|lower|smaller)\s+\w+|more\s+massive)\b/i;

/** Splits "Is the Eiffel Tower taller" / "Does Washington DC have more people" into the subject and the comparative phrase. */
function splitSubjectComp(left: string): { subject: string; comp: string } | null {
  const l = left.trim().replace(new RegExp(`^${AUX}\\s+`, "i"), "");
  const m = COMP_TOKEN.exec(l);
  if (!m || m.index === 0) return null;
  const subject = l.slice(0, m.index).trim().replace(/\s+(?:have|has|had|do|does|is|are|was|were)$/i, "").trim();
  if (!subject) return null;
  return { subject, comp: l.slice(m.index) };
}

/** The first top-level " or " / " vs " in a string (not inside parentheses). */
function splitOr(s: string): [string, string] | null {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const m = /^\s+(?:or|vs\.?|versus)\s+/i.exec(s.slice(i));
      if (m && i > 0) return [s.slice(0, i), s.slice(i + m[0].length)];
    }
  }
  return null;
}

const REVERSE_TAIL = /\s*,?\s*(?:or\s+is\s+it|or\s+are\s+they|or\s+does\s+it|or\s+the)\s+(?:the\s+)?(?:reverse|other way around|opposite|other way)\b.*$/i;
const QUAL_TAIL = /\s+(?:in|by)\s+((?:total\s+|land\s+)?(?:area|population|size|height|length|depth|diameter|mass|weight|square\s+\w+|sq\s+\w+|miles|km)\b[\w\s²]*)$/i;

type Prep = { s: string; tail: string; lower: boolean };

function prep(query: string): Prep | null {
  if (/\n/.test(query.trim()) || query.length > 220) return null;
  let s = query.replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:quick (?:one|question)|hey|hi|ok|okay|so|um+|just curious|curious|question)\s*[:,!-]*\s*/i, "");
  const q = s.indexOf("?");
  let tail = "";
  if (q >= 0) {
    tail = s.slice(q + 1).replace(/^[?\s]+/, "");
    s = s.slice(0, q);
    if (tail.includes("?")) return null;
  } else if (!/^(?:is|are|was|were|does|do|did|has|have|which|who|what|[\p{L}])/iu.test(s)) return null;
  s = s.replace(/[.!\s]+$/, "");
  if (!s || s.length < 8) return null;
  if (VETO.test(s)) return null;
  return { s, tail, lower: s === s.toLowerCase() };
}

const YEAR_RE = /^(?:the\s+year\s+|year\s+)?(\d{3,4})(?:\s*(bc|bce|ad|ce))?$/i;
const EVENT_VERB =
  /\b(?:start(?:ed)?|began|begin|sink|sank|end(?:ed)?|dissolv\w+|collaps\w+|open(?:ed)?|built|finished|completed|signed|land(?:ed)?|founded|established|created|invented|discovered|published|released|arriv\w+|constructed|launched|born|died|fall|fell|erupt\w*|unveiled|introduced|formed|occurred|happen\w*|invaded|won|abolished|ratified|adopted|come to an end)\b/i;

/** "Did the French Revolution start before 1800?", "Was the Panama Canal opened before World War II?" */
function routeDate(p: Prep): VerdictPlan | null {
  const m = p.s.match(/^(did|was|were)\s+(.+?)\s+(before|after)\s+(.+)$/i);
  if (!m || /\bthan\b/i.test(p.s)) return null;
  const ev = m[2].trim();
  const ref = m[4].trim();
  if (!(EVENT_VERB.test(ev) || /\bthe first\b/i.test(ev))) return null;
  const op = m[3].toLowerCase() as "before" | "after";
  const clause = eventClause(ev, m[1]);
  const y = ref.match(YEAR_RE);
  if (y) {
    const year = parseYear(y[1], y[2] ?? "");
    if (year === null) return null;
    return { kind: "year", subject: clause, op, year, yearText: ref };
  }
  if (ref.length > 70 || /\d{2,}\s*(?:km|m|ft|miles?|kg)\b/i.test(ref)) return null;
  // an event against an event: the same year question for both, the earlier one first
  return {
    kind: "compare",
    q: "year",
    a: { name: clause },
    b: { name: ref },
    dir: op === "before" ? "min" : "max",
    form: "yesno",
    ask: "before",
    events: true,
  };
}

const PAST: Record<string, string> = {
  start: "started", begin: "began", sink: "sank", end: "ended", dissolve: "dissolved", collapse: "collapsed", open: "opened", land: "landed",
  fall: "fell", erupt: "erupted", arrive: "arrived", form: "formed", happen: "happened", occur: "occurred", launch: "launched", die: "died",
  invade: "invaded", win: "won",
};

/** "the Titanic sink" + did → "the Titanic sank"; "the Taj Mahal built" + was → "the Taj Mahal was built"; "the first moon landing" + was → "... was". */
function eventClause(ev: string, aux: string): string {
  const m = EVENT_VERB.exec(ev);
  const a = aux.toLowerCase();
  if (!m) return `${ev} ${a === "did" ? "happened" : a}`;
  if (a === "did") {
    const w = m[0].toLowerCase();
    const past = PAST[w] ?? (w.endsWith("e") ? `${w}d` : `${w}ed`);
    return `${ev.slice(0, m.index)}${past}${ev.slice(m.index + m[0].length)}`;
  }
  return `${ev.slice(0, m.index)}${a} ${m[0]}${ev.slice(m.index + m[0].length)}`;
}

const FIG_AFTER = new RegExp(`^(${FIGURE_RE})(?:\\s+(.*))?$`, "i");

function figureAndTail(right: string): { fig: Figure; tail: string } | null {
  const m = right.trim().match(FIG_AFTER);
  if (!m) return null;
  const whole = m[1];
  const fig = parseFigure(whole);
  if (!fig) return null;
  let tail = (m[m.length - 1] ?? "").trim();
  // a bare number with a noun ("50 known moons") is a count of that noun
  if (!/[a-z%°$]/i.test(whole.replace(/\b(?:thousand|million|billion|trillion)\b/gi, "")) && !/(?:thousand|million|billion|trillion)/i.test(whole)) return null;
  tail = tail.replace(/[.\s]+$/, "");
  return { fig, tail };
}

/** A number written without a unit and followed by a noun: "50 known moons" → count figure. */
function countFigure(right: string): { fig: Figure; noun: string } | null {
  const m = right.trim().match(/^(-?\d[\d,]*(?:\.\d+)?)\s+([a-z][a-z \-]{2,40})$/i);
  if (!m) return null;
  const v = parseNumber(m[1]);
  const unit = parseUnit("people");
  if (v === null || !unit) return null;
  return { fig: { base: v, unit: { dim: "count", label: "", factor: 1, offset: 0 }, text: m[1] }, noun: m[2].replace(/^known\s+/i, "known ") };
}

const OP_WORDS = /^(over|above|under|below|beyond|more than|less than|fewer than|greater than|at least|at most|exceed(?:s)?)$/i;

/** "Is X taller than 8,000 m", "Does Brazil have over 200 million people", "does iron melt above 1000 degrees celsius" */
function routeThreshold(p: Prep): VerdictPlan | null {
  const s = p.s;
  let subject = "";
  let comp = "";
  let rightText = "";
  let verb: string = "be";
  const than = s.search(/\bthan\b/i);
  if (than > 0) {
    const sc = splitSubjectComp(s.slice(0, than));
    if (!sc) return null;
    subject = sc.subject;
    comp = sc.comp;
    rightText = s.slice(than + 4).trim();
    if (/\b(?:have|has)\s+(?:a\s+)?(?:more|less|fewer)\b/i.test(s.slice(0, than)) || /^(?:does|do)\b/i.test(s)) verb = "have";
  } else {
    const m = s.match(new RegExp(`^${AUX}\\s+(.+?)\\s+(?:(boil|melt|freeze)s?\\s+)?(over|above|under|below|beyond|exceeds?)\\s+(.+)$`, "i"));
    if (!m) return null;
    subject = m[1].replace(/\s+(?:have|has)$/i, (x) => ((verb = "have"), ""));
    if (m[2]) verb = m[2].toLowerCase();
    comp = m[3];
    rightText = m[4].trim();
  }
  const ft = figureAndTail(rightText);
  const cf = ft ? null : countFigure(rightText);
  const fig = ft?.fig ?? cf?.fig;
  if (!fig) return null;
  const trailing = (ft?.tail ?? "").toLowerCase();
  const compLow = comp.toLowerCase();
  const op: "gt" | "lt" = /\b(?:under|below|less|fewer|shorter|lower|smaller|colder|slower|lighter|cooler|younger|at most)\b/i.test(comp) ? "lt" : "gt";
  const itemName = tidy(subject, p.lower);
  // the quantity: from the figure's unit, and the words around it
  const dim = fig.unit.dim;
  let q: QId | null = null;
  let label: string | undefined;
  let item = itemName;
  let subj = itemName;
  const poss = subject.match(/^(.+?)(?:'s|’s)\s+(population|circumference|diameter|height|length|depth|area|mass|density|speed|temperature|elevation|width)\b(.*)$/i);
  if (poss) {
    item = tidy(poss[1], p.lower);
    subj = `${item}'s ${poss[2].toLowerCase()}${poss[3] ?? ""}`.trim();
    const w = poss[2].toLowerCase();
    if (w === "population") q = "population";
    else if (w === "circumference") ((q = "length"), (label = "circumference"));
    else if (w === "diameter" || w === "width") q = "diameter";
    else if (w === "height" || w === "elevation") q = "height";
    else if (w === "length") q = "length";
    else if (w === "depth") q = "depth";
    else if (w === "area") q = "area";
    else if (w === "mass") q = "mass";
    else if (w === "density") q = "density";
    else if (w === "speed") q = "speed";
    else if (w === "temperature") q = "temperature";
  }
  if (!q) {
    if (dim === "length") {
      if (/^from\b/.test(trailing) || /\bfrom\b/.test(trailing)) {
        const from = (ft?.tail ?? "").match(/\bfrom\s+(.+?)(?:\s+on average)?$/i);
        q = "distance_earth";
        label = `average distance from ${from ? from[1].replace(/\s+on average$/i, "") : "Earth"}`;
      } else if (/\b(?:taller|higher|tall|high)\b/.test(`${compLow} ${trailing}`)) q = "height";
      else if (/\b(?:longer|long|length)\b/.test(`${compLow} ${trailing}`)) q = "length";
      else if (/\b(?:deeper|deep)\b/.test(`${compLow} ${trailing}`)) q = "depth";
      else if (/\b(?:wider|wide|diameter|across)\b/.test(`${compLow} ${trailing}`)) q = "diameter";
      else if (/circumference/i.test(subject)) ((q = "length"), (label = "circumference"));
      else return null;
    } else if (dim === "area") q = "area";
    else if (dim === "volume") q = "volume";
    else if (dim === "mass") q = "mass";
    else if (dim === "density") q = "density";
    else if (dim === "speed") q = "speed";
    else if (dim === "people") q = "population";
    else if (dim === "money") q = /per capita/i.test(`${subject} ${trailing}`) ? "gdp_pc" : "gdp";
    else if (dim === "percent") q = "abundance";
    else if (dim === "temperature") {
      q = "temperature";
      if (verb === "boil") ((item = `${itemName} boiling point at sea level`), (label = "temperature"));
      else if (verb === "melt") ((item = `${itemName} melting point`), (label = "temperature"));
      else if (verb === "freeze") ((item = `${itemName} freezing point`), (label = "temperature"));
      else if (/\btemp(?:erature)?$/i.test(subject)) item = tidy(subject.replace(/\btemp$/i, "temperature"), p.lower);
    } else if (dim === "count" && cf) {
      q = "count";
      label = `number of ${cf.noun}`;
    } else return null;
  }
  if (dim === "count" && !cf) return null;
  if (q === "population" && /^(?:does|do)\b/i.test(s)) verb = "have";
  if (q === "count") verb = "have";
  const bareComp = compLow.replace(/^(?:a\s+)?(?:much\s+|far\s+)?/, "").trim();
  const opText = than > 0 ? `${bareComp} than` : OP_WORDS.test(comp.trim()) ? comp.trim().toLowerCase() : bareComp;
  return { kind: "threshold", q, item, subject: subj, op, opText: opText === "exceeds" ? "exceed" : opText, verb, limit: fig, label };
}

const SUP_RE =
  /^(?:is|are|was|were)\s+(.+?)\s+(?:(?:still|now|currently|really|actually|always)\s+)?the\s+(largest|biggest|smallest|longest|shortest|tallest|highest|lowest|deepest|oldest|youngest|hottest|coldest|fastest|heaviest|most\s+(?:populous|common|massive))\s*(.*)$/i;

/** "Is X the largest ...?" */
function routeSuperlative(p: Prep): VerdictPlan | null {
  const m = p.s.match(SUP_RE);
  if (!m) return null;
  const subject = tidy(m[1], p.lower);
  const sup = m[2].toLowerCase().replace(/\s+/g, " ");
  let rest = m[3].trim();
  if (/\b(?:measured|based on|when|if|since|excluding|including)\b/i.test(rest)) return null;
  let by = "";
  const byM = rest.match(/\s*\bby\s+((?:total\s+|land\s+)?(?:area|volume|population|height|length|depth|mass|weight|size))\b/i);
  if (byM) {
    by = byM[1].toLowerCase().replace(/^(?:total|land)\s+/, "");
    rest = rest.replace(byM[0], "").trim();
  } else if (/\bby\b/i.test(rest)) return null;
  const sm = rest.match(/^(.*?)(?:\s+((?:in|on|of|within|among|across)\s+.+))?$/i);
  const category = (sm?.[1] ?? "").trim();
  const scope = (sm?.[2] ?? "").trim();
  if (!category && !scope) return null;
  const dir: "max" | "min" = /^(?:smallest|shortest|lowest|coldest|youngest)$/.test(sup) ? "min" : "max";
  const cat = category.toLowerCase();
  let q: QId | null = null;
  if (by === "volume") q = "volume";
  else if (by === "area" || by === "size") q = "area";
  else if (by === "population") q = "population";
  else if (by === "height") q = "height";
  else if (by === "length") q = "length";
  else if (by === "depth") q = "depth";
  else if (by === "mass" || by === "weight") q = "mass";
  else if (sup === "most populous") q = "population";
  else if (sup === "most common") q = "abundance";
  else if (sup === "most massive" || sup === "heaviest") q = "mass";
  else if (sup === "oldest" || sup === "youngest") q = "year";
  else if (sup === "hottest" || sup === "coldest") q = "temperature";
  else if (sup === "fastest") q = "speed";
  else if (sup === "deepest") q = "depth";
  else if (sup === "longest" || sup === "shortest") q = "length";
  else if (sup === "tallest" || sup === "highest" || sup === "lowest") q = "height";
  else if (sup === "largest" || sup === "biggest" || sup === "smallest") {
    if (/\b(?:animal|whale|dinosaur|mammal|bird|fish|creature|species)\b/.test(cat)) q = "mass";
    else if (/\b(?:planet|moon|star)\b/.test(cat)) q = "diameter";
    else q = "area";
  }
  if (!q || q === "year") return null;
  return { kind: "superlative", q, subject, dir, category: category || "item", scope, sup, by };
}

const FACTOR_RE = /^(twice|double|half|two times|three times|(\d+(?:\.\d+)?)\s+times)\s+(?:as\s+\w+\s+as\s+|the\s+(?:\w+\s+)?(?:of\s+)?|that of\s+)?(.+)$/i;

/** "Is the Eiffel Tower taller than the Empire State Building?" and its relatives. */
function routeCompareYesNo(p: Prep): VerdictPlan | null {
  const than = p.s.search(/\bthan\b/i);
  if (than <= 0 || !new RegExp(`^${AUX}\\b`, "i").test(p.s)) return null;
  const sc = splitSubjectComp(p.s.slice(0, than));
  if (!sc) return null;
  let right = p.s.slice(than + 4).trim().replace(REVERSE_TAIL, "");
  let compText = sc.comp;
  const qm = right.match(QUAL_TAIL);
  if (qm) {
    right = right.slice(0, right.length - qm[0].length);
    compText += ` ${qm[0]}`;
  }
  let factor: number | undefined;
  let factorWord: string | undefined;
  const fm = right.match(FACTOR_RE);
  if (fm) {
    const w = fm[1].toLowerCase();
    factor = w === "twice" || w === "double" || w === "two times" ? 2 : w === "half" ? 0.5 : w === "three times" ? 3 : Number(fm[2]);
    factorWord = w.endsWith("times") ? `${factor} times` : w === "double" ? "twice" : w;
    right = fm[3].trim();
  }
  if (!right || /^\d/.test(right)) return null;
  let leftName = sc.subject;
  let hit = inferQuantity(compText);
  const poss = leftName.match(/^(.+?)(?:'s|’s)\s+(population|diameter|height|length|depth|area|mass|density|speed|temperature)$/i);
  if (poss) {
    leftName = poss[1];
    hit = inferQuantity(poss[2]) ?? hit;
  }
  if (!hit) return null;
  const a = withGiven(tidy(leftName, p.lower));
  const b = withGiven(tidy(right.replace(/^(?:the\s+)?(?:diameter|height|population|area|mass|density|length)\s+of\s+/i, ""), p.lower));
  if (!a.name || !b.name || a.name.toLowerCase() === b.name.toLowerCase()) return null;
  return { kind: "compare", q: hit.q, a, b, dir: hit.dir, form: "yesno", ask: hit.ask, ...(factor !== undefined ? { factor, factorWord } : {}) };
}

/** "Which is denser, gold or lead?", "Burj Khalifa or Shanghai Tower, which one's taller?" */
function routeCompareWhich(p: Prep): VerdictPlan | null {
  const s = p.s;
  let a = "";
  let b = "";
  let compText = "";
  const front = s.match(/^(?:which|who|what)\b(.*)$/i);
  if (front) {
    const rest = front[1];
    // the entities follow the comparative clause: after the first comma/colon past the comparative word
    const comp = COMP_TOKEN.exec(rest) ?? /\b(?:faster|runs faster|covers more|has more|more)\b/i.exec(rest);
    const sepIdx = rest.search(/[,:]/);
    let head: string;
    let entities: string;
    if (sepIdx < 0) {
      // "which has more people north korea or south korea": the entities follow the comparative phrase
      if (!comp) return null;
      head = rest.slice(0, comp.index + comp[0].length);
      entities = rest.slice(comp.index + comp[0].length);
    } else {
      const lastColon = rest.lastIndexOf(":");
      const cut = lastColon >= 0 && rest.slice(0, lastColon).search(/\b(?:or|vs)\b/i) < 0 ? lastColon : sepIdx;
      head = rest.slice(0, cut);
      entities = rest.slice(cut + 1);
    }
    const pair = splitOr(entities.replace(/,\s+(?=(?:or|vs\.?)\s)/i, " "));
    if (!pair) return null;
    compText = head;
    if (!comp && !inferQuantity(head)) return null;
    a = pair[0];
    b = pair[1].replace(/\s*,.*$/, "");
  } else {
    const m = s.match(/^(.+?)\s+(?:or|vs\.?|versus)\s+(.+?)\s*(?:[,:]|\s[-–—]\s)\s*(?:which|who|what)\b(.*)$/i);
    if (!m) return null;
    a = m[1];
    b = m[2];
    compText = m[3];
  }
  if (REVERSE_TAIL.test(b)) b = b.replace(REVERSE_TAIL, "");
  const hit = inferQuantity(`${compText} ${p.tail}`);
  if (!hit) return null;
  const ea = withGiven(tidy(a, p.lower));
  const eb = withGiven(tidy(b, p.lower));
  if (!ea.name || !eb.name || ea.name.split(" ").length > 8 || eb.name.split(" ").length > 8) return null;
  if (ea.name.toLowerCase() === eb.name.toLowerCase()) return null;
  const showUnit = p.tail.match(/\bin\s+(miles|kilometers|kilometres|km|meters|metres|feet|ft)\b/i)?.[1];
  return { kind: "compare", q: hit.q, a: ea, b: eb, dir: hit.dir, form: "which", ask: hit.ask, ...(showUnit ? { showUnit } : {}) };
}

/** Two literal figures: "Is 100 °F hotter than 40 °C?" (no model needed). */
function routeLiteral(p: Prep): VerdictPlan | null {
  const than = p.s.search(/\bthan\b/i);
  if (than <= 0) return null;
  const left = p.s.slice(0, than).trim().replace(new RegExp(`^${AUX}\\s+`, "i"), "");
  const m = left.match(/^(.+?)\s+((?:much\s+|far\s+)?(?:hotter|colder|warmer|cooler|taller|shorter|longer|heavier|lighter|faster|slower|bigger|larger|smaller|higher|lower))$/i);
  if (!m) return null;
  const a = parseFigure(m[1]);
  const b = parseFigure(p.s.slice(than + 4));
  if (!a || !b || a.unit.dim !== b.unit.dim) return null;
  const hit = inferQuantity(m[2]);
  if (!hit) return null;
  const q: QId = hit.q === "size" ? (a.unit.dim === "area" ? "area" : "length") : hit.q;
  return { kind: "literal", a, b, q, dir: hit.dir, aName: m[1].trim(), bName: p.s.slice(than + 4).trim(), yesno: true };
}

/** "Is London farther from New York or from Cairo?", from the bundled city table. */
function routeDistance(p: Prep): VerdictPlan | null {
  const m = p.s.match(/^(?:is|are)\s+(.+?)\s+(closer|farther|further)\s+(?:away\s+)?(?:to|from)\s+(.+?)\s+or\s+(?:to\s+|from\s+)?(.+)$/i);
  if (!m) return null;
  const look = (x: string) => lookupCity(x) ?? (/^new york$/i.test(x.trim()) ? lookupCity("New York City") : null);
  const from = look(m[1]);
  const a = look(m[3]);
  const b = look(m[4]);
  if (!from || !a || !b || a === b || from === a || from === b) return null;
  return {
    kind: "distance",
    from: from.name,
    a: a.name,
    b: b.name,
    km: [greatCircleKm(from, a), greatCircleKm(from, b)],
    dir: /closer/i.test(m[2]) ? "min" : "max",
  };
}

/** The router: a plan for a verdict question computable from numbers, or null (the normal path). English only. */
export function routeVerdict(query: string): VerdictPlan | null {
  const p = prep(query);
  if (!p) return null;
  return (
    routeLiteral(p) ??
    routeDistance(p) ??
    routeDate(p) ??
    routeThreshold(p) ??
    // Revision 1: superlative / rank questions ("is X the largest ...") are not routed: they need the true global holder, which the 4B recalls badly.
    routeCompareYesNo(p) ??
    routeCompareWhich(p)
  );
}

/* ───────────────────────── facts call ───────────────────────── */

const FACTS_SYSTEM =
  "You are a fact lookup tool. For each item named, give the best-known figure from memory for the quantity asked. " +
  "Reply with exactly one line per item, in the order given, and nothing else. Each line has four fields separated by ' | ': " +
  "<item name> | <number> | <unit> | <year the figure is for, or - if it does not apply>. " +
  "Write the number in digits (a decimal point if needed, no commas, no ranges). For big numbers put the scale in the unit, such as 'million km²' or 'million people'. " +
  "If you do not know an item, write: <item name> | ? | ? | ?\n" +
  "Example (format only; these items are made up). Quantity: area, preferred unit km².\nItems:\n- Examplia\n- Sampleland\nReply:\n" +
  "Examplia | 3.2 | million km² | 2020\nSampleland | 41000 | km² | 2020";

const YEAR_SYSTEM =
  "You are a fact lookup tool. For each item named, give the year it happened. " +
  "(Something built: the year it was completed. A war or a revolution: the year it began. A treaty or declaration: the year it was signed. " +
  "A university, state or company: the year it was founded.) Reply with exactly one line per item, in the order given, and nothing else. " +
  "Each line: <item name> | <year> | <BC or AD>. If you do not know, write: <item name> | ? | ?\n" +
  "Example (format only). Items:\n- the Eiffel Tower completed\n- the fall of Rome\nReply:\n" +
  "the Eiffel Tower completed | 1889 | AD\nthe fall of Rome | 476 | AD";

const SUP_SYSTEM =
  "You are a fact lookup tool. List the 3 top items of the category asked, in order from the top, then give the figure for the item to check. " +
  "Reply with exactly 4 lines and nothing else. Each line: <name> | <number> | <unit>. Lines 1 to 3 are the top 3; line 4 is the item to check. " +
  "Write numbers in digits (a decimal point if needed, no commas, no ranges); for big numbers put the scale in the unit, such as 'million km²'. If you do not know, write the name and: ? | ?\n" +
  "Example (format only), ranked by height, preferred unit m, item to check: Big Ben:\nReply:\nBurj Khalifa | 828 | m\nShanghai Tower | 632 | m\nAbraj Al-Bait | 601 | m\nBig Ben | 96 | m";

export interface FactsPrompt {
  system: string;
  user: string;
  maxTokens: number;
}

function qLabel(q: QId, override?: string): string {
  return override ?? QDEFS[q].label;
}

const bullets = (names: string[]) => names.map((n) => `- ${n}`).join("\n");

/** The facts call for a plan (the items the question did not already give a figure for), or null when none is needed. */
export function factsPrompt(plan: VerdictPlan): FactsPrompt | null {
  switch (plan.kind) {
    case "compare": {
      const items = [plan.a, plan.b].filter((e) => !e.given).map((e) => e.name);
      if (!items.length) return null;
      if (plan.q === "year") return { system: YEAR_SYSTEM, user: `Items:\n${bullets(items)}`, maxTokens: 28 * items.length + 8 };
      return {
        system: FACTS_SYSTEM,
        user: `Quantity: ${qLabel(plan.q, plan.label)}, preferred unit ${QDEFS[plan.q].hint}\nItems:\n${bullets(items)}`,
        maxTokens: 36 * items.length + 8,
      };
    }
    case "threshold":
      return {
        system: FACTS_SYSTEM,
        user: `Quantity: ${qLabel(plan.q, plan.label)}, preferred unit ${plan.q === "count" ? "count" : QDEFS[plan.q].hint}\nItems:\n${bullets([plan.item])}`,
        maxTokens: 44,
      };
    case "year":
      return { system: YEAR_SYSTEM, user: `Items:\n${bullets([plan.subject])}`, maxTokens: 32 };
    case "superlative":
      return {
        system: SUP_SYSTEM,
        user: `Category: the ${plan.sup} ${plan.category}${plan.scope ? ` ${plan.scope}` : ""}${plan.by ? ` by ${plan.by}` : ""}\nRanked by: ${qLabel(plan.q)}, preferred unit ${QDEFS[plan.q].hint}\nItem to check: ${plan.subject}`,
        maxTokens: 130,
      };
    default:
      return null;
  }
}

export interface Fact {
  name: string;
  /** Value in the dimension's base unit (a signed year for q = year). */
  base: number;
  unit: Unit | null;
  /** The figure in the unit the model wrote it in. */
  raw: number;
}

const COUNT_UNIT: Unit = { dim: "count", label: "", factor: 1, offset: 0 };
const SCALE_WORD: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12 };

function fieldsOf(line: string): string[] {
  return line
    .replace(/^\s*(?:[-*•]\s+|\d+\s*[.)]\s+)/, "")
    .split("|")
    .map((x) => x.trim());
}

export interface Row {
  name: string;
  fact: Fact | null;
}

/** One reply line, "<name> | <number> | <unit> | <year>" (the name may be absent): its figure in the unit family asked, else null. */
function parseRow(line: string, q: QId, hintDims: Dim[]): Row {
  const f = fieldsOf(line);
  const named = f.length >= 2 && parseNumber(f[0]) === null && f[0] !== "?";
  const name = named ? f[0] : "";
  const rest = named ? f.slice(1) : f;
  const valueField = rest[0] ?? "";
  const unitField = rest[1] ?? "";
  const none: Row = { name, fact: null };
  if (valueField === "?" || !valueField) return none;
  if (q === "year") {
    const y = parseYear(valueField, unitField);
    return { name, fact: y === null ? null : { name: "", base: y, unit: COUNT_UNIT, raw: y } };
  }
  let v = parseNumber(valueField);
  if (v === null) return none;
  // "million km²", "billion", "million people": the scale word leads the unit
  let unitText = unitField;
  const sm = unitText.match(/^(thousand|million|billion|trillion|bn|k)\b\s*(.*)$/i);
  if (sm) {
    v *= SCALE_WORD[sm[1].toLowerCase()];
    unitText = sm[2];
  }
  let unit = parseUnit(unitText);
  if (!unit && !unitText.trim() && q === "population") unit = parseUnit("people");
  if (!unit && !unitText.trim() && (q === "gdp" || q === "gdp_pc")) unit = parseUnit("USD");
  if (!unit && q === "count") unit = COUNT_UNIT;
  if (!unit || !hintDims.includes(unit.dim)) return none;
  const base = toBase(v, unit);
  // a figure the unit can't have (a negative length, area or population)
  if (unit.dim !== "temperature" && base < 0) return none;
  return { name, fact: { name: "", base, unit, raw: v } };
}

const linesOf = (reply: string) =>
  reply
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes("|"));

/**
 * Parses the facts reply into one figure per requested item, in the order asked. A line is matched to its item by the name it
 * echoes, else by position. Anything unparseable, in an unknown unit or in the wrong unit family is null.
 */
export function parseFacts(reply: string, items: string[] | number, q: QId, hintDims: Dim[] = QDEFS[q].dims): (Fact | null)[] {
  const names = typeof items === "number" ? Array.from({ length: items }, () => "") : items;
  const rows = linesOf(reply).map((l) => parseRow(l, q, hintDims));
  const out: (Fact | null)[] = names.map(() => null);
  const used = new Set<number>();
  names.forEach((nm, i) => {
    const j = nm ? rows.findIndex((r, k) => !used.has(k) && r.name && sameName(r.name, nm)) : -1;
    if (j >= 0) {
      used.add(j);
      out[i] = rows[j].fact;
    }
  });
  let next = 0;
  names.forEach((nm, i) => {
    if (out[i] || (nm && rows.some((r, k) => !used.has(k) && r.name && sameName(r.name, nm)))) return;
    while (next < rows.length && used.has(next)) next++;
    if (next < rows.length && (!nm || !rows[next].name || !names.some((other, o) => o !== i && sameName(rows[next].name, other)))) {
      used.add(next);
      out[i] = rows[next].fact;
    }
  });
  return out;
}

/* ───────────────────────── names, rendering ───────────────────────── */

const GENERIC = new Set(["the", "river", "lake", "mount", "mt", "sea", "ocean", "desert", "island", "state", "country", "republic", "of", "city", "and", "a", "an"]);
const ABBR: Record<string, string> = { us: "united states", usa: "united states", america: "united states", uk: "united kingdom", britain: "united kingdom", uae: "united arab emirates", eu: "european union", drc: "congo" };

function nameTokens(s: string): string[] {
  const t = s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const exp = t.flatMap((w) => (ABBR[w] ? ABBR[w].split(" ") : [w]));
  const core = exp.filter((w) => !GENERIC.has(w));
  return core.length ? core : exp;
}

/** Two names for one thing ("the Mississippi River" / "Mississippi", "US" / "United States of America"). */
export function sameName(a: string, b: string): boolean {
  const x = nameTokens(a);
  const y = nameTokens(b);
  if (!x.length || !y.length) return false;
  return x.every((w) => y.includes(w)) || y.every((w) => x.includes(w));
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function showFigure(f: Fact, firstUnit: Unit | null, displayUnit?: string): string {
  if (!f.unit) return String(f.raw);
  const target = displayUnit ? parseUnit(displayUnit) : null;
  if (target && target.dim === f.unit.dim) return formatFigure(fromBase(f.base, target), target);
  const own = formatFigure(f.raw, f.unit);
  if (firstUnit && firstUnit.dim === f.unit.dim && firstUnit.label !== f.unit.label) {
    return `${own} (= ${formatFigure(fromBase(f.base, firstUnit), firstUnit)})`;
  }
  return own;
}

const yearText = (y: number) => (y < 0 ? `${-y} BC` : String(y));

const CAVEAT = "These figures are the model's recall, not checked against a source.";

function factsBlock(lines: string[], note: string | null): string {
  return `Facts:\n${lines.map((l) => `- ${l}`).join("\n")}${note ? `\n${note}` : ""}`;
}

/* ───────────────────────── compute and render ───────────────────────── */

export interface Computed {
  kind: VerdictPlan["kind"];
  verdict: string;
  facts: string[];
  yes: boolean | null;
  winner: string | null;
  /** Numbers the verdict and facts show (for the sentence check). */
  figures: string[];
}

/** Equal figures (float noise only): the verdict abstains, it never calls a tie. */
const nearlyEqual = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

function cmpPhrase(plan: Extract<VerdictPlan, { kind: "compare" }>, positive: boolean): string {
  if (plan.q === "year" && plan.ask === "before") {
    return plan.dir === "min" ? (positive ? "came before" : "did not come before") : positive ? "came after" : "did not come after";
  }
  const d = QDEFS[plan.q];
  const [pos, neg] = plan.dir === "max" ? d.max : d.min;
  return positive ? pos : neg;
}

/** Facts for a compare plan (given figures first, then the model's, in entity order) → verdict, or null to abstain. */
function computeCompare(plan: Extract<VerdictPlan, { kind: "compare" }>, got: (Fact | null)[]): Computed | null {
  const items = [plan.a, plan.b];
  let k = 0;
  const f: Fact[] = [];
  for (const e of items) {
    if (e.given) f.push({ name: e.name, base: e.given.base, unit: e.given.unit, raw: fromBase(e.given.base, e.given.unit) });
    else {
      const x = got[k++];
      if (!x) return null;
      // CVS: a figure the model gave that its entity class rules out abstains (a figure the question gave is never checked)
      if (!plausibleFact(e.name, plan.q === "year" ? "year" : x.unit?.dim ?? "count", x.base)) return null;
      f.push({ ...x, name: e.name });
    }
  }
  const [fa, fb] = f;
  if (plan.q !== "year") {
    if (!fa.unit || !fb.unit || fa.unit.dim !== fb.unit.dim) return null;
    if (!QDEFS[plan.q].dims.includes(fa.unit.dim)) return null;
  }
  if (plan.q !== "year" && fa.unit && !comparableValues(fa.name, fb.name, fa.unit.dim, fa.base, fb.base)) return null;
  const rawA = fa.base;
  const rawB = plan.factor !== undefined ? fb.base * plan.factor : fb.base;
  if (nearlyEqual(rawA, rawB)) return null;
  const aWins = plan.dir === "max" ? rawA > rawB : rawA < rawB;
  const firstUnit = fa.unit;
  const label = plan.q === "year" ? "year" : plan.q === "size" ? (fa.unit?.dim === "area" ? "area" : fa.unit?.dim === "mass" ? "mass" : "diameter") : QDEFS[plan.q].label.replace(/\s*\(.*\)$/, "");
  const lineFor = (x: Fact) =>
    plan.q === "year" ? `${cap(x.name)}: ${yearText(x.base)}` : `${cap(x.name)}: ${label} ${showFigure(x, x === fa ? null : firstUnit, plan.showUnit)}`;
  const facts = [lineFor(fa), lineFor(fb)];
  const figures = f.map((x) => (plan.q === "year" ? yearText(x.base) : showFigure(x, null, plan.showUnit)));
  let verdict: string;
  let winner: string | null;
  if (plan.form === "which") {
    winner = aWins ? fa.name : fb.name;
    const loser = aWins ? fb.name : fa.name;
    verdict = `${cap(winner)} ${cmpPhrase(plan, true)} ${loser}.`;
    return { kind: "compare", verdict, facts, yes: null, winner, figures };
  }
  winner = null;
  if (plan.events) {
    verdict = `${aWins ? "Yes" : "No"}. ${cap(fa.name)} in ${yearText(fa.base)}, which is ${aWins ? "" : "not "}${plan.dir === "min" ? "before" : "after"} ${fb.name} in ${yearText(fb.base)}.`;
  } else if (plan.factor !== undefined) {
    const ratio = fb.base ? fa.base / fb.base : 0;
    verdict = `${aWins ? "Yes" : "No"}. ${fa.name} ${cmpPhrase(plan, aWins)} ${plan.factorWord} ${fb.name} (about ${Number(ratio.toFixed(2))} times).`;
  } else verdict = `${aWins ? "Yes" : "No"}. ${cap(fa.name)} ${cmpPhrase(plan, aWins)} ${fb.name}.`;
  return { kind: "compare", verdict, facts, yes: aWins, winner, figures };
}

function computeThreshold(plan: Extract<VerdictPlan, { kind: "threshold" }>, got: Fact | null): Computed | null {
  if (!got || !got.unit) return null;
  if (!plausibleFact(plan.item, got.unit.dim, got.base)) return null;
  const lim = plan.limit;
  const wantDims = plan.q === "count" ? (["count"] as Dim[]) : QDEFS[plan.q].dims;
  if (got.unit.dim !== lim.unit.dim || !wantDims.includes(got.unit.dim)) return null;
  if (nearlyEqual(got.base, lim.base)) return null;
  const yes = plan.op === "gt" ? got.base > lim.base : got.base < lim.base;
  const limitText = lim.unit.dim === "count" ? String(lim.text) : formatFigure(fromBase(lim.base, lim.unit), lim.unit);
  const ownRaw = got.unit.dim === "count" ? String(got.raw) : formatFigure(got.raw, got.unit);
  const own = got.unit.dim !== "count" && got.unit.label !== lim.unit.label ? `${ownRaw} (= ${formatFigure(fromBase(got.base, lim.unit), lim.unit)})` : ownRaw;
  const subj = plan.subject;
  let verdict: string;
  if (plan.verb === "have") verdict = yes ? `Yes. ${cap(subj)} has ${plan.opText} ${limitText}${plan.q === "count" ? ` ${plan.label?.replace(/^number of /, "") ?? ""}` : ""}.` : `No. ${cap(subj)} does not have ${plan.opText} ${limitText}${plan.q === "count" ? ` ${plan.label?.replace(/^number of /, "") ?? ""}` : ""}.`;
  else if (plan.verb === "be") verdict = yes ? `Yes. ${cap(subj)} is ${plan.opText} ${limitText}.` : `No. ${cap(subj)} is not ${plan.opText} ${limitText}.`;
  else verdict = yes ? `Yes. ${cap(subj)} ${plan.verb}s ${plan.opText} ${limitText}.` : `No. ${cap(subj)} does not ${plan.verb} ${plan.opText} ${limitText}.`;
  const dimWord: Partial<Record<QId, string>> = { length: "long", height: "tall", depth: "deep", diameter: "wide" };
  if (plan.verb === "be" && dimWord[plan.q] && /^(?:more than|over|above|under|below|less than|beyond|greater than|at least|at most|exceed)$/.test(plan.opText)) {
    verdict = verdict.replace(/\.$/, ` ${dimWord[plan.q]}.`);
  }
  verdict = verdict.replace(/\s+\./, ".");
  const label = plan.label ?? QDEFS[plan.q].label.replace(/\s*\(.*\)$/, "");
  return {
    kind: "threshold",
    verdict,
    facts: [`${cap(plan.item)}: ${label} ${own}`, `Threshold in the question: ${limitText}`],
    yes,
    winner: null,
    figures: [own, limitText],
  };
}

function computeYear(plan: Extract<VerdictPlan, { kind: "year" }>, got: Fact | null): Computed | null {
  if (!got) return null;
  const y = got.base;
  if (!plausibleFact(plan.subject, "year", y)) return null;
  if (y === plan.year) return null;
  const yes = plan.op === "before" ? y < plan.year : y > plan.year;
  const verb = plan.op === "before" ? "before" : "after";
  return {
    kind: "year",
    verdict: `${yes ? "Yes" : "No"}. ${cap(plan.subject)} in ${yearText(y)}, which is ${yes ? "" : "not "}${verb} ${plan.yearText}.`,
    facts: [`${cap(plan.subject)}: ${yearText(y)}`, `Year in the question: ${plan.yearText}`],
    yes,
    winner: null,
    figures: [yearText(y), plan.yearText],
  };
}

interface NamedFact extends Fact {
  name: string;
}

/** The superlative reply: up to 4 named, parseable lines (the top 3, then the item's own line). */
export function parseSuperlative(reply: string, q: QId): NamedFact[] {
  const dims = QDEFS[q].dims;
  const rows: NamedFact[] = [];
  for (const line of linesOf(reply).slice(0, 4)) {
    const r = parseRow(line, q, dims);
    if (r.name && r.fact) rows.push({ ...r.fact, name: r.name });
  }
  return rows;
}

export function computeSuperlativeFrom(plan: Extract<VerdictPlan, { kind: "superlative" }>, reply: string): Computed | null {
  if (plan.q === "year") return null;
  const rows = parseSuperlative(reply, plan.q);
  if (rows.length < 2) return null;
  const d0 = rows[0].unit?.dim;
  if (!d0 || rows.some((x) => x.unit?.dim !== d0)) return null;
  // the item's own line is the 4th; failing that it must be one of the listed names
  const own = rows.length === 4 && sameName(rows[3].name, plan.subject) ? rows[3] : rows.slice(0, 3).find((x) => sameName(x.name, plan.subject));
  if (!own) return null;
  const others = rows.slice(0, 3).filter((x) => !sameName(x.name, plan.subject));
  if (!others.length) return null;
  const better = (x: number, y: number) => (plan.dir === "max" ? x > y : x < y);
  const leader = others.reduce((a, b) => (better(b.base, a.base) ? b : a));
  if (nearlyEqual(leader.base, own.base)) return null;
  const yes = !better(leader.base, own.base);
  const label = QDEFS[plan.q].label.replace(/\s*\(.*\)$/, "");
  const shown = (x: NamedFact) => `${cap(x.name)}: ${label} ${formatFigure(x.raw, x.unit as Unit)}`;
  const facts = [shown({ ...own, name: plan.subject }), ...others.map(shown)];
  const scope = [plan.category, plan.scope, plan.by ? `by ${plan.by}` : ""].filter(Boolean).join(" ").trim();
  const subj = cap(plan.subject);
  const verdict = yes ? `Yes. ${subj} is the ${plan.sup} ${scope}.` : `No. ${subj} is not the ${plan.sup} ${scope}; ${leader.name} is ahead of it.`;
  return { kind: "superlative", verdict, facts, yes, winner: yes ? plan.subject : leader.name, figures: facts };
}

function computeLiteral(plan: Extract<VerdictPlan, { kind: "literal" }>): Computed | null {
  const { a, b } = plan;
  if (nearlyEqual(a.base, b.base)) {
    return { kind: "literal", verdict: `No. ${plan.aName} and ${plan.bName} are equal.`, facts: [`${plan.aName} = ${plan.bName}`], yes: false, winner: null, figures: [] };
  }
  const aWins = plan.dir === "max" ? a.base > b.base : a.base < b.base;
  const word = QDEFS[plan.q as QId];
  const phrase = (aWins ? (plan.dir === "max" ? word.max[0] : word.min[0]) : plan.dir === "max" ? word.max[1] : word.min[1]).replace(/^(?:has|does not have)\b/, "is");
  const inA = (x: Figure) => formatFigure(fromBase(x.base, a.unit), a.unit);
  return {
    kind: "literal",
    verdict: `${aWins ? "Yes" : "No"}. ${plan.aName} ${phrase} ${plan.bName}.`,
    facts: [`${plan.aName} = ${inA(a)}`, `${plan.bName} = ${inA(b)}`],
    yes: aWins,
    winner: null,
    figures: [],
  };
}

function computeDistance(plan: Extract<VerdictPlan, { kind: "distance" }>): Computed | null {
  const [da, db] = plan.km;
  if (nearlyEqual(da, db)) return null;
  const nearA = da < db;
  const winner = (plan.dir === "min" ? nearA : !nearA) ? plan.a : plan.b;
  const loser = winner === plan.a ? plan.b : plan.a;
  const fmt = (x: number) => `${Math.round(x).toLocaleString("en-US")} km (${Math.round(x * 0.621371).toLocaleString("en-US")} mi)`;
  return {
    kind: "distance",
    verdict: `${plan.from} is ${plan.dir === "min" ? "closer to" : "farther from"} ${winner} than ${loser}.`,
    facts: [`${plan.from} to ${plan.a}: ${fmt(da)} in a straight line`, `${plan.from} to ${plan.b}: ${fmt(db)} in a straight line`],
    yes: null,
    winner,
    figures: [],
  };
}

/* ───────────────────────── entry point ───────────────────────── */

export type Generate = (system: string, user: string, maxTokens: number) => Promise<string>;

const EXPLAIN_SYSTEM =
  "Write one or two short plain sentences of context about this comparison. Use ONLY the facts given: do not state any number that is not in them, " +
  "do not repeat the verdict word for word, and do not add new facts. Reply with the sentences only.";

function numbersIn(s: string): string[] {
  return (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, ""));
}

/** Keeps at most two model sentences, and only those whose numbers all come from the facts (or are 1-2 digit counts). */
export function constrainSentences(reply: string, allowed: string): string {
  const ok = new Set(numbersIn(allowed));
  const sentences = reply
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((x) => x.length >= 12 && x.length <= 240);
  const keep: string[] = [];
  for (const sentence of sentences) {
    if (/^(?:yes|no)\b/i.test(sentence)) continue;
    if (/\b(?:however|but actually|correction|note:|contradict\w*|incorrect\w*|inaccura\w*|error|mistake|typo|actually|seems|appears|unrealistic|implausible|not accurate|I )\b/i.test(sentence)) continue;
    if (numbersIn(sentence).some((n) => !ok.has(n) && !(n.length <= 1))) continue;
    keep.push(sentence);
    if (keep.length === 2) break;
  }
  return keep.join(" ");
}

/**
 * CVH: the computed verdict as one added instruction for the normal answer path (the verdict and the model's recalled
 * figures; the model keeps its own explanation and citations, and may contradict a figure its sources contradict).
 */
export function verdictHint(cv: Pick<ComputedVerdict, "verdict" | "facts">): string {
  return (
    `A computed check from your recalled figures says: ${cv.verdict.trim()} Facts: ${cv.facts.join("; ")}. ` +
    "Lead with this verdict if it is consistent with your sources; keep your usual explanation and citations."
  );
}

export interface RunOptions {
  /** Skip the optional model sentences (L0 timing, tests). */
  noSentences?: boolean;
}

/** Route, ask the model for the figures, compute, render. Null (abstain) leaves the question to the normal path. */
export async function computedVerdictAnswer(query: string, generate: Generate, opts: RunOptions = {}): Promise<ComputedVerdict | null> {
  const plan = routeVerdict(query);
  if (!plan) return null;
  return answerPlan(plan, generate, opts);
}

export async function answerPlan(plan: VerdictPlan, generate: Generate, opts: RunOptions = {}): Promise<ComputedVerdict | null> {
  let computed: Computed | null = null;
  if (plan.kind === "literal") computed = computeLiteral(plan);
  else if (plan.kind === "distance") computed = computeDistance(plan);
  else {
    const fp = factsPrompt(plan);
    let reply = "";
    if (fp) {
      try {
        reply = await generate(fp.system, fp.user, fp.maxTokens);
      } catch {
        return null;
      }
    }
    if (plan.kind === "compare") {
      const need = [plan.a, plan.b].filter((e) => !e.given).map((e) => e.name);
      computed = computeCompare(plan, need.length ? parseFacts(reply, need, plan.q) : []);
    } else if (plan.kind === "threshold") {
      computed = computeThreshold(plan, parseFacts(reply, [plan.item], plan.q, plan.q === "count" ? ["count"] : undefined)[0] ?? null);
    } else if (plan.kind === "year") {
      computed = computeYear(plan, parseFacts(reply, [plan.subject], "year")[0] ?? null);
    } else if (plan.kind === "superlative") {
      computed = computeSuperlativeFrom(plan, reply);
    }
  }
  if (!computed) return null;
  const note = plan.kind === "literal" ? null : plan.kind === "distance" ? "Straight-line distances computed from the cities' coordinates." : CAVEAT;
  let text = `${computed.verdict}\n\n${factsBlock(computed.facts, note)}`;
  if (!opts.noSentences && plan.kind !== "literal" && plan.kind !== "distance") {
    try {
      const reply = await generate(EXPLAIN_SYSTEM, `${computed.verdict}\n${computed.facts.join("\n")}`, 80);
      const extra = constrainSentences(reply, `${computed.verdict} ${computed.facts.join(" ")}`);
      if (extra) text = `${text}\n\n${extra}`;
    } catch {
      // the verdict and the facts stand without them
    }
  }
  return { kind: computed.kind, text, verdict: computed.verdict, yes: computed.yes, winner: computed.winner, facts: computed.facts };
}
