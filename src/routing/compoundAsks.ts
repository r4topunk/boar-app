/**
 * PLUGFIX (2026-10-23): a message with two asks ("Convert 30 C to Fahrenheit and tell me the capital of Egypt.", "How many 5 L
 * jerrycans for 23 L, and what's the capital of Kenya?") used to get the first shortcut that matched and drop the other ask
 * (PLUGBATCH-SELF cx-02, cx-10: a partial answer). splitAsks cuts the message at a conjunction or sentence end that is followed by a
 * question or command word (every part must open with one); answer.ts then runs the shortcuts on each part and either appends the answers in order (all parts
 * answered) or leaves the whole message to the model (some part not). One ask -> [query]. Pure.
 */

const START = String.raw`(?:what|what's|whats|which|who|whom|how|when|where|tell me|convert|calculate|compute|give me|name|list)`;
const CUT = new RegExp(
  String.raw`\s*(?:,\s*(?:and|also|then)\s+|;\s*|\s+and\s+(?:also\s+)?|\s+also\s+|(?<=[.!?])\s+)(?=${START}(?![\p{L}\p{N}_]))`,
  "iu"
);

const ASK = new RegExp(String.raw`^${START}(?![\p{L}\p{N}_])`, "iu");

/** The asks of a message, in order (at most 4); a message with one ask comes back whole. */
export function splitAsks(query: string): string[] {
  const q = query.trim();
  if (q.length > 600) return [q];
  const parts = q.split(CUT).map((p) => p.trim()).filter((p) => p.length >= 6);
  // Every part must itself open with a question or command word: "My power bank is 20,000 mAh. How many watt-hours is that?" is one ask.
  return parts.length >= 2 && parts.length <= 4 && parts.every((p) => ASK.test(p)) ? parts : [q];
}
