/**
 * Country facts lookup (CF, coordinator arm on cut 3, 2026-10-04). English only.
 *
 * Why: the 4B misreads numbers in long context ("Japan vs Germany density", "Brazil plug type", "Tell me about Japan"), and the
 * Q450 oracle passages made country questions worse, not better (KNOWLEDGE-PACK-SIZING.md §3, E). So the numbers are not text
 * to read: a lookup puts one fact per line, with units, in a "Facts:" block that is shown first, and for a two-country numeric
 * comparison the code computes the ratio and the difference. The 4B then writes at most two sentences from those lines.
 *
 * Data: countryFacts.v1.json, Wikidata (CC0), 190+ sovereign states, built by arms/cf/build/build-cf-data.mjs. A field Wikidata
 * lacks is empty and never guessed; a slot with no data makes the lookup abstain (null), and the normal path answers.
 *
 * Fires only on: one country + a fact slot, one country + an overview cue, two countries + a numeric comparison, or "which
 * countries are bigger than X". Everything else (history and "why" questions, subnational places, homonyms without a country
 * cue, health, danger, venue, calculator and card questions, other languages) returns null.
 */
import table from "./countryFacts.v1.json";
import { isHealthQuestion, isPortugueseQuestion, isSpanishQuestion } from "./context";
import { isCardEmergency } from "./conditionCards";

export type CfSlot =
  | "capital" | "currency" | "population" | "area" | "density" | "languages" | "calling" | "driving"
  | "power" | "timezone" | "continent" | "neighbours" | "government" | "code";

export interface CountryFactsAnswer {
  kind: "country-facts";
  mode: "slot" | "overview" | "compare" | "list" | "reverse";
  countries: string[];
  slots: CfSlot[];
  /** The "Facts:" block, shown first (one fact per line, a computed verdict line for comparisons, source line last). */
  facts: string;
}

interface Currency { name: string; code?: string }
export interface CountryRow {
  qid: string;
  name: string;
  iso2?: string;
  capital?: string[];
  currencies?: Currency[];
  population?: number;
  populationYear?: number;
  areaKm2?: number;
  languages?: string[];
  calling?: string[];
  driving?: "left" | "right";
  plugs?: string[];
  voltage?: number[];
  timezones?: string[];
  continents?: string[];
  neighbours?: string[];
  headOfState?: string[];
  government?: string[];
}
const DATA = table as unknown as { source: string; retrieved: string; countries: CountryRow[] };
export const CF_RETRIEVED = DATA.retrieved;

/** Wikidata's label → the name people use. */
const DISPLAY: Record<string, string> = {
  "People's Republic of China": "China",
  "The Bahamas": "Bahamas",
  "The Gambia": "Gambia",
  "Federated States of Micronesia": "Micronesia",
};
/** Other names a question may use (lower-case, accents folded). Bare "korea", "congo", "america" are ambiguous and absent. */
const ALIASES: Record<string, string[]> = {
  "United States": ["united states of america", "usa", "u.s.a.", "u.s."],
  "United Kingdom": ["great britain", "britain", "uk", "u.k."],
  Netherlands: ["holland", "the netherlands"],
  "Czech Republic": ["czechia"],
  "Ivory Coast": ["cote d'ivoire", "cote divoire"],
  Myanmar: ["burma"],
  Eswatini: ["swaziland"],
  "Timor-Leste": ["east timor"],
  "Cape Verde": ["cabo verde"],
  "North Macedonia": ["macedonia"],
  Turkey: ["turkiye"],
  "Vatican City": ["the vatican", "vatican", "holy see"],
  "Democratic Republic of the Congo": ["drc", "dr congo", "d.r. congo", "congo-kinshasa", "congo kinshasa", "democratic republic of congo", "congo (kinshasa)"],
  "Republic of the Congo": ["congo-brazzaville", "congo brazzaville", "republic of congo", "congo republic", "congo (brazzaville)"],
  "South Korea": ["republic of korea", "s. korea"],
  "North Korea": ["dprk", "n. korea"],
  "United Arab Emirates": ["uae", "u.a.e.", "u.a.e", "the emirates"],
  "Saudi Arabia": ["ksa", "kingdom of saudi arabia"],
  "New Zealand": ["nz", "aotearoa"],
  "Saint Kitts and Nevis": ["st kitts and nevis", "st. kitts and nevis"],
  "Saint Lucia": ["st lucia", "st. lucia"],
  "Saint Vincent and the Grenadines": ["st vincent and the grenadines", "st. vincent and the grenadines"],
  "São Tomé and Príncipe": ["sao tome and principe"],
  Philippines: ["the philippines"],
  China: ["peoples republic of china", "mainland china"],
  Laos: ["lao pdr"],
  Palestine: ["state of palestine"],
  Taiwan: ["republic of china"],
  Russia: ["russian federation"],
  Syria: ["syrian arab republic"],
  Vietnam: ["viet nam"],
  Bolivia: ["plurinational state of bolivia"],
  Venezuela: ["bolivarian republic of venezuela"],
  Tanzania: ["united republic of tanzania"],
  Moldova: ["republic of moldova"],
  Iran: ["islamic republic of iran"],
};
/** "US" is the country only in capitals ("us" is a pronoun), so it is rewritten before anything is matched. */
const normaliseUS = (q: string) => q.replace(/(?<![\p{L}\p{N}.])US(?![\p{L}\p{N}.])/gu, "United States");

/** Typos and short forms of the slot words ("capitol", "currncy", "pop", "tz", "dial code"), rewritten to the words the patterns know. */
const CANON: [RegExp, string][] = [
  [/\bcapitols?\b/gi, "capital"],
  [/\b(?:currncy|curency|currancy|curreny|curency|currenc|currnecy|currecy|cuurency)\b/gi, "currency"],
  [/\b(?:pop|populaton|populatoin|popullation|poplation)\b(?!\s+(?:music|culture|star|song|songs|art|quiz|up|corn|tart|tarts))/gi, "population"],
  [/\b(?:ppl|peeps)\b/gi, "people"],
  [/\bnum(?:ber)?\.?\s+of\s+(?:ppl|people)\b/gi, "number of people"],
  [/\btz\b/gi, "time zone"],
  [/\btime\s*zone(s)\b/gi, "time zone$1"],
  [/\b(?:dial|dialing|dialling|phone|international|country)\s+code\b/gi, "calling code"],
  [/\b(?:langs?|languaje|langauges?|lanugages?)\b/gi, "languages"],
  [/\b(?:neighbors|neighbours|neighbor|neighbour)\b/gi, "neighbours"],
  [/\b(?:continet|contintent)\b/gi, "continent"],
  [/\b(?:volts|mains\s+power|power\s+(?:plug|socket|outlet)s?)\b/gi, "voltage plug"],
];
const canon = (q: string) => CANON.reduce((t, [re, to]) => t.replace(re, to), q);

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘`]/g, "'");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Country extends CountryRow { display: string }
let built: { list: Country[]; byForm: Map<string, Country>; nameRe: RegExp; ctry: string } | null = null;
function index() {
  if (built) return built;
  const list: Country[] = DATA.countries.map((c) => ({ ...c, display: DISPLAY[c.name] ?? c.name }));
  const byForm = new Map<string, Country>();
  const add = (form: string, c: Country) => {
    const f = fold(form);
    if (!byForm.has(f)) byForm.set(f, c);
  };
  for (const c of list) {
    add(c.display, c);
    if (c.name !== c.display) add(c.name, c);
    for (const a of ALIASES[c.display] ?? ALIASES[c.name] ?? []) add(a, c);
  }
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map(escape);
  const nameRe = new RegExp(`(?<![\\p{L}\\p{N}-])(?:${forms.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  // The country phrase inside a slot pattern: an optional "the", "country of", "republic of", then a name.
  const ctry = `(?:the\\s+)?(?:country\\s+of\\s+)?(?:(?:${forms.join("|")}))(?![\\p{L}\\p{N}])`;
  built = { list, byForm, nameRe, ctry };
  return built;
}

/** Wikidata's own rows, for tools (the review sample, the tests). */
export function countryRows(): readonly CountryRow[] {
  return DATA.countries;
}
export function countryByName(name: string): CountryRow | null {
  return index().byForm.get(fold(name)) ?? null;
}

// --- Which country does the question mean? --------------------------------------------------------------------------------

interface Mention { c: Country; start: number; end: number; form: string }

/** Context that makes a name something else: "New Mexico", "guinea pig", "Michael Jordan", "bone china", "Panama Canal". */
const NOT_THE_COUNTRY: Record<string, { before?: RegExp; after?: RegExp; anywhere?: RegExp }> = {
  mexico: { before: /\bnew\s+$/ },
  guinea: { before: /\b(?:new|equatorial)\s+$/, after: /^\s*[- ]?\s*(?:pigs?|fowl|worms?|hens?|bissau)\b/ },
  ireland: { before: /\bnorthern\s+$/ },
  samoa: { before: /\bamerican\s+$/ },
  jordan: {
    before: /\b(?:michael|air|barbara|neil|eric|michael b\.?|jim|joe|katie|king|queen|prince|princess)\s+$/,
    after: /^\s*(?:b\.?\s+peterson|peele|belfort|\d|retro|river|valley|rapids|[a-z]+\s+(?:shoes|sneakers))\b|^\s*(?:peterson|belfort|spieth|henderson|poole|clarkson)\b/,
    anywhere: /\b(?:nba|bulls|basketball|sneakers?|shoes?|air jordans?|jordan\s+\d|jumpman|river\s+jordan|jordan river|dead sea scrolls)\b/,
  },
  turkey: {
    anywhere: /\b(?:cook|cooking|cooked|roast|roasting|thanksgiving|recipe|recipes|bird|birds|meat|sandwich|sandwiches|bacon|bake|baking|oven|brine|brining|stuffing|leftovers?|breast|drumstick|gobble|trot|cold turkey|deli|defrost|thaw|thawing|carve|carving|fry|fried|frying|smoke|smoked|smoking|farm|farming|vulture|hunt|hunting|wild turkey|ground turkey|gravy|cranberry)\b/,
  },
  chad: {
    before: /\b(?:my friend|friend|named|called|hi|hey|dear|brother|guy|dude|mr\.?|name is|i am|i'm|it's)\s+$/,
    after: /^\s+(?:[a-z]+\s+)?(?:smith|kroeger|michael|le clos|ochocinco|johnson|gadya|and (?:i|my|his|her|me))\b/,
  },
  china: {
    before: /\b(?:bone|fine|fine bone|good|fancy|antique|vintage|wedding|blue|white|English|chinese|translated)\s+$/i,
    after: /^\s*(?:cabinet|cabinets|plates?|dishes|dinnerware|teapots?|tea set|tea sets|cups?|patterns?|syndrome|shop|set|sets|closet|hutch|town)\b/,
    anywhere: /\b(?:bone china|fine china|china cabinet|china plates?|china set|dinnerware|china pattern|chinatown|china shop)\b/,
  },
  niger: { after: /^\s*(?:river|delta|basin|[- ]congo)\b/ },
  panama: { after: /^\s*(?:canal|hat|hats|papers|city|jack|red|disease|scandal)\b/ },
  chile: { after: /^\s*(?:peppers?|con|sauce|relleno|verde|powder|oil|rellenos|dogs?|cheese)\b/, before: /\b(?:green|red|hatch|new mexico)\s+$/ },
  india: { after: /^\s*(?:pale|ink|paper|rubber|tonic|gate|house)\b/ },
  cuba: { after: /^\s*(?:libre|gooding)\b/ },
  brazil: { after: /^\s*nuts?\b/ },
  peru: { after: /^\s*(?:balsam)\b/ },
  georgia: {},
  iceland: { after: /^\s*(?:supermarket|foods?|frozen|stores?|ltd|plc|rating)\b/ },
  lebanon: { after: /^\s*(?:bologna)\b/ },
  malta: { after: /^\s*(?:drink|beer)\b/ },
  cyprus: { after: /^\s*(?:hill|tree)\b/ },
  swiss: {},
};

const GEORGIA_COUNTRY = /\b(?:country of georgia|georgia,? the country|republic of georgia|tbilisi|caucasus|batumi|georgian lari|lari\b|south caucasus|former soviet|soviet|armenia|azerbaijan|black sea)\b/;
const GEORGIA_STATE = /\b(?:state of georgia|georgia state|atlanta|savannah|peach|peaches|usa|u\.s\.|united states|america|american|us\b|county|bulldogs?|georgia tech|uga|augusta|macon|gators)\b/;

function mentions(q: string, original: string): Mention[] {
  const { byForm, nameRe } = index();
  const f = fold(q);
  const out: Mention[] = [];
  nameRe.lastIndex = 0;
  for (let m = nameRe.exec(f); m; m = nameRe.exec(f)) {
    const form = m[0];
    const c = byForm.get(form);
    if (!c) continue;
    const key = form.replace(/^the\s+/, "");
    const rule = NOT_THE_COUNTRY[key];
    const before = f.slice(Math.max(0, m.index - 24), m.index);
    const after = f.slice(m.index + form.length, m.index + form.length + 28);
    if (rule) {
      if (rule.before && (rule.before.test(before) || (rule.before.flags.includes("i") && rule.before.test(original.slice(Math.max(0, m.index - 24), m.index))))) continue;
      if (rule.after && rule.after.test(after)) continue;
      if (rule.anywhere && rule.anywhere.test(f)) continue;
    }
    // "Chad" the person: a capitalised surname right after.
    if (key === "chad" && /^\s+[A-Z][a-z]+\b/.test(original.slice(m.index + form.length)) && !/^\s+(?:Is|Was|Has|Does|Did|Are|The|In|And|Or|Vs)\b/.test(original.slice(m.index + form.length))) continue;
    if (key === "georgia") {
      if (GEORGIA_STATE.test(f) && !/\b(?:country of georgia|georgia,? the country|republic of georgia|tbilisi|caucasus)\b/.test(f)) continue;
      if (!GEORGIA_COUNTRY.test(f)) continue; // ambiguous: the normal path answers
    }
    out.push({ c, start: m.index, end: m.index + form.length, form });
  }
  return out;
}

// --- Gates ----------------------------------------------------------------------------------------------------------------

/** History, "why", the future, other topics: a fact lookup is not the answer. */
const OFF_TOPIC =
  /\b(?:why|how\s+did|how\s+come|history|historical|historically|former|formerly|used\s+to|ancient|medieval|colonial|colonized|colonised|ottoman|soviet|empire|invade[sd]?|invasion|war|wars|battle|treaty|revolution|independence\s+day|will\s+be|by\s+20[2-9]\d|forecast|projected|projection|growth|growing|shrinking|decline|declining|trend|pyramid|gdp|economy|economic|richer|poorer|wealth|military|army|politic\w*|election|culture|cultural|cuisine|food|dish|dishes|religion|famous|hotel|hotels|hostel|restaurant|restaurants|cafe|cafes|bar|bars|pub|museum|museums|beach|beaches|near\s+me|nearby|best|cheapest|worst|safe|safer|safest|safety|danger|dangerous|unsafe|crime|scam|scams|terror\w*|advisory|warning|vaccin\w*|disease|diseases|malaria|covid|earthquake|flood|volcano|hurricane|tsunami|poison\w*|emergency|convert|conversion|exchange\s+rate|how\s+much\s+is|worth|calculate|cost\s+of\s+living|salary|salaries|tax|taxes)\b|\b(?:1[0-9]{3}|20[0-4][0-9])\b/;

/** The question is not in the slot's present tense or is about something the slot word also names. */
const SLOT_FALSE_FRIENDS = /\b(?:capital\s+(?:gains?|market|markets|punishment|crime|offense|letters?|investment|expenditure|flight|control)|area\s+code|zip\s+code|shoe\s+size|file\s+size|font\s+size|currency\s+(?:pair|trading|market|crisis)|language\s+model|programming\s+language|learn(?:ing)?|translate|translation|how\s+do\s+(?:you|i)\s+say)\b/;

function eligible(q: string): boolean {
  if (!q || q.length > 260) return false;
  if (isPortugueseQuestion(q) || isSpanishQuestion(q)) return false;
  if (isHealthQuestion(q) || isCardEmergency(q)) return false;
  if (OFF_TOPIC.test(q.toLowerCase()) || SLOT_FALSE_FRIENDS.test(q.toLowerCase())) return false;
  return true;
}

// --- Slot patterns --------------------------------------------------------------------------------------------------------

const SLOT_NOUN: [CfSlot, string][] = [
  ["capital", "capital(?:\\s+city)?"],
  ["currency", "(?:national\\s+)?currency|money"],
  ["density", "population\\s+density|density"],
  ["population", "population|number\\s+of\\s+(?:people|inhabitants|residents)"],
  ["area", "(?:total\\s+|land\\s+|surface\\s+)?area|size"],
  ["languages", "(?:official\\s+)?languages?"],
  ["calling", "(?:calling|dialing|dialling|phone|telephone|international\\s+dialing)\\s+(?:code|prefix)|country\\s+code"],
  ["driving", "driving\\s+side|side\\s+of\\s+the\\s+road"],
  ["power", "plug(?:\\s+types?)?|plugs?|sockets?|outlets?|voltage|power\\s+adapter|adapter|adaptor|mains(?:\\s+(?:voltage|frequency))?"],
  ["timezone", "time\\s*zones?"],
  ["continent", "continent"],
  ["neighbours", "neighbou?rs|neighbou?ring\\s+countries|borders"],
  ["government", "(?:form\\s+of\\s+)?government|head\\s+of\\s+state"],
];
const NOUN_ANY = SLOT_NOUN.map(([, n]) => `(?:${n})`).join("|");
const nounSlot = (s: string): CfSlot | null => {
  for (const [slot, n] of SLOT_NOUN) if (new RegExp(`^(?:${n})$`, "i").test(s.trim())) return slot;
  return null;
};

let slotPatterns: [CfSlot, RegExp][] | null = null;
/** Words that may sit between a slot noun and "of/in <country>" ("the currency they use in Japan"); a place name never can. */
const FILL = "(?:\\s+(?:is|are|do|does|they|people|locals|used|use|uses|spoken|speak|official|national|the|a|an|that|which|should|i|we|you|bring|take|need|needed|required|for|travelers|tourists|visitors|can|will|my|total|current|estimated))*";
function patterns(): [CfSlot, RegExp][] {
  if (slotPatterns) return slotPatterns;
  const C = index().ctry;
  const P = (s: string) => new RegExp(s.replace(/CTRY/g, C).replace(/FILL/g, FILL), "iu");
  slotPatterns = [
    ["capital", P("\\bcapital(?:\\s+city)?\\s+of\\s+CTRY")],
    ["capital", P("\\bCTRY(?:'s|s')?\\s+capital(?:\\s+city)?\\b(?!\\s+(?:gains?|market|punishment))")],
    ["currency", P("\\b(?:currency|money)FILL\\s+(?:of|in|for|to|at)\\s+CTRY")],
    ["currency", P("\\b(?:currency|money)\\s+(?:does|do|did|is|are)\\s+CTRY")],
    ["currency", P("\\bCTRY(?:'s|s')?\\s+(?:national\\s+|official\\s+)?currency\\b")],
    ["density", P("\\bpopulation\\s+density\\b(?:\\s+(?:is|are|of|in|for|the))*\\s*(?:of|in|for)?\\s*CTRY")],
    ["density", P("\\bdensity\\s+of\\s+CTRY")],
    ["density", P("\\bhow\\s+(?:densely\\s+populated|dense|crowded)\\s+is\\s+CTRY")],
    ["density", P("\\bCTRY(?:'s|s')?\\s+population\\s+density\\b")],
    ["population", P("\\b(?:the\\s+)?population(?!\\s+density)FILL\\s+(?:of|in)\\s+CTRY")],
    ["population", P("\\bCTRY(?:'s|s')?\\s+(?:total\\s+|current\\s+)?population\\b(?!\\s+density)")],
    ["population", P("\\bhow\\s+many\\s+(?:people|inhabitants|residents|humans)\\s+(?:live|are\\s+there|reside|dwell|lives)\\s+(?:in|within)\\s+CTRY")],
    ["population", P("\\bhow\\s+many\\s+(?:people|inhabitants|residents)\\s+(?:does|do)\\s+CTRY\\s+have")],
    ["population", P("\\bhow\\s+(?:populous|populated)\\s+is\\s+CTRY")],
    ["area", P("\\b(?:total\\s+|land\\s+|surface\\s+)?area\\s+of\\s+CTRY")],
    ["area", P("\\bsize\\s+of\\s+CTRY")],
    ["area", P("\\bCTRY(?:'s|s')?\\s+(?:total\\s+|land\\s+|surface\\s+)?(?:area|size)\\b")],
    ["area", P("\\bhow\\s+(?:big|large)\\s+is\\s+CTRY")],
    ["area", P("\\bhow\\s+many\\s+(?:square\\s+)?(?:km²|km2|km|kilomet\\w+|miles|sq\\.?\\s*(?:km|mi))\\s+(?:is|does)\\s+CTRY")],
    ["languages", P("\\b(?:official\\s+)?languages?FILL\\s+(?:of|in|spoken\\s+in)\\s+CTRY")],
    ["languages", P("\\bwhat\\s+do\\s+(?:they|people)\\s+speak\\s+in\\s+CTRY")],
    ["languages", P("\\bCTRY(?:'s|s')?\\s+(?:official\\s+)?languages?\\b")],
    ["calling", P("\\b(?:calling|dialing|dialling|phone|telephone)\\s+(?:code|prefix)FILL\\s+(?:of|for|in)\\s+CTRY")],
    ["calling", P("\\bCTRY(?:'s|s')?\\s+(?:calling|dialing|dialling|phone|telephone)\\s+(?:code|prefix)")],
    ["driving", P("\\b(?:which|what)\\s+side\\s+of\\s+the\\s+(?:road|street)\\b[^?.!]{0,40}?\\bCTRY")],
    ["driving", P("\\bdrive\\s+on\\s+the\\s+(?:left|right)\\b[^?.!]{0,30}?\\bin\\s+CTRY")],
    ["driving", P("\\bCTRY\\b[^?.!]{0,30}?\\b(?:left|right)[- ]hand(?:ed)?\\s+(?:drive|traffic)")],
    ["driving", P("\\bdriving\\s+side\\s+(?:of|in)\\s+CTRY")],
    ["power", P("\\b(?:plug|plugs|outlet|outlets|socket|sockets|adapter|adaptor|voltage|mains)(?:\\s+(?:types?|adapters?|adaptors?|and\\s+voltage|voltage))*FILL\\s+(?:in|for|to|of)\\s+CTRY")],
    ["power", P("\\b(?:plugs?|outlets?|sockets?|voltage|mains|adapters?|adaptors?)\\b[^?.!;]{0,25}\\b(?:does|do)\\s+CTRY\\s+use")],
    ["power", P("\\bCTRY(?:'s|s')?\\s+(?:plug|plugs|outlet|outlets|socket|sockets|voltage|mains)")],
    ["power", P("\\bdoes\\s+CTRY\\s+use\\s+(?:110|120|220|230|240)")],
    ["timezone", P("\\btime\\s*zones?FILL\\s+(?:of|in|is)\\s+CTRY")],
    ["timezone", P("\\bwhat\\s+time\\s*zone\\s+is\\s+CTRY\\s+in")],
    ["timezone", P("\\btime\\s*zones?\\s+(?:does|do)\\s+CTRY")],
    ["timezone", P("\\bCTRY(?:'s|s')?\\s+time\\s*zones?")],
    ["continent", P("\\b(?:which|what)\\s+continent\\s+(?:is|does)\\s+CTRY")],
    ["continent", P("\\bCTRY\\s+is\\s+in\\s+(?:which|what)\\s+continent")],
    ["continent", P("\\bin\\s+(?:which|what)\\s+continent\\s+is\\s+CTRY")],
    ["continent", P("\\bwhere\\s+is\\s+CTRY(?:\\s+located)?\\s*[?.!]*\\s*$")],
    ["neighbours", P("\\b(?:which|what)\\s+countries\\s+(?:border|neighbou?r|surround|share\\s+a\\s+border\\s+with)\\s+CTRY")],
    ["neighbours", P("\\bneighbou?rs?\\s+of\\s+CTRY")],
    ["neighbours", P("\\bhow\\s+many\\s+countries\\s+(?:border|neighbou?r)\\s+CTRY")],
    ["neighbours", P("\\bwho\\s+borders\\s+CTRY")],
    ["neighbours", P("\\bcountries\\s+(?:next\\s+to|bordering|around)\\s+CTRY")],
    ["neighbours", P("\\bborder(?:ing)?\\s+countries\\s+of\\s+CTRY")],
    ["government", P("\\bis\\s+CTRY\\s+(?:a|an)\\s+(?:monarchy|republic|kingdom|democracy)")],
    ["government", P("\\b(?:monarchy|kingdom)\\s+or\\s+(?:a\\s+)?(?:republic|monarchy)\\b[^?.!]{0,10}\\bCTRY")],
    ["government", P("\\bhead\\s+of\\s+state\\b[^?.!]{0,20}?\\b(?:of|in)\\s+CTRY")],
    ["government", P("\\bdoes\\s+CTRY\\s+have\\s+(?:a|an)\\s+(?:king|queen|president|monarch|emperor|prime\\s+minister)")],
    ["code", P("\\b(?:iso\\s+)?country\\s+code\\s+(?:of|for)\\s+CTRY")],
  ];
  return slotPatterns;
}

/** "capital, currency and population of Brazil" / "Japan: capital, currency" */
function listSlots(q: string): CfSlot[] {
  const C = index().ctry;
  const noun = `(?:${NOUN_ANY})`;
  const list = `(${noun}(?:\\s*(?:,|and|&)\\s*(?:and\\s+)?(?:the\\s+)?${noun})+)`;
  const lead = "(?:what(?:'s|\\s+is|\\s+are)\\s+)?(?:the\\s+)?";
  const tries = [
    new RegExp(`^\\s*${lead}${list}\\s+(?:of|in|for)\\s+${C}\\s*[?.!]*\\s*$`, "iu"),
    new RegExp(`^\\s*(?:tell\\s+me\\s+|give\\s+me\\s+|list\\s+)(?:the\\s+)?${list}\\s+(?:of|in|for)\\s+${C}\\s*[?.!]*\\s*$`, "iu"),
    new RegExp(`^\\s*${C}(?:'s)?\\s*[:\\-,]?\\s*${list}\\s*[?.!]*\\s*$`, "iu"),
  ];
  for (const re of tries) {
    const m = fold(q).match(re);
    if (!m) continue;
    const slots = [...new Set(m[1].split(/\s*(?:,|\band\b|&)\s*/i).map((p) => nounSlot(p.replace(/^(?:and|the)\s+/i, ""))).filter(Boolean) as CfSlot[])];
    if (slots.length) return slots;
  }
  return [];
}

/** "Japan population", "Brazil plug type": a country and one slot noun, nothing else. */
function terseSlot(q: string): CfSlot[] {
  const C = index().ctry;
  const m = fold(q).match(new RegExp(`^\\s*${C}(?:'s)?\\s*[:\\-]?\\s*(${NOUN_ANY})\\s*[?.!]*\\s*$`, "iu"));
  const s = m ? nounSlot(m[1]) : null;
  return s ? [s] : [];
}

/** Cues that name the country as their object: "tell me about Japan", "overview of Singapore", "key facts about Montenegro". */
const OVERVIEW_BEFORE =
  "(?:tell\\s+me\\s+(?:a\\s+(?:little|bit)\\s+)?(?:something\\s+|more\\s+|everything\\s+)?about|what\\s+can\\s+you\\s+tell\\s+me\\s+about|overview\\s+(?:of|on)|(?:quick\\s+|brief\\s+)?(?:summary|rundown|snapshot|profile|introduction|intro)\\s+(?:of|on|to)|essentials\\s+(?:on|of|about)|(?:key|basic|quick|main|fast|essential|interesting)\\s+(?:facts|info|information|details)\\s+(?:about|on|of)|facts\\s+(?:about|on)|info(?:rmation)?\\s+(?:about|on)|describe|what\\s+should\\s+i\\s+know\\s+about|(?:i\\s+want\\s+to\\s+know|i\\s+would\\s+like\\s+to\\s+know|can\\s+you\\s+give\\s+me)\\s+(?:the\\s+)?(?:basics|essentials|basic\\s+facts)\\s+(?:about|on|of)|(?:the\\s+)?basics\\s+(?:about|on|of)|country\\s+profile\\s+(?:of|for))";
/** What may follow the country in an overview question: the end, a colon or comma list of asks, or a softener. */
const OVERVIEW_AFTER = "(?=\\s*(?:$|[?.!:;,]|please\\b|briefly\\b|in\\s+brief\\b|quickly\\b|in\\s+a\\s+nutshell\\b|for\\s+me\\b))";
let overviewRes: RegExp[] | null = null;
function overviewPatterns(): RegExp[] {
  if (overviewRes) return overviewRes;
  const C = index().ctry;
  overviewRes = [
    new RegExp(`\\b${OVERVIEW_BEFORE}\\s+${C}${OVERVIEW_AFTER}`, "iu"),
    new RegExp(`\\b${C}\\s+(?:overview|profile|essentials|key\\s+facts|quick\\s+facts|basic\\s+facts|summary)${OVERVIEW_AFTER}`, "iu"),
  ];
  return overviewRes;
}

// --- Rendering ------------------------------------------------------------------------------------------------------------

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");
const fmt2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
const SQMI = 0.386102;
const ord = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};
const list = (xs: string[], max = 6) => (xs.length > max ? `${xs.slice(0, max).join(", ")} and ${xs.length - max} more` : xs.join(", "));
const density = (c: CountryRow) => (c.population && c.areaKm2 ? c.population / c.areaKm2 : undefined);

/** 1 = largest. Among the sovereign states in the table that have the field. */
export function rankOf(field: "population" | "areaKm2" | "density", c: CountryRow): { rank: number; of: number } | null {
  const val = (x: CountryRow) => (field === "density" ? density(x) : x[field]);
  const v = val(c);
  if (v === undefined) return null;
  const all = index().list.map(val).filter((x): x is number => x !== undefined);
  return { rank: all.filter((x) => x > v).length + 1, of: all.length };
}

function slotLines(c: Country, slot: CfSlot, withRank: boolean): string[] {
  const n = c.display;
  switch (slot) {
    case "capital":
      return c.capital?.length ? [`${n}, capital: ${c.capital.join(" and ")}`] : [];
    case "currency":
      return c.currencies?.length ? [`${n}, currency: ${c.currencies.map((x) => (x.code ? `${x.name} (${x.code})` : x.name)).join(", ")}`] : [];
    case "population": {
      if (c.population === undefined) return [];
      const out = [`${n}, population: ${fmt(c.population)} people${c.populationYear ? ` (${c.populationYear})` : ""}`];
      const r = withRank ? rankOf("population", c) : null;
      if (r) out.push(`${n}, population rank: ${ord(r.rank)} of ${r.of} countries in the table (1 = most people)`);
      return out;
    }
    case "area": {
      if (c.areaKm2 === undefined) return [];
      const out = [`${n}, area: ${fmt(c.areaKm2)} km² (${fmt(c.areaKm2 * SQMI)} sq mi)`];
      const r = withRank ? rankOf("areaKm2", c) : null;
      if (r) out.push(`${n}, area rank: ${ord(r.rank)} of ${r.of} countries in the table (1 = largest)`);
      return out;
    }
    case "density": {
      const d = density(c);
      if (d === undefined) return [];
      return [`${n}, population density: ${fmt1(d)} people per km² (computed: ${fmt(c.population!)} people ÷ ${fmt(c.areaKm2!)} km²)`];
    }
    case "languages":
      // Wikidata lists dozens of regional official languages for a few countries in no useful order: no line rather than a misleading one.
      return c.languages?.length && c.languages.length <= 8 ? [`${n}, official languages: ${c.languages.join(", ")}`] : [];
    case "calling":
      return c.calling?.length ? [`${n}, calling code: ${c.calling.map((x) => (x.startsWith("+") ? x : `+${x}`)).join(", ")}`] : [];
    case "driving":
      return c.driving ? [`${n}, driving side: ${c.driving}`] : [];
    case "power": {
      const out: string[] = [];
      if (c.plugs?.length) out.push(`${n}, electrical plug types: ${c.plugs.join(", ")}`);
      if (c.voltage?.length) out.push(`${n}, mains voltage: ${c.voltage.map((v) => `${v} V`).join(" or ")}`);
      return out;
    }
    case "timezone":
      return c.timezones?.length ? [`${n}, time zones: ${list(c.timezones, 5)}`] : [];
    case "continent":
      return c.continents?.length ? [`${n}, continent: ${c.continents.join(" and ")}`] : [];
    case "neighbours":
      return c.neighbours?.length ? [`${n}, neighbouring countries (Wikidata "shares border with"): ${list(c.neighbours.map((x) => DISPLAY[x] ?? x), 12)}`] : [];
    case "government": {
      const out: string[] = [];
      const forms = (c.government ?? []).filter((x) => x !== "decentralization");
      if (forms.length) out.push(`${n}, form of government (Wikidata): ${list(forms, 4)}`);
      if (c.headOfState?.length) out.push(`${n}, head of state office: ${c.headOfState.map((x) => x[0].toUpperCase() + x.slice(1)).join(", ")}`);
      return out;
    }
    case "code":
      return [...(c.iso2 ? [`${n}, ISO 3166-1 alpha-2 code: ${c.iso2}`] : []), ...slotLines(c, "calling", false)];
  }
}

const OVERVIEW_SLOTS: CfSlot[] = ["capital", "continent", "population", "area", "languages", "currency", "calling", "driving", "power", "timezone", "neighbours", "government"];

const sourceLine = () => `Wikidata, ${DATA.retrieved}`;
const block = (lines: string[]) => `Facts:\n${lines.map((l) => `- ${l}`).join("\n")}\n${sourceLine()}`;

/** The computed verdict for two countries on one numeric field: ratio and difference, from the table's two numbers. */
export function compareLine(a: CountryRow, b: CountryRow, slot: "population" | "area" | "density"): string | null {
  const A = a as Country, B = b as Country;
  const na = A.display ?? a.name, nb = B.display ?? b.name;
  const va = slot === "population" ? a.population : slot === "area" ? a.areaKm2 : density(a);
  const vb = slot === "population" ? b.population : slot === "area" ? b.areaKm2 : density(b);
  if (va === undefined || vb === undefined || va <= 0 || vb <= 0) return null;
  const [big, small, vBig, vSmall] = va >= vb ? [na, nb, va, vb] : [nb, na, vb, va];
  const ratio = fmt2(vBig / vSmall);
  const diff = vBig - vSmall;
  const lead = "Verdict (computed from these figures): ";
  if (slot === "population") return `${lead}${big} has more people than ${small}: ratio ${ratio} to 1, difference ${fmt(diff)} people.`;
  if (slot === "area") return `${lead}${big} is larger than ${small} by area: ratio ${ratio} to 1, difference ${fmt(diff)} km².`;
  return `${lead}${big} is more densely populated than ${small}: ${ratio} times as dense, difference ${fmt1(diff)} people per km².`;
}

// --- The lookup -----------------------------------------------------------------------------------------------------------

function uniqueCountries(ms: Mention[]): Country[] {
  const seen = new Set<string>(), out: Country[] = [];
  for (const m of ms) if (!seen.has(m.c.qid)) (seen.add(m.c.qid), out.push(m.c));
  return out;
}

function numericCompareSlots(q: string): ("population" | "area" | "density")[] {
  const f = q.toLowerCase();
  if (/\b(?:densit\w*|densely|dense|denser|crowded)\b/.test(f)) return ["density"];
  const out: ("population" | "area" | "density")[] = [];
  if (/\b(?:population|populous|populated|people|inhabitants|residents)\b/.test(f)) out.push("population");
  if (/\b(?:bigger|larger|smaller|biggest|largest|big|large|size|area|square|km|kilomet\w+|sq\.?\s*mi|miles)\b/.test(f)) out.push("area");
  return out;
}
const COMPARE_WORD = /\b(?:than|or|vs\.?|versus|compared\s+(?:to|with)|compare|and|between|bigger|larger|smaller|more|fewer|less|denser|which)\b/;

export function countryFacts(query: string): CountryFactsAnswer | null {
  if (!eligible(query)) return null;
  const q = normaliseUS(query.trim());
  const ms = mentions(q, q);
  if (!ms.length) return null;
  const cs = uniqueCountries(ms);
  if (cs.length > 2) return null;
  const f = fold(q);

  // Two countries: a numeric comparison only.
  if (cs.length === 2) {
    const slots = numericCompareSlots(q);
    if (!slots.length || !COMPARE_WORD.test(f)) return null;
    // Both must be asked about, not one of them inside another phrase ("population of Paris, France vs Germany" has Paris).
    const lines: string[] = [];
    const used: CfSlot[] = [];
    for (const s of slots) {
      const rows = cs.flatMap((c) => slotLines(c, s, false));
      if (rows.length !== (s === "density" ? 2 : 2)) return null; // a field missing for one of them: the normal path
      lines.push(...rows);
      const v = compareLine(cs[0], cs[1], s);
      if (!v) return null;
      lines.push(v);
      used.push(s);
    }
    return { kind: "country-facts", mode: "compare", countries: cs.map((c) => c.display), slots: used, facts: block(lines) };
  }

  const c = cs[0];

  // "Which countries are bigger than India (by area)?" / "…have more people than…"
  const lm = f.match(new RegExp(`\\b(?:which|what)\\s+countries\\s+(?:are|is|have|has)\\s+(?:a\\s+)?(?:bigger|larger|more\\s+populous|more\\s+people|a\\s+bigger\\s+population|a\\s+larger\\s+population|more\\s+inhabitants)(?:\\s+(?:in\\s+)?(?:area|size|population))?\\s+than\\s+${index().ctry}`, "iu"));
  if (lm) {
    const pop = /\b(?:populous|people|population|inhabitants)\b/.test(lm[0]);
    const field = pop ? "population" : "areaKm2";
    const v = c[field];
    if (v === undefined) return null;
    const bigger = index().list.filter((x) => x.qid !== c.qid && (x[field] ?? 0) > v).sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0));
    if (!bigger.length || bigger.length > 15) return null;
    const unit = pop ? "people" : "km²";
    const lines = [
      ...slotLines(c, pop ? "population" : "area", true).slice(0, 1),
      `Countries in the table with ${pop ? "more people" : "a larger area"} than ${c.display} (${bigger.length}): ${bigger.map((x) => `${x.display} (${fmt(x[field]!)} ${unit})`).join(", ")}`,
    ];
    return { kind: "country-facts", mode: "list", countries: [c.display], slots: [pop ? "population" : "area"], facts: block(lines) };
  }

  // The slot patterns need the country phrase to be the slot's own subject ("population of Tokyo, Japan" is not Japan's).
  let slots: CfSlot[] = [];
  const ps = patterns();
  const hit = new Set<CfSlot>();
  for (const [slot, re] of ps) if (re.test(f)) hit.add(slot);
  slots = [...new Set([...hit, ...listSlots(q)])];
  if (!slots.length) slots = terseSlot(q);
  // "I'm going to Brazil, what plug adapter do I need?": a power word and one country, in either order.
  if (!slots.length && /\b(?:plugs?|outlets?|sockets?|adapters?|adaptors?|voltage)\b/.test(f) && /\b(?:need|use|uses|work|works|bring|buy|which|what|do i|does)\b/.test(f) && f.split(/\s+/).length <= 16) slots = ["power"];
  // "population of Tokyo, Japan": a place named right before the country, so the subject is not the country.
  if (slots.length && /\b(?:of|in|for|at)\s+[a-z][a-z .'-]{1,30},\s*(?:the\s+)?$/.test(f.slice(0, ms[0].start))) return null;

  if (slots.length) {
    const lines = slots.flatMap((s) => slotLines(c, s, slots.length === 1));
    if (!lines.length) return null;
    return { kind: "country-facts", mode: "slot", countries: [c.display], slots, facts: block(lines) };
  }

  // Overview: "Tell me about Japan", "Give me the essentials on Kenya: its capital…"
  if (overviewPatterns().some((re) => re.test(f)) && !/,\s*$/.test(f.slice(0, ms[0].start)) && f.split(/\s+/).length <= 40) {
    // A subject that is more than the country ("the economy of", "the people of") is not an overview.
    if (/\b(?:the\s+)?(?:people|economy|cities|rivers|mountains|animals|language|history|food|culture|weather|climate|flag|anthem|religion)\s+(?:of|in)\s+/.test(f)) return null;
    if (/^'s?\s+\w/.test(f.slice(ms[0].end))) return null;
    const lines = OVERVIEW_SLOTS.flatMap((s) => slotLines(c, s, false));
    if (lines.length < 3) return null;
    return { kind: "country-facts", mode: "overview", countries: [c.display], slots: OVERVIEW_SLOTS, facts: block(lines) };
  }
  return null;
}

// --- The 4B's part --------------------------------------------------------------------------------------------------------

/** System message for the 4B: at most two sentences, from the Facts block only. */
export const CF_INSTRUCTION =
  "You answer a question about a country from a Facts block that was looked up for you. " +
  "Write at most 2 short sentences. Use only the facts in the block: do not add any number, name, date or claim that is not there. " +
  "Give the figures exactly as written, with their units. If a Verdict line is given, state its result. " +
  "Do not repeat the whole block, do not mention Wikidata, and do not write citations or lists.";

export function cfUserMessage(query: string, facts: string): string {
  return `${facts}\n\nQuestion: ${query.trim()}\n\nAnswer in at most 2 sentences, using only the facts above.`;
}

/**
 * The model's sentences, held to the facts: at most two sentences, no [n] citations, and a sentence with a number that is not in
 * the facts block is dropped. Empty when nothing is left (the Facts block then stands alone).
 */
export function constrainToFacts(text: string, facts: string): string {
  const clean = text.replace(/\[\d+\]/g, "").replace(/\s+([.,;!?])/g, "$1").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const sentences = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const known = (facts.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
  const scale = (n: number, unit: string | undefined) => (/^b/i.test(unit ?? "") ? n * 1e9 : /^m/i.test(unit ?? "") ? n * 1e6 : /^t/i.test(unit ?? "") ? n * 1e3 : n);
  const ok = (s: string) =>
    [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)(?:\s*(million|billion|thousand|m\b|bn\b))?/gi)].every((m) => {
      const n = scale(Number(m[1].replace(/,/g, "")), m[2]);
      return !Number.isFinite(n) || (Number.isInteger(n) && n <= 12) || known.some((k) => Math.abs(k - n) <= Math.max(0.01 * k, 0.5));
    });
  return sentences.filter(ok).slice(0, 2).join(" ");
}
