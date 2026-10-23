/**
 * Travel distance between two cities, computed offline (Anvil, 2026-10-03; V-exact "How far is it to walk from Paris to
 * Rome and back?": the 4B answered "~1,200 km… not feasible", judge 0.29; even with the distance in its context it would
 * not compute the round trip or the time). English only.
 *
 * Both places must resolve in the bundled city table (worldCities.v1.json: GeoNames cities15000, the 6,000 most populous
 * cities, CC BY 4.0); otherwise null and the question takes the normal path. The answer is always labelled an estimate:
 * straight-line (great-circle) distance from coordinates, times a stated route factor for walking, cycling or driving. It
 * never claims a real road or trail distance, which it can't know.
 */
import table from "./worldCities.v1.json";
import { countryName, nearestRegionName, regionCue, type RegionCue } from "./placeCues";

export type TravelMode = "walk" | "cycle" | "drive" | null;
export interface TravelAnswer {
  /** "travel-ambiguous": a place name that is not unique and carries no country or region cue; the text asks which one (PLUGFIX). */
  kind: "travel-distance" | "travel-ambiguous";
  text: string;
  from: string;
  to: string;
  straightKm: number;
  mode: TravelMode;
  roundTrip: boolean;
}
interface City {
  name: string;
  country: string;
  lat: number;
  lon: number;
  pop: number;
}

/** Route factor (route length / straight line) and pace per mode; stated in the answer, never presented as a measured route. */
const MODE: Record<Exclude<TravelMode, null>, { factor: number; perDayKm: number; kmh: number; verb: string }> = {
  walk: { factor: 1.3, perDayKm: 25, kmh: 5, verb: "walking" },
  cycle: { factor: 1.25, perDayKm: 80, kmh: 18, verb: "cycling" },
  drive: { factor: 1.25, perDayKm: 0, kmh: 80, verb: "driving" },
};

const VERB_MODE: Record<string, Exclude<TravelMode, null>> = {
  walk: "walk", walking: "walk", hike: "walk", hiking: "walk", trek: "walk", run: "walk", running: "walk",
  cycle: "cycle", cycling: "cycle", bike: "cycle", biking: "cycle", ride: "cycle", bicycle: "cycle",
  drive: "drive", driving: "drive", car: "drive",
};

/** A name as the index keys it: lower case, no dots, "St." = "Saint". */
const norm = (k: string) => k.toLowerCase().replace(/\./g, "").replace(/^st\s+/, "saint ").replace(/\s+/g, " ").trim();

let index: Map<string, City[]> | null = null;
function cities(): Map<string, City[]> {
  if (index) return index;
  index = new Map();
  // Every city under a name, most populous first ("Paris" = Paris, France; "Springfield" = three US cities).
  for (const [name, ascii, country, lat, lon, pop] of (table as unknown as { cities: [string, string, string, number, number, number][] }).cities) {
    for (const k of new Set([name, ascii].filter(Boolean).map(norm))) {
      const list = index.get(k) ?? [];
      list.push({ name, country, lat, lon, pop });
      index.set(k, list);
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.pop - a.pop);
  return index;
}

/** A place phrase as the question writes it → the most populous city of that name in the table, or null. Accepts a trailing ", Country" or "in Country". */
export function lookupCity(phrase: string): City | null {
  const s = phrase.trim().replace(/^(?:the city of|downtown|central)\s+/i, "").replace(/[\s.?!,;:]+$/g, "");
  const bare = s.replace(/\s*(?:,|\bin\b)\s*[\p{L} .'-]+$/u, "").trim();
  return cities().get(norm(s))?.[0] ?? cities().get(norm(bare))?.[0] ?? null;
}

/** The most populous city of a name stays the answer when it is this many times larger than the next one ("London" 8.9 M vs London, Ontario 0.4 M). */
const DOMINANT = 5;

export type Resolved =
  | { kind: "city"; city: City; shared: boolean; label?: string }
  | { kind: "ambiguous"; name: string; options: City[] }
  | { kind: "missing" };

/** The cities a place phrase can mean (after its country / region cue, when it has one), most populous first. */
interface Candidates {
  kind: "candidates";
  name: string;
  list: City[];
  /** The question's own words for the cue ("Illinois"), when it gave one. */
  said: string;
  /** All cities of that name in the table, cue or not. */
  all: City[];
}

function candidates(phrase: string): Candidates | { kind: "missing" } {
  const s = phrase.trim().replace(/^(?:the city of|downtown|central)\s+/i, "").replace(/[\s.?!,;:]+$/g, "");
  const whole = cities().get(norm(s));
  let base = s, cue: RegionCue | null = null, typed = "";
  const m = /^(.*?)\s*(?:,|\(|\bin\b)\s*(.+?)\)?$/u.exec(s);
  if (m && m[1].trim()) { base = m[1].trim(); cue = regionCue(m[2]); typed = m[2]; }
  if (!cue) {
    // "Victoria BC": a capitalised two-letter region code after the name.
    const c = /^(.*\S)\s+([A-Z]{2}|[A-Z]\.[A-Z]\.)$/u.exec(s);
    if (c) { cue = regionCue(c[2]); if (cue) { base = c[1]; typed = c[2]; } }
  }
  // How the answer names the city when the question named its state or country: the question's own words ("Springfield, Illinois").
  const said = typed.replace(/^(?:the one|the city|the town)\s+(?:in|from|at|of)\s+/i, "").replace(/^(?:in|of|from)\s+/i, "").replace(/[\s.?!,;:)]+$/g, "").trim();
  if (!cue && !whole && m && m[1].trim()) base = m[1].trim(); // an unknown qualifier (a district, a street): the name alone
  const all = (cue ? cities().get(norm(base)) : whole ?? cities().get(norm(base))) ?? [];
  if (!all.length) return { kind: "missing" };
  if (!cue) return { kind: "candidates", name: base, list: all, said: "", all };
  const inCountry = all.filter((c) => c.country === cue!.iso);
  if (!inCountry.length) return { kind: "missing" }; // the table has no such city: not Lagos, Nigeria for "Lagos, Portugal"
  if (inCountry.length > 1 && cue.centre) {
    const [lat, lon] = cue.centre;
    const d = inCountry.map((c) => ({ c, km: greatCircleKm({ lat, lon }, c) })).sort((x, y) => x.km - y.km);
    if (d[0].km < 700 && d[1].km > 1.8 * d[0].km) return { kind: "candidates", name: base, list: [d[0].c], said, all };
  }
  return { kind: "candidates", name: base, list: inCountry, said, all };
}

const dominant = (list: City[]): City | null => (list.length === 1 || list[0].pop >= DOMINANT * list[1].pop ? list[0] : null);

/**
 * One place phrase, on its own → one city, an ambiguity, or nothing. A country or region cue in the phrase ("Springfield, Illinois",
 * "London, Ontario", "Victoria BC", "Lagos, Portugal") picks among the table's cities of that name; a cue that matches no such city is
 * "missing" (the model answers: the table does not have it). With no cue, a name several cities share is ambiguous unless the largest
 * is clearly the one meant (5x the next).
 */
export function resolvePlace(phrase: string): Resolved {
  const c = candidates(phrase);
  if (c.kind === "missing") return c;
  const d = dominant(c.list);
  if (d) return { kind: "city", city: d, shared: c.all.length > 1 && !!c.said, label: c.said ? `${d.name}, ${c.said}` : undefined };
  return { kind: "ambiguous", name: c.name, options: c.list.slice(0, 3) };
}

/**
 * The two places of a distance question. Each is resolved by its own cue or its own dominance first. A name that is still ambiguous
 * ("Valencia", "Victoria", "Barcelona") takes the context of the other place: exactly one pair of candidates in the same country
 * ("Valencia ... Madrid" = Spain, "Victoria ... Vancouver" = Canada) settles it, and the answer names the country it used. Otherwise
 * the answer asks.
 */
export function resolvePair(a: string, b: string): [Resolved, Resolved] {
  const ca = candidates(a), cb = candidates(b);
  if (ca.kind === "missing" || cb.kind === "missing") return [{ kind: "missing" }, { kind: "missing" }];
  let x = dominant(ca.list), y = dominant(cb.list);
  let byContext = false;
  if (!x || !y) {
    const pairs: Array<[City, City]> = [];
    for (const p of x ? [x] : ca.list) for (const q of y ? [y] : cb.list) if (p.country === q.country && p !== q) pairs.push([p, q]);
    if (pairs.length === 1) { [x, y] = pairs[0]; byContext = true; }
  }
  const one = (c: Candidates, city: City | null): Resolved =>
    city
      ? { kind: "city", city, shared: c.all.length > 1 && (!!c.said || (byContext && city !== dominant(c.list))), label: c.said ? `${city.name}, ${c.said}` : undefined }
      : { kind: "ambiguous", name: c.name, options: c.list.slice(0, 3) };
  return [one(ca, x), one(cb, y)];
}

export function greatCircleKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const PLACE = "([\\p{L}][\\p{L} .,'()-]{0,48}?)";
const MODE_WORDS = Object.keys(VERB_MODE).join("|");
const BACK = "(\\s+and\\s+back|\\s+and\\s+return|\\s+round[- ]trip|\\s+return\\s+trip|\\s+there\\s+and\\s+back)?";
const BY = "(?:\\s+(?:by|on)\\s+(car|bike|bicycle|foot))?";
const PATTERNS: RegExp[] = [
  // "How far is it to walk from Paris to Rome and back?", "how many km to cycle from Lyon to Nice?"
  new RegExp(`^\\s*how\\s+(?:far|many\\s+(?:km|kilometers|kilometres|miles))\\b(?:\\s+(?:is\\s+it|is|would\\s+it\\s+be|will\\s+it\\s+be))?(?:\\s+to\\s+(${MODE_WORDS}))?(?:\\s+by\\s+(car|bike|bicycle|foot))?\\s+from\\s+${PLACE}\\s+to\\s+${PLACE}${BY}${BACK}${BY}\\s*\\??\\s*$`, "iu"),
  // "How long would it take to walk from Berlin to Prague?", "how many days to bike from Vienna to Budapest and back"
  new RegExp(`^\\s*how\\s+(?:long|many\\s+(?:days|hours|weeks))\\b(?:\\s+(?:does|would|will)\\s+it\\s+take(?:\\s+me)?)?\\s+to\\s+(${MODE_WORDS})\\s+from\\s+${PLACE}\\s+to\\s+${PLACE}${BACK}\\s*\\??\\s*$`, "iu"),
  // "How far is Rome from Paris?", "how far away is Kyoto from Tokyo by car"
  new RegExp(`^\\s*how\\s+far(?:\\s+away)?\\s+is\\s+${PLACE}\\s+from\\s+${PLACE}${BY}\\s*\\??\\s*$`, "iu"),
  // "What's the distance between Madrid and Barcelona?", "distance from Oslo to Bergen"
  new RegExp(`^\\s*(?:what(?:'s|\\s+is)\\s+the\\s+)?distance\\s+(?:between|from)\\s+${PLACE}\\s+(?:and|to)\\s+${PLACE}${BACK}\\s*\\??\\s*$`, "iu"),
];

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const round10 = (n: number) => Math.round(n / 10) * 10;
const round100 = (n: number) => Math.round(n / 100) * 100;

export function travelDistanceAnswer(query: string): TravelAnswer | null {
  for (const [i, re] of PATTERNS.entries()) {
    const m = query.match(re);
    if (!m) continue;
    let verb: string | undefined, by: string | undefined, a: string, b: string, back: string | undefined;
    let by2: string | undefined;
    if (i === 0) [, verb, by, a, b, by2, back] = m;
    else if (i === 1) [, verb, a, b, back] = m;
    else if (i === 2) [, b, a, by] = m; // "how far is X from Y": from Y to X
    else [, a, b, back] = m;
    by = by ?? by2;
    const [ra, rb] = resolvePair(a, b);
    if (ra.kind === "missing" || rb.kind === "missing") return null;
    const unclear = [ra, rb].filter((r): r is Extract<Resolved, { kind: "ambiguous" }> => r.kind === "ambiguous");
    if (unclear.length) return ambiguity(unclear);
    if (ra.kind !== "city" || rb.kind !== "city" || ra.city === rb.city) return null;
    // A name that several cities share is said with its country, so the answer shows which one it used.
    const label = (r: { city: City; shared: boolean; label?: string }) => (r.shared ? { ...r.city, name: r.label ?? `${r.city.name}, ${countryName(r.city.country)}` } : r.city);
    const from = label(ra), to = label(rb);
    const km = greatCircleKm(from, to);
    if (km < 1) return null;
    const modeKey = (verb ?? (by === "foot" ? "walk" : by))?.toLowerCase();
    const mode: TravelMode = modeKey ? VERB_MODE[modeKey] ?? null : null;
    const roundTrip = !!back;
    const asksTime = i === 1;
    return { kind: "travel-distance", text: compose(from, to, km, mode, roundTrip, asksTime), from: ra.city.name, to: rb.city.name, straightKm: km, mode, roundTrip };
  }
  return null;
}

/** "Valencia" could be in Spain or in Venezuela: say so and ask, never pick one. */
function ambiguity(unclear: Array<Extract<Resolved, { kind: "ambiguous" }>>): TravelAnswer {
  const where = (c: City) => {
    const region = c.country === "US" || c.country === "CA" ? nearestRegionName(c.country, c.lat, c.lon, greatCircleKm) : null;
    return region ? { long: `${c.name} in or near ${region}, ${countryName(c.country)}`, short: `${c.name}, ${region}` } : { long: `${c.name}, ${countryName(c.country)}`, short: `${c.name}, ${countryName(c.country)}` };
  };
  const pop = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} million` : `${fmt(Math.round(n / 1000) * 1000)}`);
  const parts = unclear.map((u) => `"${u.name}" could be ${u.options.map((c) => `${where(c).long} (about ${pop(c.pop)} people)`).join("; or ")}`);
  const example = where(unclear[0].options[0]).short;
  const text = `${parts.join(". ")}. I won't guess which one you mean: add the country or state, for example "${example}", and I can estimate the distance.`;
  return { kind: "travel-ambiguous", text, from: unclear[0].name, to: unclear[1]?.name ?? "", straightKm: 0, mode: null, roundTrip: false };
}

function compose(from: City, to: City, km: number, mode: TravelMode, roundTrip: boolean, asksTime = false): string {
  const line = `${from.name} and ${to.name} are about ${fmt(km)} km (${fmt(km * 0.621)} miles) apart in a straight line.`;
  const caveat = "This is an estimate from the cities' coordinates, not a mapped route; the real route can differ.";
  if (!mode) {
    const road = km * 1.25;
    const total = roundTrip ? ` Twice that for the round trip: about ${fmt(round10(2 * km))} km in a straight line.` : "";
    return (
      `${line}${total} Roads and trails are usually longer than the straight line, by about a quarter, so expect roughly ` +
      `${fmt(round10(road))} km${roundTrip ? ` each way (${fmt(round100(2 * road))} km there and back)` : ""} by land. ${caveat}`
    );
  }
  const p = MODE[mode];
  const oneWay = km * p.factor;
  const hours = oneWay / p.kmh;
  const route =
    `${line} ${p.verb[0].toUpperCase()}${p.verb.slice(1)} routes are usually about ${Math.round((p.factor - 1) * 100)}% longer than that, ` +
    `so plan on roughly ${fmt(round10(oneWay))} km (${fmt(round10(oneWay * 0.621))} miles) each way` +
    (roundTrip ? `, about ${fmt(round100(2 * oneWay))} km there and back.` : ".");
  const time =
    mode === "drive"
      ? `about ${hours < 10 ? hours.toFixed(1) : fmt(hours)} hours of driving each way at an average ${p.kmh} km/h` +
        (roundTrip ? ` (about ${fmt(2 * hours)} hours in total)` : "") + ", before stops"
      : `about ${fmt(oneWay / p.perDayKm)} days each way at a steady ${p.perDayKm} km a day` +
        (roundTrip ? `, or around ${((2 * oneWay) / p.perDayKm / 30).toFixed(1)} months for the round trip without rest days` : "") +
        ` (about ${fmt(hours)} hours of ${p.verb} each way at ${p.kmh} km/h)`;
  const head = roundTrip ? `Roughly ${fmt(round100(2 * oneWay))} km there and back (an estimate).` : `Roughly ${fmt(round10(oneWay))} km (an estimate).`;
  return asksTime
    ? `${time[0].toUpperCase()}${time.slice(1)} (an estimate). ${route} ${caveat}`
    : `${head} ${route} That is ${time}. ${caveat}`;
}
