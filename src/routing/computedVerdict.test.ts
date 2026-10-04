import { describe, it, expect } from "vitest";
import { computedVerdictAnswer, constrainSentences, factsPrompt, parseFacts, routeVerdict, sameName } from "./computedVerdict";

/** A fake model: the facts call gets `facts`, the optional sentence call gets `sentences`. */
const fake = (facts: string, sentences = "") => async (system: string) => (system.startsWith("Write one") ? sentences : facts);
const run = (q: string, facts: string, sentences = "") => computedVerdictAnswer(q, fake(facts, sentences), { noSentences: !sentences });

describe("CV router: what fires", () => {
  it("two-entity comparison, which-form and yes/no form", () => {
    expect(routeVerdict("Which is denser, gold or lead?")).toMatchObject({ kind: "compare", q: "density", form: "which" });
    expect(routeVerdict("Which has more people, North Korea or South Korea?")).toMatchObject({ kind: "compare", q: "population", form: "which" });
    expect(routeVerdict("Burj Khalifa or Shanghai Tower, which one's taller?")).toMatchObject({ kind: "compare", q: "height" });
    expect(routeVerdict("Is the Eiffel Tower taller than the Empire State Building, or is it the reverse?")).toMatchObject({ kind: "compare", form: "yesno", q: "height" });
    expect(routeVerdict("Does Washington DC have more people than Wyoming?")).toMatchObject({ kind: "compare", q: "population", a: { name: "Washington DC" } });
    expect(routeVerdict("which has more people north korea or south korea")).toMatchObject({ kind: "compare", q: "population" });
  });
  it("threshold: a number with a unit, a count, a year, an event", () => {
    expect(routeVerdict("Is Mount Everest taller than 8,000 m?")).toMatchObject({ kind: "threshold", q: "height", op: "gt" });
    expect(routeVerdict("Does Brazil have over 200 million people?")).toMatchObject({ kind: "threshold", q: "population", verb: "have" });
    expect(routeVerdict("Does Jupiter have more than 50 known moons?")).toMatchObject({ kind: "threshold", q: "count" });
    expect(routeVerdict("Is absolute zero colder than -270 °C?")).toMatchObject({ kind: "threshold", q: "temperature", op: "lt" });
    expect(routeVerdict("Did the French Revolution start before 1800?")).toMatchObject({ kind: "year", op: "before", year: 1800 });
    expect(routeVerdict("Was the Panama Canal opened before World War II?")).toMatchObject({ kind: "compare", q: "year", events: true });
  });
  it("superlative yes/no, with its scope and qualifier", () => {
    expect(routeVerdict("Is the Danube the longest river in Europe?")).toMatchObject({ kind: "superlative", q: "length", category: "river", scope: "in Europe" });
    expect(routeVerdict("Is Lake Superior the biggest freshwater lake in the world by volume?")).toMatchObject({ kind: "superlative", q: "volume", by: "volume" });
    expect(routeVerdict("Is Vatican City the smallest country in the world?")).toMatchObject({ kind: "superlative", dir: "min", q: "area" });
    expect(routeVerdict("Is the blue whale the largest animal that has ever lived?")).toMatchObject({ kind: "superlative", q: "mass" });
  });
  it("a figure given in the question for one entity is kept, not asked", () => {
    const p = routeVerdict("Is Mount Rainier (14,411 ft) taller than Mont Blanc?");
    expect(p).toMatchObject({ kind: "compare", a: { name: "Mount Rainier" } });
    expect((p as any).a.given.base).toBeCloseTo(4392.4, 0);
  });
  it("a ratio ('more than twice') carries its factor", () => {
    expect(routeVerdict("is earth's diameter more than twice the diameter of mars")).toMatchObject({ kind: "compare", q: "diameter", factor: 2, b: { name: "Mars" } });
  });
  it("distance and literal questions are computed without a model", () => {
    expect(routeVerdict("Is London closer to Moscow or to New York?")).toMatchObject({ kind: "distance" });
    expect(routeVerdict("Is 100 °F hotter than 40 °C?")).toMatchObject({ kind: "literal" });
  });
});

describe("CV router: negatives (it never fires on these)", () => {
  const NEG = [
    "How does compound interest work?",
    "Why is the sky blue?",
    "What's the difference between weather and climate?",
    "What is the capital of Australia?",
    "How should I treat a minor burn at home?",
    "Is it safe to drink water from a river taller than a house?",
    "My dog was bitten by a snake, is it more dangerous than a spider bite?",
    "Which is better, Paris or Rome?",
    "Which restaurant is bigger, the one near me or the other one?",
    "Is 10 mg of ibuprofen more than a child's dose?",
    "How many km is 5 miles?",
    "Which currency is stronger, the euro or the dollar?",
    "Should I buy bitcoin before 2030?",
    "Where does Saturn rank among the planets by size?",
    "Is the Eiffel Tower in Paris?",
    "Hi there",
    "What are the emergency numbers in Japan?",
    "Which time zone is ahead, Tokyo or Berlin?",
    "Is it hotter than 40 °C in the Sahara in summer, and what should I pack?",
    "Os astronautas andaram na Lua antes de 1970?",
  ];
  for (const q of NEG) it(`no fire: ${q.slice(0, 50)}`, () => expect(routeVerdict(q)).toBeNull());
  it("a multi-line or very long message is left alone", () => {
    expect(routeVerdict("Is Everest taller than K2?\nAlso tell me about the weather and my trip plans")).toBeNull();
    expect(routeVerdict(`Is Mount Everest taller than 8,000 m? ${"x ".repeat(200)}`)).toBeNull();
  });
});

describe("CV facts: prompt and parser", () => {
  it("asks only for what the question did not give, the items by name (an index would be echoed back as the figure)", () => {
    const p = routeVerdict("Which is taller, K2 or Kangchenjunga?")!;
    const f = factsPrompt(p)!;
    expect(f.user).toMatch(/Items:\n- K2\n- Kangchenjunga$/);
    expect(f.user).not.toMatch(/^\s*1\./m);
    expect(f.system).toMatch(/<item name> \| <number> \| <unit>/);
    const g = factsPrompt(routeVerdict("Kilimanjaro vs Mount Whitney (14,505 ft) - which summit is higher?")!)!;
    expect(g.user).toMatch(/Items:\n- Kilimanjaro$/);
  });
  it("parses '<number> | <unit> | <year>' lines, tolerating an index, a name, bullets and commas", () => {
    const r = parseFacts("1. 8,611 | m | 2020\n- K2 | 8586 | m | -\n", 2, "height");
    expect(r[0]?.base).toBe(8611);
    expect(r[1]?.base).toBe(8586);
  });
  it("maps lines to items by the name they echo, whatever the order, and by position when they don't", () => {
    const r = parseFacts("Lead | 11.34 | g/cm3 | -\nGold | 19.3 | g/cm3 | -", ["Gold", "Lead"], "density");
    expect(r[0]?.raw).toBe(19.3);
    expect(r[1]?.raw).toBe(11.34);
    const p = parseFacts("19.3 | g/cm3 | -\n11.34 | g/cm3 | -", ["Gold", "Lead"], "density");
    expect(p[0]?.raw).toBe(19.3);
    expect(p[1]?.raw).toBe(11.34);
  });
  it("a scale word leads the unit: '1412 | million', '9.98 | million km²', '3.9 | trillion | USD'", () => {
    expect(parseFacts("China | 1412 | million | 2023", ["China"], "population")[0]?.base).toBe(1.412e9);
    expect(parseFacts("Canada | 9.98 | million km² | 2023", ["Canada"], "area")[0]?.base).toBeCloseTo(9.98e12, -6);
    expect(parseFacts("France | 3.05 | trillion | 2023", ["France"], "gdp")[0]?.base).toBeCloseTo(3.05e12, -6);
  });
  it("a decimal that looks like a list index is not eaten (19.3, not 3)", () => {
    expect(parseFacts("19.3 | g/cm3 | -", 1, "density")[0]?.raw).toBe(19.3);
  });
  it("unknown unit, wrong unit family, '?', a negative size and a missing line all parse to null", () => {
    expect(parseFacts("8611 | parsecs | -", 1, "height")[0]).toBeNull();
    expect(parseFacts("8611 | kg | -", 1, "height")[0]).toBeNull();
    expect(parseFacts("? | ? | ?", 1, "height")[0]).toBeNull();
    expect(parseFacts("-5 | m | -", 1, "height")[0]).toBeNull();
    expect(parseFacts("I think it is about 8,611 m", 1, "height")[0]).toBeNull();
    expect(parseFacts("8611 | m | -", 2, "height")[1]).toBeNull();
  });
  it("years: era and sign", () => {
    expect(parseFacts("753 | BC", 1, "year")[0]?.base).toBe(-753);
    expect(parseFacts("1969 | AD", 1, "year")[0]?.base).toBe(1969);
  });
});

describe("CV verdicts: unit math and rendering", () => {
  it("which-form: gold vs lead (g/cm3 against kg/m3 is reconciled)", async () => {
    const r = await run("Which is denser, gold or lead?", "19300 | kg/m3 | -\n11.34 | g/cm3 | -");
    expect(r?.verdict).toBe("Gold is denser than lead.");
    expect(r?.winner).toBe("gold");
    expect(r?.text).toMatch(/^Gold is denser than lead\.\n\nFacts:\n- Gold: average density 19,300 kg\/m³\n- Lead: average density 11\.34 g\/cm³ \(= 11,340 kg\/m³\)/);
  });
  it("threshold in another unit: 4,808 m against 5,000 ft", async () => {
    const r = await run("Is Mont Blanc higher than 5,000 ft?", "4808 | m | 2020");
    expect(r?.yes).toBe(true);
    expect(r?.verdict).toBe("Yes. Mont Blanc is higher than 5,000 ft.");
  });
  it("threshold, no: the model's own figure decides, whatever it then 'says'", async () => {
    const r = await run("Is Mont Blanc higher than 5,000 m?", "4,808 | m | 2020");
    expect(r?.yes).toBe(false);
    expect(r?.verdict).toBe("No. Mont Blanc is not higher than 5,000 m.");
  });
  it("threshold with miles: 3,730 km against 2,000 miles, with the conversion shown", async () => {
    const r = await run("Is the Mississippi River more than 2,000 miles long?", "3730 | km | -");
    expect(r?.verdict).toBe("Yes. The Mississippi River is more than 2,000 mi long.");
    expect(r?.text).toMatch(/3,730 km \(= 2,318 mi\)/);
  });
  it("temperature threshold across °C and °F", async () => {
    const r = await run("does water boil above 200 °F at sea level?", "100 | °C | -");
    expect(r?.yes).toBe(true);
    expect(r?.text).toMatch(/100 °C \(= 212 °F\)/);
  });
  it("count threshold", async () => {
    const r = await run("Does Jupiter have more than 50 known moons?", "95 | count | 2024");
    expect(r?.verdict).toBe("Yes. Jupiter has more than 50 known moons.");
    expect((await run("Does Jupiter have more than 100 known moons?", "95 | count | 2024"))?.verdict).toBe("No. Jupiter does not have more than 100 known moons.");
  });
  it("population in words ('216 million') and a scale", async () => {
    const r = await run("Does Brazil have over 200 million people?", "216 million | people | 2023");
    expect(r?.yes).toBe(true);
  });
  it("year threshold and event against event", async () => {
    expect((await run("Did humans land on the Moon before 1970?", "1969 | AD"))?.verdict).toBe("Yes. Humans landed on the Moon in 1969, which is before 1970.");
    expect((await run("Was the Taj Mahal built after 1700?", "1653 | AD"))?.verdict).toBe("No. The Taj Mahal was built in 1653, which is not after 1700.");
    const e = await run("did the titanic sink before world war 1 started", "1912 | AD\n1914 | AD");
    expect(e?.yes).toBe(true);
  });
  it("older / first with BC years", async () => {
    const r = await run("Which came first, the University of Oxford or the Aztec Empire?", "1096 | AD\n1325 | AD");
    expect(r?.winner).toBe("the University of Oxford");
    const s = await run("Which is older, the Colosseum or the Parthenon?", "80 | AD\n438 | BC");
    expect(s?.winner).toBe("the Parthenon");
  });
  it("superlative: the model's own top list decides; the leader is named", async () => {
    const reply = "Volga | 3,531 | km\nDanube | 2,850 | km\nUral | 2,428 | km\nDanube | 2,850 | km";
    const r = await run("Is the Danube the longest river in Europe?", reply);
    expect(r?.yes).toBe(false);
    expect(r?.winner).toBe("Volga");
    expect(r?.verdict).toBe("No. The Danube is not the longest river in Europe; Volga is ahead of it.");
    const y = await run("Is the Volga the longest river in Europe?", reply);
    expect(y?.yes).toBe(true);
  });
  it("superlative: an item the model left out of its top 3 is judged by its own line", async () => {
    const r = await run("Is the Nile the longest river in Africa?", "Congo | 4,700 | km\nNiger | 4,180 | km\nZambezi | 2,574 | km\nNile | 6,650 | km");
    expect(r?.yes).toBe(true);
  });
  it("ratio compare: 12,742 km is not more than twice 6,779 km", async () => {
    const r = await run("is earth's diameter more than twice the diameter of mars", "12742 | km | -\n6779 | km | -");
    expect(r?.yes).toBe(false);
    expect(r?.verdict).toMatch(/about 1\.88 times/);
  });
  it("a given figure and a modelled one are compared in one unit", async () => {
    const r = await run("Kilimanjaro vs Mount Whitney (14,505 ft) - which summit is higher?", "5895 | m | -");
    expect(r?.winner).toBe("Kilimanjaro");
  });
  it("distance and literal questions need no model call and are right", async () => {
    const never = async () => {
      throw new Error("model called");
    };
    const d = await computedVerdictAnswer("Is London farther from New York or from Cairo?", never);
    expect(d?.winner).toBe("New York City");
    const l = await computedVerdictAnswer("Is 100 °F hotter than 40 °C?", never);
    expect(l?.yes).toBe(false);
    const eq = await computedVerdictAnswer("Is -40 °C colder than -40 °F?", never);
    expect(eq?.verdict).toBe("No. -40 °C and -40 °F are equal.");
  });
});

describe("CV abstains (null: the normal path answers)", () => {
  it("parse failure, missing line, unknown unit, unit mismatch, tie", async () => {
    expect(await run("Which is denser, gold or lead?", "19.3 | g/cm3 | -")).toBeNull();
    expect(await run("Which is denser, gold or lead?", "heavy | stuff | -\nheavier | stuff | -")).toBeNull();
    expect(await run("Which is denser, gold or lead?", "19.3 | g/cm3 | -\n11.34 | parsecs | -")).toBeNull();
    expect(await run("Which is taller, K2 or Kangchenjunga?", "8611 | m | -\n8611 | m | -")).toBeNull();
    expect(await run("Which is taller, K2 or Kangchenjunga?", "8611 | m | -\n2 | kg | -")).toBeNull();
    expect(await run("Is Mount Everest taller than 8,849 m?", "8849 | m | -")).toBeNull();
    expect(await run("Did humans land on the Moon before 1969?", "1969 | AD")).toBeNull();
  });
  it("a figure of the wrong family for the question (a mass for a height) abstains", async () => {
    expect(await run("Is Mount Everest taller than 8,000 m?", "8849 | kg | -")).toBeNull();
  });
  it("superlative with a single usable line, or a tie with the leader, abstains", async () => {
    expect(await run("Is the Danube the longest river in Europe?", "Volga | ? | ?\nDanube | ? | ?")).toBeNull();
    expect(await run("Is the Danube the longest river in Europe?", "Volga | 2,850 | km\nUral | 2,428 | km\nOb | 2,000 | km\nDanube | 2,850 | km")).toBeNull();
  });
  it("a failing model call abstains instead of throwing", async () => {
    const r = await computedVerdictAnswer("Which is denser, gold or lead?", async () => {
      throw new Error("engine gone");
    });
    expect(r).toBeNull();
  });
});

describe("CV render: model sentences are constrained to the facts", () => {
  const facts = "Gold is denser than lead. Gold: average density 19.3 g/cm³ Lead: average density 11.34 g/cm³";
  it("keeps up to two sentences whose numbers all come from the facts", () => {
    const out = constrainSentences("Gold has a density of 19.3 g/cm³, which is much higher than lead. Lead is about 11.34 g/cm³. A third sentence here that is dropped.", facts);
    expect(out).toBe("Gold has a density of 19.3 g/cm³, which is much higher than lead. Lead is about 11.34 g/cm³.");
  });
  it("drops a sentence with a number that is not in the facts, a verdict restatement and a hedge", () => {
    expect(constrainSentences("Gold melts at 1,064 degrees. Yes, gold is denser. However, it might vary.", facts)).toBe("");
  });
  it("the rendered answer is verdict, Facts, then the sentences", async () => {
    const r = await run("Which is denser, gold or lead?", "19.3 | g/cm3 | -\n11.34 | g/cm3 | -", "Gold is about 19.3 g/cm³ and lead is about 11.34 g/cm³, so gold packs more mass into the same space.");
    const parts = r!.text.split("\n\n");
    expect(parts[0]).toBe("Gold is denser than lead.");
    expect(parts[1]).toMatch(/^Facts:/);
    expect(parts[2]).toMatch(/^Gold is about 19\.3/);
  });
  it("without usable sentences the answer is just the verdict and the facts", async () => {
    const r = await run("Which is denser, gold or lead?", "19.3 | g/cm3 | -\n11.34 | g/cm3 | -", "Gold melts at 1064 degrees.");
    expect(r!.text.split("\n\n")).toHaveLength(2);
  });
});

describe("CV names", () => {
  it("matches two spellings of one thing and not two different ones", () => {
    expect(sameName("the Mississippi River", "Mississippi")).toBe(true);
    expect(sameName("US", "United States of America")).toBe(true);
    expect(sameName("South Sudan", "Sudan")).toBe(true); // subset by design; the superlative then reads the item's own line
    expect(sameName("Lake Baikal", "Lake Superior")).toBe(false);
  });
});
