import { describe, it, expect } from "vitest";
import { overrideText, overrideVerdict, routeOverride } from "./verdictOverride";
import { computeFromPlan } from "./computedVerdict";

const facts = (reply: string) => async () => reply;
const decide = async (q: string, answer: string, reply: string) => (await overrideVerdict(q, answer, facts(reply))).text;

describe("CVO: which-questions", () => {
  const Q = "Which is taller, Everest or K2?";
  const F = "Everest | 8849 | m\nK2 | 8611 | m";
  it("agree: null (the answer is returned byte-identical)", async () => {
    expect(await decide(Q, "Everest is taller than K2. At 8,849 m it tops the list.", F)).toBeNull();
  });
  it("disagree: only the first sentence changes; the rest is byte-identical; one Facts line", async () => {
    const answer = "K2 is taller than Everest. At 8,849 m, Everest tops the list. [1]";
    const out = await decide(Q, answer, F);
    expect(out).toBe("Everest is taller than K2. At 8,849 m, Everest tops the list. [1]\n\nFacts (model recall): Everest: height 8,849 m; K2: height 8,611 m");
  });
  it("unreadable answer verdict: no override", async () => {
    expect(await decide(Q, "Both are very tall mountains in Asia.", F)).toBeNull();
  });
  it("the facts don't parse: no override", async () => {
    expect(await decide(Q, "K2 is taller than Everest.", "I do not know")).toBeNull();
  });
});

describe("CVO: yes/no and threshold", () => {
  it("threshold: a Yes the figures contradict becomes the computed No", async () => {
    const out = await decide("Is Mont Blanc higher than 5,000 m?", "Yes, Mont Blanc is higher than 5,000 m. It towers over Chamonix.", "Mont Blanc | 4807 | m");
    expect(out).toMatch(/^No\. Mont Blanc is not higher than 5,000 m\.[^\n]* It towers over Chamonix\.\n\nFacts \(model recall\): /);
  });
  it("threshold agree: null", async () => {
    expect(await decide("Is Mont Blanc higher than 5,000 m?", "No, Mont Blanc is 4,807 m.", "Mont Blanc | 4807 | m")).toBeNull();
  });
  it("yes/no comparison: a No against a computed Yes", async () => {
    const out = await decide("Is Everest taller than K2?", "No. K2 is the tallest.", "Everest | 8849 | m\nK2 | 8611 | m");
    expect(out).toMatch(/^Yes\. Everest is taller than K2\. K2 is the tallest\.\n\nFacts \(model recall\): /);
  });
  it("answer without a leading Yes/No: no override", async () => {
    expect(await decide("Is Mont Blanc higher than 5,000 m?", "Mont Blanc stands at 4,807 m.", "Mont Blanc | 4807 | m")).toBeNull();
  });
});

describe("CVO: scope and guard", () => {
  it("routes compare and threshold only; others make no facts call", async () => {
    expect(routeOverride("Which is taller, Everest or K2?")?.kind).toBe("compare");
    expect(routeOverride("Is Mont Blanc higher than 5,000 m?")?.kind).toBe("threshold");
    expect(routeOverride("What is the capital of France?")).toBeNull();
    let calls = 0;
    const r = await overrideVerdict("What is the capital of France?", "Paris.", async () => (calls++, ""));
    expect(r).toEqual({ routed: false, text: null });
    expect(calls).toBe(0);
    expect(routeOverride("Did the Taj Mahal get built before 1700?")).toBeNull();
  });
  it("sanity guard fail (Titanic in km): computed is null, the answer stands, the facts call did run", async () => {
    let calls = 0;
    const r = await overrideVerdict("Which is longer, the Titanic or the Queen Mary 2?", "The Titanic is longer than the Queen Mary 2.", async () => (calls++, "Titanic | 269 | km\nQueen Mary 2 | 345 | m"));
    expect(r).toMatchObject({ routed: true, text: null });
    expect(calls).toBe(1);
  });
  it("overrideText with no computed verdict is null", () => {
    const plan = routeOverride("Which is taller, Everest or K2?")!;
    expect(overrideText("Which is taller, Everest or K2?", "K2 is taller than Everest.", plan, null)).toBeNull();
  });
  it("a throwing generate abstains", async () => {
    const r = await overrideVerdict("Which is taller, Everest or K2?", "K2 is taller than Everest.", async () => {
      throw new Error("boom");
    });
    expect(r.text).toBeNull();
    const plan = routeOverride("Which is taller, Everest or K2?")!;
    expect(await computeFromPlan(plan, async () => { throw new Error("x"); })).toBeNull();
  });
});
