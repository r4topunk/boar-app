/**
 * TRAVELSEL: practical-section preference for Wikivoyage destination articles.
 *
 * A travel question that asks a practical slot ("how do I get from the airport", "is it safe", "what plug and
 * voltage", "what currency", "do I need a visa", "is the tap water safe") and reaches a Wikivoyage destination
 * article by name takes that article's matching section ("Get in", "Get around", "Stay safe", "Stay healthy",
 * "Electricity", "Buy"/"Money", "Cope") before the passages its words happened to score highest (a supermarket
 * list, "Go next"). The number of passages and the compressor's token budget are unchanged. Pure: no database.
 *
 * Never on health or danger questions (isHealthQuestion, ACTION_INTENT): those keep their card and first-aid paths.
 */
import { isHealthQuestion } from "../routing/context";

export type TravelSlot = "getin" | "around" | "safety" | "health" | "electricity" | "money" | "visa";

// Specific phrases only: a bare generic word ("cost", "how much", "safe") must not turn another question into one.
const SLOT_PATTERNS: Array<[TravelSlot, RegExp]> = [
  [
    "getin",
    /\b(how (do|can|should|would) (i|we) get (from|to|there|into|in)\b|how to get (from|to|there|into|in)\b|get(ting)? (from|to) .{1,40}\b(airport|station|city cent(er|re)|downtown|centre)\b|(airport|station) to (the )?(city|town|downtown|centre|center|hotel|\p{Lu})|getting (there|in)\b|\bby (train|bus|ferry|metro|subway|taxi|car|plane|boat)\b.{0,30}\b(to|from)\b)/iu,
  ],
  ["around", /\b(get(ting)? around|public (transport|transit)|getting about|local transport|how do (i|we) (get|travel|move) around)\b/i],
  ["safety", /\b(stay(ing)? safe|is it safe|is [\p{L}\s]{2,30} safe (for|to visit|to travel|to walk)|dangers? (of|in)|dangerous (in|to)|scams?|crime (in|rate)|unsafe)\b/iu],
  ["health", /\b(tap water|vaccin\w+|malaria|drink the water)\b/i],
  ["electricity", /\b(plugs?|plug types?|voltage|power (adapters?|sockets?|outlets?)|electrical (outlets?|sockets?)|mains (electricity|power|voltage))\b/i],
  ["money", /\b(currency|atms?|tipping|exchange (rate|money)|credit cards?|how much (does it|do i|would i|should i) (cost|pay|spend|budget)|daily budget)\b/i],
  ["visa", /\b(visas?|entry requirements?)\b/i],
];

/** The practical slots a question asks, in reading order; null when it asks none (or is a health/danger question). */
export function travelSlots(query: string, action = false): TravelSlot[] | null {
  if (action || isHealthQuestion(query)) return null;
  const found = SLOT_PATTERNS.filter(([, re]) => re.test(query)).map(([slot]) => slot);
  return found.length ? found : null;
}

/** A "how do I get from A to B" question: its place after "to" is the destination it is about. */
export function asksGetIn(query: string): boolean {
  return travelSlots(query)?.includes("getin") ?? false;
}

/** Headings of the sections each slot lives in (lower case); `exact` ones weigh 2, parents 1. */
const SLOT_SECTIONS: Record<TravelSlot, { exact: string[]; parent: string[] }> = {
  getin: { exact: ["get in"], parent: [] },
  around: { exact: ["get around"], parent: [] },
  safety: { exact: ["stay safe"], parent: [] },
  health: { exact: ["stay healthy"], parent: [] },
  electricity: { exact: ["electricity"], parent: ["cope"] },
  money: { exact: ["money"], parent: ["buy"] },
  visa: { exact: ["get in"], parent: [] },
};

/**
 * 2 when a section path ("Get in > By road") sits in a section the slots point to, 1 when only in a parent of one
 * ("Cope" for the plug question), else 0. A heading counts at any level of the path: "Electricity" is a "Cope" subsection.
 */
export function slotPreference(section: string, slots: TravelSlot[]): number {
  const path = section.toLowerCase().split(" > ").map((s) => s.trim());
  let best = 0;
  for (const slot of slots) {
    const s = SLOT_SECTIONS[slot];
    if (path.some((p) => s.exact.includes(p))) return 2;
    if (path.some((p) => s.parent.includes(p))) best = 1;
  }
  return best;
}

/** A Wikivoyage destination article: one with a "Get in" section (topic articles and airport guides have none). */
export function isDestinationText(text: string): boolean {
  return /^#{2}\s+Get in\s*$/m.test(text);
}
