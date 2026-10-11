import { describe, expect, it } from "vitest";
import type { AnswerEvent, AnswerReceipt, AnswerResult, SourceChunk } from "../../routing/events";
import { answerBridge, bridgeActive, finalizeBridge, initialBridge, listedSources, showsSafetyNote, type BridgeState } from "./answerBridge";

const receipt = (over: Partial<AnswerReceipt> = {}): AnswerReceipt => ({
  modelId: "qwen3-4b", modelLabel: "Qwen3 4B", tokens: 3, tokPerSec: 10, ttftMs: 100, totalMs: 400, reasonCodes: ["route:lookup"], ...over,
});
const src = (id: string): SourceChunk => ({ chunkId: id, title: `T${id}`, text: `text ${id}`, similarity: 0.8 } as unknown as SourceChunk);
const fold = (events: AnswerEvent[], s: BridgeState = initialBridge()) => events.reduce(answerBridge, s);
const A = "ans-a";

describe("answerBridge: every event type", () => {
  it("stage sets the stage and tier", () => {
    const s = fold([{ type: "stage", answerId: A, stage: "retrieving", tier: "fast", at: 0 }]);
    expect(s).toMatchObject({ answerId: A, stage: "retrieving", tier: "fast" });
    expect(bridgeActive(s)).toBe(true);
  });

  it("sources show at once, deduplicated, numbering kept", () => {
    const s = fold([
      { type: "sources", answerId: A, tier: "fast", sources: [src("1"), src("2")] },
      { type: "sources", answerId: A, tier: "fast", sources: [src("1"), src("2"), src("3")] },
    ]);
    expect(s.sources.map((c) => c.chunkId)).toEqual(["1", "2", "3"]);
  });

  it("instant keeps the snippet as a preview", () => {
    const s = fold([{ type: "instant", answerId: A, snippet: { text: "Paris is the capital.", sourceIndex: 0 }, confidence: 0.9 }]);
    expect(s.instant).toEqual({ text: "Paris is the capital.", sourceIndex: 0, confidence: 0.9 });
    expect(s.text).toBe("");
  });

  it("tokens stream into the text", () => {
    const s = fold([
      { type: "token", answerId: A, tier: "fast", text: "Hel" },
      { type: "token", answerId: A, tier: "fast", text: "lo" },
    ]);
    expect(s).toMatchObject({ text: "Hello", stage: "generating", tier: "fast" });
  });

  it("done is final: outcome, receipt, cited, safety, and finalText replaces the streamed text", () => {
    const s = fold([
      { type: "token", answerId: A, tier: "fast", text: "Paris [1][4]" },
      { type: "done", answerId: A, tier: "fast", outcome: "success", receipt: receipt(), finalText: "Paris [1]", cited: [1], safety: true },
    ]);
    expect(s).toMatchObject({ text: "Paris [1]", outcome: "success", cited: [1], safety: true });
    expect(s.stage).toBeUndefined();
    expect(bridgeActive(s)).toBe(false);
  });

  it("done without finalText keeps the streamed text; an error is kept", () => {
    const s = fold([
      { type: "token", answerId: A, tier: "fast", text: "partial" },
      { type: "done", answerId: A, tier: "fast", outcome: "error", receipt: receipt(), error: { code: "oom", message: "out of memory" } },
    ]);
    expect(s).toMatchObject({ text: "partial", outcome: "error", error: { code: "oom", message: "out of memory" } });
  });

  it("weak_sources warning: notice, weak, declined", () => {
    const s = fold([{ type: "warning", answerId: A, code: "weak_sources", message: "No offline source covers this.", declined: true }]);
    expect(s).toMatchObject({ weakSources: true, declined: true, notice: "No offline source covers this." });
  });

  it("model_streams_from_storage warning", () => {
    const s = fold([{ type: "warning", answerId: A, code: "model_streams_from_storage", message: "Slow: weights stream from storage." }]);
    expect(s).toMatchObject({ streamsFromStorage: true, notice: "Slow: weights stream from storage." });
    expect(s.weakSources).toBeUndefined();
  });

  it("location", () => {
    const s = fold([{ type: "location", answerId: A, status: "prompt" }]);
    expect(s.location).toEqual({ status: "prompt", accuracyM: undefined, ageS: undefined });
  });

  it("places", () => {
    const s = fold([
      { type: "places", answerId: A, tier: "instant", places: [], area: { kind: "near" }, criterion: "distance", coverage: "needs_place", attribution: [] },
    ]);
    expect(s.places).toMatchObject({ coverage: "needs_place", criterion: "distance" });
    expect(s.tier).toBe("instant");
  });

  it("deep_available lands after done", () => {
    const s = fold([
      { type: "done", answerId: A, tier: "fast", outcome: "success", receipt: receipt() },
      { type: "deep_available", answerId: A, reason: "long", estSeconds: 40 },
    ]);
    expect(s.deepAvailable).toEqual({ reason: "long", estSeconds: 40 });
  });
});

describe("answerBridge: out-of-order guard", () => {
  it("drops events of another answer once an id is attached", () => {
    const s = fold([
      { type: "token", answerId: A, tier: "fast", text: "mine" },
      { type: "token", answerId: "ans-old", tier: "fast", text: " stale" },
      { type: "sources", answerId: "ans-old", tier: "fast", sources: [src("9")] },
      { type: "done", answerId: "ans-old", tier: "fast", outcome: "stopped", receipt: receipt() },
    ]);
    expect(s).toMatchObject({ answerId: A, text: "mine", sources: [] });
    expect(s.outcome).toBeUndefined();
  });

  it("an attached id from the handle wins over a late event of an earlier answer", () => {
    const s = fold([{ type: "token", answerId: "ans-old", tier: "fast", text: "x" }], initialBridge(A));
    expect(s.text).toBe("");
  });

  it("nothing but deep_available changes the message after done", () => {
    const s = fold([
      { type: "token", answerId: A, tier: "fast", text: "final" },
      { type: "done", answerId: A, tier: "fast", outcome: "success", receipt: receipt() },
      { type: "token", answerId: A, tier: "fast", text: " late" },
      { type: "sources", answerId: A, tier: "fast", sources: [src("5")] },
      { type: "warning", answerId: A, code: "weak_sources", message: "late" },
      { type: "done", answerId: A, tier: "fast", outcome: "stopped", receipt: receipt() },
    ]);
    expect(s).toMatchObject({ text: "final", outcome: "success", sources: [] });
    expect(s.notice).toBeUndefined();
  });
});

describe("finalizeBridge", () => {
  const result = (over: Partial<AnswerResult> = {}): AnswerResult => ({
    answerId: A, tier: "instant", outcome: "success", text: "Apply firm pressure. [1]", sources: [src("1")], receipt: receipt({ modelId: "grounding-guard", reasonCodes: ["answer:first-aid-card-snakebite"] }), ...over,
  });

  it("the result's text is authoritative (cards emit no tokens)", () => {
    const s = finalizeBridge(fold([{ type: "done", answerId: A, tier: "instant", outcome: "success", receipt: receipt() }]), result());
    expect(s.text).toBe("Apply firm pressure. [1]");
    expect(s.sources.map((c) => c.chunkId)).toEqual(["1"]);
  });

  it("sources = the result's kept ones; a declined answer still lists the shown ones", () => {
    const s0 = fold([
      { type: "sources", answerId: A, tier: "fast", sources: [src("1")] },
      { type: "warning", answerId: A, code: "weak_sources", message: "No source.", declined: true },
      { type: "done", answerId: A, tier: "fast", outcome: "success", receipt: receipt() },
    ]);
    const s = finalizeBridge(s0, result({ tier: "fast", text: "", sources: [] }));
    expect(s).toMatchObject({ text: "", declined: true, notice: "No source." });
    expect(s.sources).toEqual([]);
    expect(s.shownSources!.map((c) => c.chunkId)).toEqual(["1"]);
    expect(listedSources(s).map((c) => c.chunkId)).toEqual(["1"]);
    expect(listedSources(finalizeBridge(s0, result({ sources: [src("2")] }))).map((c) => c.chunkId)).toEqual(["2"]);
  });

  it("ignores another answer's result", () => {
    const s0 = fold([{ type: "token", answerId: A, tier: "fast", text: "mine" }]);
    expect(finalizeBridge(s0, result({ answerId: "ans-old", text: "other" }))).toBe(s0);
  });
});

describe("showsSafetyNote", () => {
  it("on done.safety and on the engine's health/safety cards", () => {
    expect(showsSafetyNote({ safety: true })).toBe(true);
    expect(showsSafetyNote({ receipt: receipt({ reasonCodes: ["grounding:fa-card-from-history", "grounding:fa-card-burn"] }) })).toBe(true);
    expect(showsSafetyNote({ receipt: receipt({ reasonCodes: ["answer:safety-fact-co-hazard"] }) })).toBe(true);
    expect(showsSafetyNote({ receipt: receipt({ reasonCodes: ["answer:first-aid-card-snakebite"] }) })).toBe(true);
    expect(showsSafetyNote({ receipt: receipt({ reasonCodes: ["route:lookup", "answer:facts-capital"] }) })).toBe(false);
    expect(showsSafetyNote({})).toBe(false);
  });
});
