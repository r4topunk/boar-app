/**
 * Units and numbers for the computed verdict (CV, cut 3 dev). Pure, English only.
 *
 * A figure is `{ raw, unit }`; `toBase()` converts it to the dimension's base unit (m, m², m³, kg, kg/m³, m/s, K,
 * people, USD, %, count) so two figures of one dimension can be compared whatever unit each was written in. A unit this
 * table doesn't know gives null, and the caller abstains rather than guessing.
 */

export type Dim = "length" | "area" | "volume" | "mass" | "density" | "speed" | "temperature" | "people" | "money" | "percent" | "count";

export interface Unit {
  dim: Dim;
  /** How the unit is written back to the reader ("km²", "°F"). */
  label: string;
  /** base = raw * factor + offset */
  factor: number;
  offset: number;
}

const u = (dim: Dim, label: string, factor: number, offset = 0): Unit => ({ dim, label, factor, offset });

const LENGTH: Record<string, Unit> = {
  m: u("length", "m", 1), meter: u("length", "m", 1), meters: u("length", "m", 1), metre: u("length", "m", 1), metres: u("length", "m", 1),
  km: u("length", "km", 1000), kilometer: u("length", "km", 1000), kilometers: u("length", "km", 1000), kilometre: u("length", "km", 1000), kilometres: u("length", "km", 1000),
  cm: u("length", "cm", 0.01), centimeter: u("length", "cm", 0.01), centimeters: u("length", "cm", 0.01),
  mi: u("length", "mi", 1609.344), mile: u("length", "mi", 1609.344), miles: u("length", "mi", 1609.344),
  "statute mile": u("length", "mi", 1609.344), "statute miles": u("length", "mi", 1609.344),
  nmi: u("length", "nautical mi", 1852), "nautical mile": u("length", "nautical mi", 1852), "nautical miles": u("length", "nautical mi", 1852),
  ft: u("length", "ft", 0.3048), foot: u("length", "ft", 0.3048), feet: u("length", "ft", 0.3048),
  yd: u("length", "yd", 0.9144), yard: u("length", "yd", 0.9144), yards: u("length", "yd", 0.9144),
  in: u("length", "in", 0.0254), inch: u("length", "in", 0.0254), inches: u("length", "in", 0.0254),
};
const MASS: Record<string, Unit> = {
  kg: u("mass", "kg", 1), kilogram: u("mass", "kg", 1), kilograms: u("mass", "kg", 1), kilo: u("mass", "kg", 1), kilos: u("mass", "kg", 1),
  g: u("mass", "g", 0.001), gram: u("mass", "g", 0.001), grams: u("mass", "g", 0.001),
  t: u("mass", "t", 1000), tonne: u("mass", "t", 1000), tonnes: u("mass", "t", 1000), "metric ton": u("mass", "t", 1000), "metric tons": u("mass", "t", 1000),
  lb: u("mass", "lb", 0.45359237), lbs: u("mass", "lb", 0.45359237), pound: u("mass", "lb", 0.45359237), pounds: u("mass", "lb", 0.45359237),
  oz: u("mass", "oz", 0.028349523), ounce: u("mass", "oz", 0.028349523), ounces: u("mass", "oz", 0.028349523),
};
const VOLUME: Record<string, Unit> = {
  l: u("volume", "L", 0.001), liter: u("volume", "L", 0.001), liters: u("volume", "L", 0.001), litre: u("volume", "L", 0.001), litres: u("volume", "L", 0.001),
  ml: u("volume", "mL", 1e-6), milliliter: u("volume", "mL", 1e-6), milliliters: u("volume", "mL", 1e-6),
  cc: u("volume", "cm³", 1e-6),
  gal: u("volume", "gal", 0.003785411784), gallon: u("volume", "gal", 0.003785411784), gallons: u("volume", "gal", 0.003785411784),
};
const TIME: Record<string, number> = {
  s: 1, sec: 1, second: 1, seconds: 1, min: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
};

/** Fixed spellings that aren't a plain length/mass/ratio. */
const FIXED: Record<string, Unit> = {
  c: u("temperature", "°C", 1, 273.15), celsius: u("temperature", "°C", 1, 273.15), centigrade: u("temperature", "°C", 1, 273.15),
  "degrees c": u("temperature", "°C", 1, 273.15), "degree c": u("temperature", "°C", 1, 273.15),
  "degrees celsius": u("temperature", "°C", 1, 273.15), "degree celsius": u("temperature", "°C", 1, 273.15),
  f: u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)), fahrenheit: u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)),
  "degrees f": u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)), "degree f": u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)),
  "degrees fahrenheit": u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)), "degree fahrenheit": u("temperature", "°F", 5 / 9, 459.67 * (5 / 9)),
  k: u("temperature", "K", 1), kelvin: u("temperature", "K", 1), kelvins: u("temperature", "K", 1),
  mph: u("speed", "mph", 0.44704), kph: u("speed", "km/h", 1 / 3.6), kmh: u("speed", "km/h", 1 / 3.6), kmph: u("speed", "km/h", 1 / 3.6),
  knot: u("speed", "knots", 0.514444), knots: u("speed", "knots", 0.514444), kt: u("speed", "knots", 0.514444), kn: u("speed", "knots", 0.514444),
  people: u("people", "people", 1), persons: u("people", "people", 1), inhabitants: u("people", "people", 1), residents: u("people", "people", 1),
  population: u("people", "people", 1), citizens: u("people", "people", 1), person: u("people", "people", 1),
  usd: u("money", "USD", 1), "us dollars": u("money", "USD", 1), "u.s. dollars": u("money", "USD", 1), dollars: u("money", "USD", 1), dollar: u("money", "USD", 1),
  "us$": u("money", "USD", 1), $: u("money", "USD", 1),
  "%": u("percent", "%", 1), percent: u("percent", "%", 1), "per cent": u("percent", "%", 1),
  hectare: u("area", "ha", 1e4), hectares: u("area", "ha", 1e4), ha: u("area", "ha", 1e4),
  acre: u("area", "acres", 4046.8564224), acres: u("area", "acres", 4046.8564224),
  "g/cc": u("density", "g/cm³", 1000), "g/ml": u("density", "g/cm³", 1000),
};

const SUPER: Record<string, string> = { "²": "2", "³": "3", "⁰": "0", "¹": "1", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };

function norm(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[²³]/g, (c) => `^${SUPER[c]}`)
    .replace(/[°.]/g, "")
    .replace(/\bper\b/g, "/")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

/** A length/mass/volume/time word → its table entry, or null. */
function simple(s: string): Unit | null {
  return LENGTH[s] ?? MASS[s] ?? VOLUME[s] ?? null;
}

/** Parses a unit as written ("km²", "square miles", "g/cm3", "km per hour", "degrees Celsius"); null if unknown. */
export function parseUnit(raw: string): Unit | null {
  let s = norm(raw);
  if (!s) return null;
  s = s.replace(/^(approximately|approx|about|around|roughly)\s+/, "");
  if (FIXED[s]) return FIXED[s];
  // ratios: density (mass/volume) and speed (length/time)
  const slash = s.split("/");
  if (slash.length === 2) {
    const [n, d] = slash;
    const den = d.replace(/^(?:cubic|cu)\s+/, "").replace(/\^?3$/, "").trim();
    const numU = simple(n);
    if (numU?.dim === "mass") {
      const cubic = /^(?:cubic|cu)\s+/.test(d) || /\^?3$/.test(d);
      const volU = cubic ? lengthUnit(den) : VOLUME[d];
      if (volU) {
        const volBase = cubic ? volU.factor ** 3 : volU.factor;
        return u("density", `${numU.label}/${cubic ? `${volU.label}³` : volU.label}`, numU.factor / volBase);
      }
    }
    if (numU?.dim === "length" && TIME[d] !== undefined) return u("speed", `${numU.label}/${d.startsWith("h") ? "h" : d.startsWith("s") ? "s" : "min"}`, numU.factor / TIME[d]);
    return null;
  }
  // area / volume: "square km", "sq mi", "km^2", "cubic km"
  const sq = s.match(/^(?:square|sq)\s+(.+)$/) ?? s.match(/^(.+?)\s*(?:\^2|2)$/);
  if (sq) {
    const l = lengthUnit(sq[1]);
    if (l) return u("area", `${l.label}²`, l.factor ** 2);
  }
  const cu = s.match(/^(?:cubic|cu)\s+(.+)$/) ?? s.match(/^(.+?)\s*(?:\^3|3)$/);
  if (cu) {
    const l = lengthUnit(cu[1]);
    if (l) return u("volume", `${l.label}³`, l.factor ** 3);
  }
  return simple(s);
}

function lengthUnit(s: string): Unit | null {
  const x = LENGTH[s.trim()];
  return x ?? null;
}

export function toBase(value: number, unit: Unit): number {
  return value * unit.factor + unit.offset;
}

export function fromBase(base: number, unit: Unit): number {
  return (base - unit.offset) / unit.factor;
}

const SCALE: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12 };

/** "8,849", "1.4 billion", "7.35 × 10^22", "7.35e22", "-40", "~300" → a number; null on a range, text or nothing. */
export function parseNumber(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/[−–]/g, (c) => (c === "−" ? "-" : "–"))
    .replace(/^(?:approximately|approx\.?|about|around|roughly|c\.|circa|~|≈)\s*/i, "")
    .replace(/^\$\s*/, "")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => `^${[...m].map((c) => SUPER[c] ?? "").join("")}`);
  const m = s.match(
    /^(-?\d{1,3}(?:,\d{3})+|-?\d+)(\.\d+)?\s*(?:(?:×|x|\*)\s*10\s*(?:\^|\*\*)?\s*\(?\s*(-?\d+)\)?|[eE]([-+]?\d+))?\s*(thousand|million|billion|trillion|bn|k)?\s*$/i
  );
  if (!m) return null;
  const mant = Number(`${m[1].replace(/,/g, "")}${m[2] ?? ""}`);
  const exp = m[3] ?? m[4];
  let v = exp !== undefined ? mant * 10 ** Number(exp) : mant;
  if (m[5]) v *= SCALE[m[5].toLowerCase()];
  return Number.isFinite(v) ? v : null;
}

/** A year with its era: "1969", "-753", "753 BC", "44 BCE", "1066 AD" → a signed integer; null otherwise. */
export function parseYear(raw: string, eraHint = ""): number | null {
  const s = `${raw} ${eraHint}`.toLowerCase().replace(/,/g, "").trim();
  const m = s.match(/(-?\d{1,4})(?!\d)\s*(?:year\s*)?(bc|bce|b\.c\.|ad|ce|a\.d\.)?/);
  if (!m) return null;
  let y = Number(m[1]);
  if (!Number.isInteger(y)) return null;
  if (/\bbc/.test(`${m[2] ?? ""}${/\b(bc|bce)\b/.test(s) ? "bc" : ""}`)) y = -Math.abs(y);
  return y;
}

/** Compact display of a figure in its own unit: 8849 → "8,849", 1.4e9 people → "1.4 billion", 7.35e22 → "7.35 × 10^22". */
export function formatFigure(value: number, unit: Unit): string {
  const abs = Math.abs(value);
  const trim = (n: number, d = 3) => String(Number(n.toFixed(d)));
  if ((unit.dim === "people" || unit.dim === "money") && abs >= 1e6) {
    const [div, word] = abs >= 1e12 ? [1e12, "trillion"] : abs >= 1e9 ? [1e9, "billion"] : [1e6, "million"];
    return `${trim(value / div, 2)} ${word}${unit.dim === "money" ? " " : " "}${unit.label}`.replace(" people", " people");
  }
  let body: string;
  if (abs !== 0 && (abs >= 1e9 || abs < 1e-3)) {
    const e = Math.floor(Math.log10(abs));
    body = `${trim(value / 10 ** e, 3)} × 10^${e}`;
  } else if (abs >= 1000) body = Math.round(value).toLocaleString("en-US");
  else body = trim(value, abs >= 100 ? 1 : 3);
  return unit.dim === "temperature" ? `${body} ${unit.label}` : `${body} ${unit.label}`;
}

/** Same dimension → comparable. */
export const sameDim = (a: Unit, b: Unit): boolean => a.dim === b.dim;

/**
 * A number with its unit as the question writes it: "8,000 meters", "200 million people", "a mile", "40 million",
 * "5 million square km", "100 °F", "-270 °C", "300,000 km per second". Returns the value in the unit's base and the
 * unit; a bare scaled number ("40 million") reads as people.
 */
export const FIGURE_RE =
  String.raw`(?:(?:a|an|one)\s+(?=mile|kilometer|kilometre|foot|meter|metre|yard)|(-?[−]?\d[\d,]*(?:\.\d+)?)\s*(thousand|million|billion|trillion)?\s*)(\s*(?:°\s*[cfk]\b|degrees?\s+(?:celsius|fahrenheit|c|f)\b|(?:square|sq\.?|cubic)\s+(?:kilometers?|kilometres?|km|miles?|mi|meters?|metres?|m|feet|ft)|(?:kilometers?|kilometres?|km|meters?|metres?|m(?![a-z])|miles?|mi(?![a-z])|feet|foot|ft|yards?|yd|centimeters?|cm|nautical\s+miles?)\s*(?:\^?2|²|\^?3|³)?(?:\s*(?:\/|per)\s*(?:hour|second|h|hr|s|sec))?|mph|kph|knots?|kg|kilograms?|lbs?|pounds?|tonnes?|tons?|metric\s+tons?|°|celsius|fahrenheit|kelvin|people|inhabitants|residents|percent|%|dollars|usd|[cfk]\b))?`;

export interface Figure {
  base: number;
  unit: Unit;
  text: string;
}

/** Parse a whole phrase that is exactly a figure ("100 °F", "a mile", "200 million people"); null otherwise. */
export function parseFigure(phrase: string): Figure | null {
  const s = phrase.trim().replace(/^[\s,]+|[\s,.?]+$/g, "");
  const m = s.match(new RegExp(`^${FIGURE_RE}$`, "i"));
  if (!m) return null;
  const hasNum = m[1] !== undefined;
  const value = hasNum ? parseNumber(`${m[1]}${m[2] ? ` ${m[2]}` : ""}`) : 1;
  if (value === null) return null;
  const unitText = (m[3] ?? "").trim();
  let unit: Unit | null = unitText ? parseUnit(unitText.replace(/^\s*°\s*$/, "c")) : null;
  if (!unit && !unitText && m[2]) unit = FIXED.people;
  if (!unit && unitText === "°") return null;
  if (!unit) return null;
  return { base: toBase(value, unit), unit, text: s };
}
