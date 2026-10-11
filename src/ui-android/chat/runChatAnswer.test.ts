import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnswerEvent, AnswerEventHandler, AnswerHandle, AnswerReceipt, AnswerResult } from "../../routing/events";
import type { BridgeState } from "./answerBridge";
import { chatHistory, chatQueryStats, runChatAnswer, type AnswerFn } from "./runChatAnswer";

const receipt: AnswerReceipt = { modelId: "m", modelLabel: "M", tokens: 2, tokPerSec: 5, ttftMs: 50, totalMs: 300, reasonCodes: ["route:lookup", "gate:skip"] };

/** A scripted answer(): emits `sync` inside the call, then the rest when the test calls emit(). */
function fakeAnswer(sync: AnswerEvent[] = []) {
  let on!: AnswerEventHandler;
  let resolve!: (r: AnswerResult) => void;
  const stop = vi.fn(async () => {});
  const fn: AnswerFn = (_req, onEvent) => {
    on = onEvent;
    sync.forEach((e) => onEvent(e));
    const done = new Promise<AnswerResult>((r) => (resolve = r));
    return { answerId: "a1", stop, done } as AnswerHandle;
  };
  return { fn, emit: (e: AnswerEvent) => on(e), finish: (r: Partial<AnswerResult> = {}) => resolve({ answerId: "a1", tier: "fast", outcome: "success", text: "", sources: [], receipt, ...r }), stop };
}

describe("runChatAnswer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("batches tokens (one update per flush window), flushes other events at once, final text from the result", async () => {
    const f = fakeAnswer();
    const updates: BridgeState[] = [];
    const run = runChatAnswer({ answer: f.fn, request: { query: "q" }, ctx: { maxTokens: 512 }, onUpdate: (s) => updates.push(s), flushMs: 50 });
    f.emit({ type: "stage", answerId: "a1", stage: "retrieving", tier: "fast", at: 0 });
    expect(updates).toHaveLength(1);
    f.emit({ type: "token", answerId: "a1", tier: "fast", text: "A" });
    f.emit({ type: "token", answerId: "a1", tier: "fast", text: "B" });
    f.emit({ type: "token", answerId: "a1", tier: "fast", text: "C" });
    expect(updates).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(updates).toHaveLength(2);
    expect(updates[1].text).toBe("ABC");
    f.emit({ type: "token", answerId: "a1", tier: "fast", text: "D" });
    f.emit({ type: "done", answerId: "a1", tier: "fast", outcome: "success", receipt });
    // done flushes at once, with the token queued before it.
    expect(updates.at(-1)!.text).toBe("ABCD");
    f.finish({ text: "ABCD [1]" });
    const { result, state } = await run.done;
    expect(state.text).toBe("ABCD [1]");
    expect(result.text).toBe("ABCD [1]");
    expect(updates.at(-1)!.text).toBe("ABCD [1]");
  });

  it("an instant answer that emits inside answer() lands, and the handle id is attached", async () => {
    const f = fakeAnswer([{ type: "done", answerId: "a1", tier: "instant", outcome: "success", receipt }]);
    const run = runChatAnswer({ answer: f.fn, request: { query: "2+2" }, ctx: { maxTokens: 512 } });
    f.finish({ tier: "instant", text: "4" });
    const { state } = await run.done;
    expect(state).toMatchObject({ answerId: "a1", text: "4", outcome: "success" });
  });

  it("stop goes through the handle", async () => {
    const f = fakeAnswer();
    const run = runChatAnswer({ answer: f.fn, request: { query: "q" }, ctx: { maxTokens: 512 } });
    await run.handle.stop();
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
});

describe("chatHistory / chatQueryStats", () => {
  it("summary + the last 6 non-empty messages, thinking stripped", () => {
    const prior = Array.from({ length: 8 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: i === 7 ? "<think>x</think>answer" : `m${i}` }));
    const h = chatHistory([...prior, { role: "assistant", text: "" }], "earlier");
    expect(h.summary).toBe("earlier");
    expect(h.turns!.map((t) => t.text)).toEqual(["m2", "m3", "m4", "m5", "m6", "answer"]);
  });

  it("receipt reason codes go into the query stats", () => {
    const s = chatQueryStats({ answerId: "a1", tier: "fast", outcome: "stopped", text: "", sources: [], receipt });
    expect(s).toMatchObject({ reasonCodes: ["route:lookup", "gate:skip"], modelId: "m", outcome: "cancelled", retrievalUsed: false, ttftMs: 50 });
  });
});
