import { describe, it, expect } from "vitest";
import { factsAnswer, factEntities, factTemplates } from "./facts";

const text = (q: string) => factsAnswer(q)?.text ?? null;

describe("FACTS: the step-1 target items (bench v0.1, dev)", () => {
  it("lan-cmp-001: two-country population comparison → computed yes/no verdict", () => {
    const a = factsAnswer("Does Brazil have more people than Russia?")!;
    expect(a.template).toBe("population");
    expect(a.text).toMatch(/^Yes\. Brazil has more people than Russia: Brazil 21\d\.\d million \(20\d\d\) vs Russia 14\d\.\d million/);
    expect(text("Does Russia have more people than Brazil?")).toMatch(/^No\. Brazil has more people than Russia/);
    expect(text("Does Russia have fewer people than Brazil?")).toMatch(/^Yes\./);
  });
  it("lan-rsn-002: a building's height against a lake's depth", () => {
    expect(text("If you stood the Burj Khalifa on the deepest point of Lake Baikal, would its top stick out of the water?")).toMatch(
      /^No\. Burj Khalifa is 828 m tall; Lake Baikal is 1,642 m deep at its deepest point, so its top would be about 814 m below the surface/,
    );
  });
  it("lan-ref-001 / lan-ref-005: award winner by year, host city", () => {
    expect(text("Who received the Nobel Prize in Literature in 2017?")).toMatch(/2017: Kazuo Ishiguro\./);
    expect(text("Who received the Nobel Prize in Literature?")).toBeNull(); // no year → no fire
    expect(text("Which city hosted the 2016 Summer Olympics?")).toMatch(/held in Rio de Janeiro/);
  });
  it("lan-ref-004 / lan-exp-006 / lan-rsn-007: area, elevation (+ type, country), dates", () => {
    expect(text("How big is Iceland in square kilometres?")).toMatch(/^Iceland \(.*\): area 103,004 km²/);
    expect(text("What is Kilimanjaro, how high is it, and is it a volcano?")).toMatch(/Tanzania; type: dormant volcano.*elevation 5,895 m/);
    expect(text("In which year was the Berlin Wall built, and in which year did it come down?")).toMatch(/13 August 1961.*9 November 1989/);
  });
  it("trv-002: plugs and voltage are one template (electricity)", () => {
    expect(text("What plug type and voltage does Brazil use?")).toMatch(/Type C .*Type N .*127 V \/ 220 V/);
  });
  it("every answer carries the source line", () => {
    expect(text("What is the capital of Kenya?")).toMatch(/The capital of Kenya is Nairobi\.\n\nSource: Wikidata \(CC0\), offline table as of 2026-10-06\./);
  });
});

describe("FACTS: the trigger stays narrow", () => {
  it("no fire on multi-slot overviews (≥ 2 templates) or explanation wording", () => {
    expect(factsAnswer("What are the key facts about Montenegro: capital, currency, coastline and how it became independent?")).toBeNull();
    expect(factsAnswer("Give me the essentials on Kenya: its location, capital, official languages and year of independence.")).toBeNull();
    expect(factsAnswer("Give me a quick overview of Singapore: where it is, how it became independent, and what languages people speak there.")).toBeNull();
    expect(factsAnswer("Describe Greenland: who governs it, its capital, roughly how many people live there, and how much of it is covered by ice.")).toBeNull();
    expect(factsAnswer("Tell me about Japan")).toBeNull();
    expect(factTemplates("What is the capital and currency of Peru?")).toEqual(["capital", "currency"]);
    expect(factsAnswer("What is the capital and currency of Peru?")).toBeNull();
  });
  it("no fire on unsupported slots, set queries or an entity without the value", () => {
    expect(factsAnswer("Which is more densely populated, Japan or Germany, and by how much?")).toBeNull();
    expect(factsAnswer("Which countries are bigger than India by area?")).toBeNull();
    expect(factsAnswer("How long is the Great Wall of China, and can you really see it from the Moon?")).toBeNull();
    expect(factsAnswer("What is the capital of Lake Baikal?")).toBeNull();
    expect(factsAnswer("What is the population of Atlantis?")).toBeNull();
  });
  it("no fire on health, danger or non-questions", () => {
    expect(factsAnswer("I'm at 4,000 m in the Andes with a headache and nausea. What should I do?")).toBeNull();
    expect(factsAnswer("Is it safe to go to La Paz with the altitude?")).toBeNull();
    expect(factsAnswer("I love the capital of France")).toBeNull();
  });
  it("entities: longest name first, inner words never resolve twice; lone words must be capitalized", () => {
    expect(factEntities("When was the Berlin Wall built?").map((e) => e.n)).toEqual(["Berlin Wall"]);
    expect(factEntities("what is the population of iceland?")).toEqual([]);
    expect(factEntities("Which is longer, the Nile or the Amazon River?").length).toBeGreaterThanOrEqual(1);
  });
  it("comparison needs two entities with the value; a 'which' question gets the verdict without yes/no", () => {
    expect(text("Which has more people, Brazil or Russia?")).toMatch(/^Brazil has more people than Russia/);
    expect(factsAnswer("Is Iceland bigger than Brazil?")).toBeNull(); // "bigger" alone names no property
  });
  it("lookup is fast (warm)", () => {
    factsAnswer("How big is Iceland in square kilometres?");
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) factsAnswer("Does Brazil have more people than Russia?");
    expect((performance.now() - t0) / 200).toBeLessThan(5);
  });
});

describe("FACTS r2: data and trigger gates (DATA-REVIEW.md §4)", () => {
  it("gate 1: no founding year for countries; the Berlin Wall keeps its dates", () => {
    expect(factsAnswer("When was Italy founded?")).toBeNull();
    expect(factsAnswer("When was the United States founded?")).toBeNull();
    expect(text("In which year was the Berlin Wall built, and in which year did it come down?")).toMatch(/13 August 1961/);
  });
  it("gate 2: population only when dated >= 2020", () => {
    expect(factsAnswer("What is the population of the Netherlands?")).toBeNull(); // latest statement 2013
    expect(text("What is the population of Iceland?")).toMatch(/\(20(2\d)\)/);
  });
  it("gate 3: no former/unbuilt entities, no out-of-range values, no answer for a name with two entities", () => {
    expect(factsAnswer("How long is the Bian River?")).toBeNull();
    expect(factsAnswer("How tall is X-Seed 4000?")).toBeNull();
    expect(factsAnswer("How big is Lake Agassiz?")).toBeNull();
    expect(factsAnswer("What is the population of Bandung?")).toBeNull(); // city and regency share the label
    expect(factsAnswer("What is the capital of Georgia?")).toBeNull(); // the US state is not in the table
  });
  it("gate 4: nickname aliases removed; every word of a name must be typed capitalised", () => {
    expect(factsAnswer("How tall is the White House?")).toBeNull();
    expect(factsAnswer("How big is Michigan?")).toBeNull();
    expect(factsAnswer("How high is the Cape?")).toBeNull();
    expect(factsAnswer("How long is the Green River?")).toBeNull();
    expect(factsAnswer("How many people live in Garden City?")).toBeNull();
    expect(factsAnswer("How tall is Trump Tower?")).toBeNull();
    expect(factEntities("how deep is lake baikal?")).toEqual([]);
    expect(factEntities("How deep is Lake Baikal?").map((e) => e.n)).toEqual(["Lake Baikal"]);
  });
});
