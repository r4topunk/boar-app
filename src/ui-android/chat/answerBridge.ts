/**
 * Pure bridge from the engine's answer events (src/routing/events.ts) to the
 * Android chat's assistant message. One state per answer() call; the chat
 * folds every event of that call into it (answerBridge) and, once
 * handle.done resolves, takes the engine's result as the authoritative final
 * text (finalizeBridge): cards, declines and instant answers emit no tokens,
 * and the done event carries finalText only when citations were cleaned.
 *
 * Out-of-order guard: events of another answer (a stopped or replaced one
 * still flushing) are dropped, and nothing but deep_available changes the
 * message after its done.
 */
import type {
  AnswerErrorCode,
  AnswerEvent,
  AnswerOutcome,
  AnswerReceipt,
  AnswerResult,
  AnswerStageName,
  AnswerTier,
  SourceChunk,
} from "../../routing/events";

type PlacesEvent = Extract<AnswerEvent, { type: "places" }>;
type LocationStatus = Extract<AnswerEvent, { type: "location" }>["status"];

export interface BridgeState {
  /** The answer() call this message shows; null until its first event or handle. */
  answerId: string | null;
  /** What the bubble shows: streamed tokens while running, the engine's final text after done. */
  text: string;
  /**
   * While running: the sources events, shown at once ("[n]" = sources[n - 1]). After finalizeBridge: the result's
   * kept sources (what the answer rests on), with the sources events' list moved to shownSources.
   */
  sources: SourceChunk[];
  /** After finalizeBridge: the sources the engine listed during the answer (kept or not; the eval's retrievedTitles). */
  shownSources?: SourceChunk[];
  /** Instant-tier preview (extractive snippet), shown until the model's text arrives. */
  instant?: { text: string; sourceIndex: number; confidence: number };
  stage?: AnswerStageName;
  tier?: AnswerTier;
  /** Set by the done event; the message is final from then on. */
  outcome?: AnswerOutcome;
  receipt?: AnswerReceipt;
  error?: { code: AnswerErrorCode; message: string; kind?: string };
  /** [n] the final text cites (done.cited); undefined = not reported. */
  cited?: number[];
  /** The engine classified the question as health/safety/disaster (done.safety): the chat shows the safety note. */
  safety?: boolean;
  /** No source covers the question well (weak_sources). */
  weakSources?: boolean;
  /** …and the compact model declined; the UI string is `notice`, "Answer anyway" re-asks with answerAnyway. */
  declined?: boolean;
  /** The engine's user-facing warning text (weak_sources / model_streams_from_storage). */
  notice?: string;
  streamsFromStorage?: boolean;
  /** "Near me" lookup: "prompt"/"denied"/"stale" → the chat asks for a city; the reply re-asks with place. */
  location?: { status: LocationStatus; accuracyM?: number; ageS?: number };
  places?: Omit<PlacesEvent, "type" | "answerId" | "tier">;
  /** A deeper answer is possible (phase 2: the deepen button). */
  deepAvailable?: { reason?: string; estSeconds?: number };
}

export function initialBridge(answerId: string | null = null): BridgeState {
  return { answerId, text: "", sources: [] };
}

function mergeSources(current: SourceChunk[], incoming: SourceChunk[]): SourceChunk[] {
  const seen = new Set(current.map((c) => c.chunkId));
  const added = incoming.filter((c) => !seen.has(c.chunkId) && (seen.add(c.chunkId), true));
  return added.length > 0 ? [...current, ...added] : current;
}

/** Folds one engine event into the message. Pure. */
export function answerBridge(state: BridgeState, event: AnswerEvent): BridgeState {
  // Out-of-order guard 1: another answer's event (adopt the first id seen when none is attached yet).
  if (state.answerId === null) state = { ...state, answerId: event.answerId };
  else if (event.answerId !== state.answerId) return state;
  // Out-of-order guard 2: the message is final after done; only the deepen offer (sent after done) lands.
  if (state.outcome && event.type !== "deep_available") return state;

  switch (event.type) {
    case "stage":
      return { ...state, stage: event.stage, tier: event.tier };
    case "sources":
      return { ...state, sources: mergeSources(state.sources, event.sources) };
    case "instant":
      return { ...state, instant: { ...event.snippet, confidence: event.confidence } };
    case "token":
      return { ...state, text: state.text + event.text, tier: event.tier, stage: "generating" };
    case "warning":
      if (event.code === "weak_sources")
        return { ...state, weakSources: true, declined: event.declined === true || state.declined, notice: event.message };
      return { ...state, streamsFromStorage: true, notice: event.message };
    case "location":
      return { ...state, location: { status: event.status, accuracyM: event.accuracyM, ageS: event.ageS } };
    case "places": {
      const { type: _t, answerId: _a, tier, ...rest } = event;
      return { ...state, tier, places: rest };
    }
    case "deep_available":
      return { ...state, deepAvailable: { reason: event.reason, estSeconds: event.estSeconds } };
    case "done":
      return {
        ...state,
        tier: event.tier,
        stage: undefined,
        outcome: event.outcome,
        receipt: event.receipt,
        ...(event.error ? { error: event.error } : {}),
        ...(event.finalText !== undefined ? { text: event.finalText } : {}),
        ...(Array.isArray(event.cited) ? { cited: event.cited } : {}),
        ...(event.safety ? { safety: true } : {}),
      };
  }
}

/**
 * The engine's result is the authoritative final answer: its text replaces whatever streamed (a card, a decline,
 * an instant answer or a CT-1 citation cleanup), its sources are the kept ones (the listed ones move to shownSources).
 * A result of another answer is ignored.
 */
export function finalizeBridge(state: BridgeState, result: AnswerResult): BridgeState {
  if (state.answerId !== null && state.answerId !== result.answerId) return state;
  return {
    ...state,
    answerId: result.answerId,
    text: result.text,
    sources: result.sources as SourceChunk[],
    shownSources: state.sources,
    tier: result.tier,
    outcome: result.outcome,
    receipt: result.receipt,
    stage: undefined,
    ...(result.cited ? { cited: result.cited } : {}),
  };
}

/**
 * What the bubble lists under the answer: the kept sources; when the answer kept none (a card, a decline), the ones the
 * engine listed while answering, as related reading.
 */
export function listedSources(state: BridgeState): SourceChunk[] {
  return state.sources.length > 0 ? state.sources : state.shownSources ?? [];
}

/** True while the answer runs (no done yet). */
export function bridgeActive(state: BridgeState): boolean {
  return !state.outcome;
}

/** Receipt codes of the engine's health / first-aid / safety cards (routing/answer.ts). */
const SAFETY_CARD_CODE = /^(grounding:(fa|health)-card|answer:(first-aid-card|safety-fact))/;

/**
 * The message carries the safety note (emergency line + "AI-reviewed, not clinically reviewed"): the engine marked the
 * question health/safety/disaster (done.safety), or the answer is one of its health/safety cards (a card reached from
 * the history of a follow-up keeps it too).
 */
export function showsSafetyNote(state: Pick<BridgeState, "safety" | "receipt">): boolean {
  return state.safety === true || (state.receipt?.reasonCodes ?? []).some((c) => SAFETY_CARD_CODE.test(c));
}
