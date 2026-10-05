/**
 * CRYPTOSEL: selection inside a crypto-pack spec article (an EIP, ERC, BIP or consensus spec) that the question
 * already routes to. Pure, no native imports.
 *
 *  1. Prefer passages that contain the standard's number ("EIP-7251") or a constant/parameter the question names
 *     (MAX_EFFECTIVE_BALANCE, or "max effective balance" in words). The page's own headline constant (the
 *     "MAX_EFFECTIVE_BALANCE" of "EIP-7251: Increase the MAX_EFFECTIVE_BALANCE") counts as named once the question
 *     names the page by number.
 *  2. A constants table that matches a named constant is kept whole (never cut to sentences).
 *  3. The number of passages and the token budget do not change: the preferred passages replace others.
 *
 * Questions that name neither a standard nor a constant get null from specTerms and nothing changes.
 */
import { identifiersIn, titleHasIdentifier } from "./identifiers";

/** Pack sources that are specs (the crypto pack's EIP/ERC, consensus/execution spec and BIP articles). */
export const SPEC_SOURCES: ReadonlySet<string> = new Set(["eips", "ethspecs", "bips"]);

const CONSTANT = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;

/** UPPER_SNAKE constants in a text, deduplicated, in order of appearance. */
export function constantsIn(text: string): string[] {
  return [...new Set(text.match(CONSTANT) ?? [])];
}

/** One name is the other's prefix at a "_" boundary (MAX_EFFECTIVE_BALANCE ~ MAX_EFFECTIVE_BALANCE_ELECTRA). */
function related(a: string, b: string): boolean {
  return a === b || a.startsWith(b + "_") || b.startsWith(a + "_");
}

export interface SpecTerms {
  /** Standards the question names that this page is ("EIP-7251"). */
  numbers: string[];
  /** Constants the question names (in capitals, or as words) plus, for a page named by number, its title's constants. */
  constants: string[];
  /** The question's lowercase text, for matching a constant written as words ("max effective balance"). */
  words: string;
}

/**
 * The terms a question gives for selecting inside the spec page `title`: its number and constants. Null when the
 * question names neither (nothing to prefer).
 */
export function specTerms(query: string, title: string): SpecTerms | null {
  const numbers = identifiersIn(query).filter((id) => titleHasIdentifier(title, id));
  const constants = constantsIn(query);
  if (numbers.length) for (const c of constantsIn(title)) if (!constants.includes(c)) constants.push(c);
  const words = query.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!numbers.length && !constants.length) return null;
  return { numbers, constants, words };
}

/** Whether a constant of the page is one the question names: capitals, a related one, or its words in the question. */
function constantNamed(c: string, terms: SpecTerms): boolean {
  if (terms.constants.some((n) => related(c, n))) return true;
  const phrase = c.toLowerCase().split("_").join(" ");
  return c.split("_").length >= 2 && ` ${terms.words} `.includes(` ${phrase} `);
}

/** The constants of `text` the question names. */
export function namedConstantsIn(text: string, terms: SpecTerms): string[] {
  return constantsIn(text).filter((c) => constantNamed(c, terms));
}

/** Whether `text` writes one of the standard numbers ("EIP-7251", "EIP 7251"). */
export function mentionsNumber(text: string, terms: SpecTerms): boolean {
  return terms.numbers.some((id) => {
    const [kind, n] = id.split("-");
    return new RegExp(`\\b${kind}[-\\s]?0*${n}\\b`, "i").test(text);
  });
}

/** A markdown table whose rows name constants (| `MIN_ACTIVATION_BALANCE` | ... |). */
export function isConstantsTable(text: string): boolean {
  const rows = text.split("\n").filter((l) => l.trim().startsWith("|"));
  return rows.length >= 3 && rows.some((l) => constantsIn(l).length > 0);
}

/**
 * How much a passage should be preferred: 2 for a constants table with a named constant (kept whole), 1 for a
 * passage that writes the standard's number or names a constant, or (round 2) is the Abstract of a page the question
 * names by number (an EIP states itself there, and rarely repeats its own number: vit-cry-002/003), 0 otherwise.
 */
export function specPreference(text: string, terms: SpecTerms, section = ""): 0 | 1 | 2 {
  const named = namedConstantsIn(text, terms);
  if (named.length && isConstantsTable(text)) return 2;
  if (named.length || mentionsNumber(text, terms)) return 1;
  if (terms.numbers.length && section.trim().toLowerCase() === "abstract") return 1;
  return 0;
}

/** A passage the compressor keeps whole: a constants table with a constant the question names. */
export function keepWhole(text: string, terms: SpecTerms | null): boolean {
  return !!terms && isConstantsTable(text) && namedConstantsIn(text, terms).length > 0;
}
