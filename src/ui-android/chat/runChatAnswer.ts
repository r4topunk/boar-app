/**
 * One chat answer on the measured engine path (routing/answer.ts through
 * routing/answerService), as the Android chat runs it:
 *
 *   const run = runChatAnswer({ answer, request: { query }, ctx, onUpdate });
 *   stop button → run.handle.stop();   const { result, state } = await run.done;
 *
 * Events fold into a local BridgeState at once (answerBridge.ts); the UI is
 * told on a timer: tokens wait up to flushMs (one render per ~50 ms instead of
 * one per token), anything else (stage, sources, warnings, done) flushes at
 * once with the tokens queued before it. No React or native imports here, so
 * the desktop identity check (scripts/dev/identity-check.mjs) runs this file
 * unchanged.
 */
import type { ConversationHistory, ConversationTurn } from "../../rag/pure";
import type { AnswerContext } from "../../routing/answer";
import type { AnswerEvent, AnswerEventHandler, AnswerHandle, AnswerRequest, AnswerResult } from "../../routing/events";
import { stripThinking } from "../../services/thinking";
import type { QueryStats } from "../../services/telemetry";
import { answerBridge, BridgeState, finalizeBridge, initialBridge } from "./answerBridge";

export type AnswerFn = (req: AnswerRequest, onEvent: AnswerEventHandler, ctx: AnswerContext) => AnswerHandle;

/** Verbatim turns the chat sends (the rest is in the session summary), as the legacy path did. */
export const VERBATIM_MESSAGE_COUNT = 6;

/** Token batching window (ms); the iOS chat uses the same pattern. */
export const CHAT_FLUSH_MS = 50;

/** History = the session summary + the last VERBATIM_MESSAGE_COUNT non-empty messages, thinking stripped (unchanged from the legacy path). */
export function chatHistory(prior: { role: "user" | "assistant"; text: string }[], summary: string | null): ConversationHistory {
  const turns: ConversationTurn[] = prior
    .filter((m) => m.text.length > 0)
    .slice(-VERBATIM_MESSAGE_COUNT)
    .map((m) => ({ role: m.role, text: m.role === "assistant" ? stripThinking(m.text) : m.text }));
  return { summary, turns };
}

/** The engine context for a chat answer: the tone's prompt + style reminder (none for a custom prompt), the history, the user's max tokens. */
export function chatAnswerContext(o: {
  systemPrompt: string | undefined;
  styleReminder: string | undefined;
  history: ConversationHistory;
  maxTokens: number;
}): AnswerContext {
  return { systemPrompt: o.systemPrompt, styleReminder: o.styleReminder, history: o.history, maxTokens: o.maxTokens };
}

export interface RunChatAnswerOptions {
  answer: AnswerFn;
  request: AnswerRequest;
  ctx: AnswerContext;
  /** The message as it should be shown now (batched). */
  onUpdate?: (state: BridgeState) => void;
  /** Every raw event, in order (debug / tests). */
  onEvent?: (event: AnswerEvent) => void;
  flushMs?: number;
}

export interface ChatAnswerRun {
  handle: AnswerHandle;
  done: Promise<{ result: AnswerResult; state: BridgeState }>;
}

export function runChatAnswer({ answer, request, ctx, onUpdate, onEvent, flushMs = CHAT_FLUSH_MS }: RunChatAnswerOptions): ChatAnswerRun {
  let state = initialBridge();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    onUpdate?.(state);
  };
  const handle = answer(
    request,
    (event) => {
      onEvent?.(event);
      const next = answerBridge(state, event);
      if (next === state) return;
      state = next;
      dirty = true;
      if (event.type !== "token") flush();
      else if (!timer) timer = setTimeout(flush, flushMs);
    },
    ctx
  );
  // An instant answer can emit (and finish) inside answer(); the handle's id is the one this message shows.
  if (state.answerId === null) state = { ...state, answerId: handle.answerId };
  const done = handle.done.then((result) => {
    state = finalizeBridge(state, result);
    dirty = true;
    flush();
    return { result, state };
  });
  return { handle, done };
}

/** The receipt's routing decisions for the in-memory Usage Stats (recordQueryStats); answer.ts records the execution itself. */
export function chatQueryStats(result: AnswerResult): Partial<QueryStats> {
  const r = result.receipt;
  return {
    adaptiveRoutingUsed: true,
    modelId: r.modelId,
    reasonCodes: r.reasonCodes,
    tokensGenerated: r.tokens,
    ttftMs: r.ttftMs,
    tokPerSec: r.tokPerSec,
    ...(r.loadMs !== undefined ? { modelLoadMs: r.loadMs } : {}),
    retrievalUsed: result.sources.length > 0,
    totalLatencyMs: r.totalMs,
    outcome: result.outcome === "success" ? "success" : result.outcome === "stopped" ? "cancelled" : "failure",
  };
}
