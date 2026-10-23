/**
 * PLUGFIX (2026-10-23): the input gate in front of the deterministic shortcuts (calculators, arithmetic, travel distance,
 * FACTS) and the CO card. PLUGBATCH-SELF found plugins firing on 2,000-character texts (rb-03, rb-04) and reading "1e308 C" as
 * "308 C" (rb-07). The native rule is: plugins skip above 2,000 characters; a number that is not a plain finite quantity
 * (scientific notation, 16+ integer digits, Infinity/NaN) goes to the model. Pure.
 */

/** Plugins skip a message longer than this (characters). The native app has the same rule. */
export const PLUG_MAX_CHARS = 2000;

const SCIENTIFIC = /(?<![\p{L}\p{N}_])\d+(?:[.,]\d+)?[eE][+-]?\d+(?![\p{L}\p{N}_])/u;
const NON_FINITE = /(?<![\p{L}\p{N}_])(?:[+-]?infinity|nan)(?![\p{L}\p{N}_])/iu;

/** True when the message may take a deterministic shortcut. */
export function plugInputOk(query: string): boolean {
  if (query.length > PLUG_MAX_CHARS) return false;
  if (SCIENTIFIC.test(query) || NON_FINITE.test(query)) return false;
  // 16 or more integer digits (separators ignored) are beyond what a double holds exactly: a model or a refusal, not a computed answer.
  return !/\d{16,}/.test(query.replace(/(?<=\d)[,\s](?=\d{3}(?!\d))/g, ""));
}
