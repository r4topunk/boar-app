import { describe, it, expect } from "vitest";
import { arithmeticAnswer } from "./arithmetic";
import { calculate } from "./calculators";
import { classifyTask } from "./classify";
import { temperatureConversion } from "./context";
import { numericGuard, numericIntent } from "./numguard";

// A pasted run of digits made four unanchored number patterns restart at every digit: quadratic time,
// about 0.7 s at 8,000 digits on a desktop and minutes on a phone. A number now cannot start inside
// another number. The bound is loose on purpose (a busy CI runner); the quadratic version took seconds at this length.
describe("long digit runs stay linear", () => {
  const run = "1".repeat(20000);
  const queries = [`what is ${run} + 2`, `${run} °C in fahrenheit`, `how far is ${run} km and back by car`];
  const fns: Array<[string, (q: string) => unknown]> = [
    ["calculate", (q) => calculate(q, false)],
    ["temperatureConversion", (q) => temperatureConversion(q, false)],
    ["classifyTask", (q) => classifyTask(q)],
    ["numericIntent", (q) => numericIntent(q)],
    ["numericGuard", (q) => numericGuard(q, false)],
  ];
  for (const [name, fn] of fns) {
    it(`${name} answers a 20,000-digit question in under 1,000 ms`, () => {
      for (const q of queries) {
        const t = performance.now();
        fn(q);
        expect(performance.now() - t).toBeLessThan(1000);
      }
    });
  }
  it("still reads the numbers it read before", () => {
    expect(temperatureConversion("What is 30 °C in Fahrenheit?", false)).toMatch(/30 °C = 86 °F/);
    expect(classifyTask("what is 12 * 7")).toBe("calculate");
    expect(numericIntent("2.2 bar in psi?")).toBe(true);
  });
});

// ENGFIX-CALC-REGEX (2026-10-23): the arithmetic shortcut's NUM was still unanchored; "I have <5,000 digits> L of water ..." took
// 0.9 s and 20,000 digits 3.7 s on a desktop (the native app's fix 50346c59 only reached the calculators). 50 ms is the budget.
describe("a 20,000-digit question is classified in under 50 ms by every number shortcut", () => {
  const run = "9".repeat(20000);
  const queries = [
    run,
    `${run} L per 100 km in mpg?`,
    `I have ${run} L of water and 5 L jerrycans. How many jerrycans do I need?`,
    `what is ${run} + 2`,
    `my heater burns ${run} kg per hour, how many hours does a 9 kg tank last?`,
  ];
  const fns: Array<[string, (q: string) => unknown]> = [
    ["arithmeticAnswer", (q) => arithmeticAnswer(q)],
    ["calculate", (q) => calculate(q, false)],
    ["calculate (pt)", (q) => calculate(q, true)],
    ["classifyTask", (q) => classifyTask(q)],
    ["numericIntent", (q) => numericIntent(q)],
    ["numericGuard", (q) => numericGuard(q, false)],
  ];
  for (const [name, fn] of fns) {
    it(`${name}`, () => {
      fn("warm up 12 L per 100 km in mpg, 20 C in F"); // compile the patterns outside the timed window
      for (const q of queries) {
        const t = performance.now();
        fn(q);
        expect(performance.now() - t, `${q.slice(0, 40)}...`).toBeLessThan(50);
      }
    });
  }
  it("still answers the normal arithmetic questions", () => {
    expect(arithmeticAnswer("A heater burns 0.5 kg per hour. How many hours does a 9 kg tank last?")?.text).toMatch(/18/);
    expect(arithmeticAnswer("I walk 3,000 steps per hour. How many hours for 12,000 steps?")?.text).toMatch(/4/);
  });
});
