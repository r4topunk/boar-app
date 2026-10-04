import { describe, it, expect } from "vitest";
import { CF_INSTRUCTION, CF_RETRIEVED, cfUserMessage, compareLine, constrainToFacts, countryByName, countryFacts, countryRows, rankOf } from "./countryFacts";

const facts = (q: string) => countryFacts(q)?.facts ?? null;
const n = (x: number) => Math.round(x).toLocaleString("en-US");
const row = (name: string) => {
  const r = countryByName(name);
  if (!r) throw new Error(`no row for ${name}`);
  return r;
};

describe("data", () => {
  it("covers at least 190 sovereign states, each with a capital, a population and an area", () => {
    const rows = countryRows();
    expect(rows.length).toBeGreaterThanOrEqual(190);
    for (const r of rows) {
      expect(r.capital?.length, r.name).toBeGreaterThan(0);
      expect(r.population, r.name).toBeGreaterThan(0);
      expect(r.areaKm2, r.name).toBeGreaterThan(0);
      expect(r.name, r.name).not.toMatch(/^Q\d+$/);
    }
    expect(CF_RETRIEVED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("leaves a field empty when Wikidata has none (never a guess)", () => {
    expect(row("Japan").driving).toBeUndefined();
    expect(row("Vatican City").plugs ?? []).toHaveLength(0);
  });
});

describe("slots", () => {
  it("capital", () => {
    const f = facts("What is the capital of Australia?");
    expect(f).toMatch(/^Facts:\n- Australia, capital: Canberra\n/);
    expect(f).toMatch(new RegExp(`Wikidata, ${CF_RETRIEVED}$`));
  });
  it("capital, possessive and terse forms", () => {
    expect(facts("Peru's capital")).toContain("Lima");
    expect(facts("Kenya capital city?")).toContain("Nairobi");
  });
  it("currency with code", () => {
    expect(facts("What currency does Japan use?")).toContain("Japan, currency: yen (JPY)");
    expect(facts("what currency should I bring to Thailand")).toContain("(THB)");
  });
  it("plug type and voltage (Brazil: Type N)", () => {
    const f = facts("What plug type and voltage does Brazil use?")!;
    expect(f).toContain("Type N");
    expect(f).toMatch(/Brazil, mains voltage: .*V/);
  });
  it("area in km² and sq mi, with its rank", () => {
    const f = facts("How big is Iceland in square kilometres?")!;
    expect(f).toContain(`Iceland, area: ${n(row("Iceland").areaKm2!)} km²`);
    expect(f).toMatch(/sq mi\)/);
    const r = rankOf("areaKm2", row("Iceland"))!;
    expect(f).toContain(`area rank: ${r.rank}`);
  });
  it("area rank is 1 for the largest country and counts the table", () => {
    expect(rankOf("areaKm2", row("Russia"))!.rank).toBe(1);
    const rank = rankOf("areaKm2", row("India"))!;
    expect(rank.rank).toBe(7);
    expect(rank.of).toBe(countryRows().length);
  });
  it("population carries its year", () => {
    const r = row("Iceland");
    expect(facts("What is the population of Iceland?")).toContain(`${n(r.population!)} people (${r.populationYear})`);
  });
  it("several slots in one question", () => {
    const f = facts("What are the capital and currency of Chile?")!;
    expect(f).toContain("Santiago");
    expect(f).toContain("Chilean peso");
  });
  it("calling code and time zone", () => {
    expect(facts("What is the calling code of Brazil?")).toContain("+55");
    expect(facts("What time zone is Japan in?")).toContain("UTC+09:00");
  });
  it("names and aliases: USA, UK, Czechia, Ivory Coast, Holland", () => {
    expect(facts("What is the capital of the USA?")).toContain("Washington");
    expect(facts("capital of the UK")).toContain("London");
    expect(facts("What is the capital of Czechia?")).toContain("Prague");
    expect(facts("What is the capital of Ivory Coast?")).toContain("Yamoussoukro");
    expect(facts("What currency does Holland use?")).toContain("euro");
  });
  it("a slot Wikidata lacks makes it abstain (Japan's driving side)", () => {
    expect(countryFacts("Which side of the road do they drive on in Japan?")).toBeNull();
  });
});

describe("comparison and lists", () => {
  it("population difference and ratio are computed from the two figures", () => {
    const a = row("Brazil"), b = row("Russia");
    const f = facts("Does Brazil have more people than Russia?")!;
    expect(f).toContain(`Brazil, population: ${n(a.population!)}`);
    expect(f).toContain(`Russia, population: ${n(b.population!)}`);
    expect(f).toContain(`difference ${n(a.population! - b.population!)} people`);
    expect(f).toContain(`ratio ${(Math.round((a.population! / b.population!) * 100) / 100).toLocaleString("en-US")} to 1`);
    expect(countryFacts("Does Brazil have more people than Russia?")!.mode).toBe("compare");
  });
  it("density ratio (Japan vs Germany) is population ÷ area", () => {
    const j = row("Japan"), g = row("Germany");
    const f = facts("Which is more densely populated, Japan or Germany, and by how much?")!;
    const dj = j.population! / j.areaKm2!, dg = g.population! / g.areaKm2!;
    expect(dj).toBeGreaterThan(dg);
    expect(f).toContain(`Japan, population density: ${(Math.round(dj * 10) / 10).toLocaleString("en-US")} people per km²`);
    expect(f).toContain("Japan is more densely populated than Germany");
    expect(f).toContain(`${(Math.round((dj / dg) * 100) / 100).toLocaleString("en-US")} times as dense`);
  });
  it("area comparison names the larger country and the km² difference", () => {
    const line = compareLine(row("Canada"), row("India"), "area")!;
    expect(line).toContain("Canada is larger than India by area");
    expect(line).toContain(`difference ${n(row("Canada").areaKm2! - row("India").areaKm2!)} km²`);
  });
  it('"which countries are bigger than India by area?" lists the 6 larger ones', () => {
    const a = countryFacts("Which countries are bigger than India by area?")!;
    expect(a.mode).toBe("list");
    expect(a.facts).toContain("(6): Russia");
    for (const c of ["Canada", "United States", "China", "Brazil", "Australia"]) expect(a.facts).toContain(c);
    expect(a.facts).not.toContain("Pakistan");
  });
  it("a list longer than 15 abstains", () => {
    expect(countryFacts("Which countries are bigger than Malta by area?")).toBeNull();
  });
  it("two countries without a numeric comparison abstain", () => {
    expect(countryFacts("What are the capitals of France and Germany?")).toBeNull();
    expect(countryFacts("Compare the food of Italy and Spain")).toBeNull();
  });
  it("three countries abstain", () => {
    expect(countryFacts("Which has more people, Brazil, Russia or India?")).toBeNull();
  });
});

describe("overview", () => {
  it('"Tell me about Japan" gives the standard lines', () => {
    const a = countryFacts("Tell me about Japan")!;
    expect(a.mode).toBe("overview");
    for (const s of ["capital: Tokyo", "currency: yen", "calling code: +81", "population:", "area:"]) expect(a.facts).toContain(s);
  });
  it("an overview with a list of asks (Singapore)", () => {
    const a = countryFacts("Give me a quick overview of Singapore: where it is, how it became independent, and what languages people speak there.");
    expect(a?.mode).toBe("overview");
    expect(a?.facts).toContain("Singapore, official languages:");
  });
  it("a facet of the country is not an overview", () => {
    expect(countryFacts("Tell me about the people of Japan")).toBeNull();
    expect(countryFacts("Tell me about Japan's economy")).toBeNull();
    expect(countryFacts("Tell me about the history of Japan")).toBeNull();
    expect(countryFacts("Tell me about snakebite statistics in India")).toBeNull();
    expect(countryFacts("Tell me about hiking in Peru")).toBeNull();
  });
});

describe("homonyms and lookalikes", () => {
  it("Georgia needs a country cue", () => {
    expect(countryFacts("What is the capital of Georgia?")).toBeNull();
    expect(countryFacts("What is the capital of Georgia, the country?")).not.toBeNull();
    expect(facts("What is the capital of the country of Georgia?")).toContain("Tbilisi");
    expect(countryFacts("What is the capital of Georgia, the US state? Atlanta?")).toBeNull();
  });
  it("Jordan, Turkey, Chad, China, Niger, Panama, Guinea", () => {
    expect(facts("What is the capital of Jordan?")).toContain("Amman");
    expect(countryFacts("How tall is Michael Jordan?")).toBeNull();
    expect(countryFacts("What currency does the Jordan river use? Air Jordan shoes price")).toBeNull();
    expect(facts("What is the capital of Turkey?")).toContain("Ankara");
    expect(countryFacts("What is the population of a turkey farm? Thanksgiving turkey recipe")).toBeNull();
    expect(facts("What is the capital of Chad?")).toContain("N'Djamena");
    expect(countryFacts("What is the population of Chad Smith's hometown?")).toBeNull();
    expect(facts("What is the capital of China?")).toContain("Beijing");
    expect(countryFacts("What is the area of a bone china plate? Fine china set")).toBeNull();
    expect(facts("What currency does Niger use?")).toContain("CFA");
    expect(countryFacts("What is the length of the Niger River?")).toBeNull();
    expect(facts("What is the population of Panama?")).toContain("Panama, population:");
    expect(countryFacts("What is the population of the Panama Canal?")).toBeNull();
    expect(facts("What is the capital of Guinea?")).toContain("Conakry");
    expect(facts("What is the capital of Guinea-Bissau?")).toContain("Bissau");
    expect(countryFacts("What is the population of a guinea pig colony?")).toBeNull();
  });
  it("New Mexico, Jersey and Northern Ireland are not countries here", () => {
    expect(countryFacts("What is the capital of New Mexico?")).toBeNull();
    expect(facts("What is the capital of Mexico?")).toContain("Mexico City");
    expect(countryFacts("What is the population of Jersey?")).toBeNull();
    expect(countryFacts("What is the capital of Northern Ireland?")).toBeNull();
  });
  it("subnational places abstain", () => {
    expect(countryFacts("What is the capital of Texas?")).toBeNull();
    expect(countryFacts("What is the population of Tokyo, Japan?")).toBeNull();
    expect(countryFacts("What is the population of Tokyo in Japan?")).toBeNull();
    expect(countryFacts("What is the area of Bavaria in Germany?")).toBeNull();
  });
  it("history, why and other topics abstain", () => {
    expect(countryFacts("Why did Japan invade China?")).toBeNull();
    expect(countryFacts("What is the history of Brazil?")).toBeNull();
    expect(countryFacts("How did Iceland get its capital?")).toBeNull();
    expect(countryFacts("What was the population of Japan in 1950?")).toBeNull();
    expect(countryFacts("Will the population of Nigeria double by 2050?")).toBeNull();
  });
  it("false friends of a slot word abstain", () => {
    expect(countryFacts("What is the capital gains tax in Canada?")).toBeNull();
    expect(countryFacts("What is the area code of Brazil?")).toBeNull();
    expect(countryFacts("How do I say capital in Japanese for Japan?")).toBeNull();
  });
  it("never on health, danger, venue or other languages", () => {
    expect(countryFacts("Is it safe to travel to Jordan?")).toBeNull();
    expect(countryFacts("Do I need malaria pills for Kenya, what is the capital?")).toBeNull();
    expect(countryFacts("Best restaurants in Mexico, what is the capital?")).toBeNull();
    expect(countryFacts("Qual é a capital do Brasil?")).toBeNull();
    expect(countryFacts("¿Cuál es la capital de Perú?")).toBeNull();
  });
  it("no fire without a country or a slot", () => {
    expect(countryFacts("How far is it from Paris to Rome?")).toBeNull();
    expect(countryFacts("What is the capital of the Ottoman Empire?")).toBeNull();
    expect(countryFacts("Is Japan nice?")).toBeNull();
    expect(countryFacts("")).toBeNull();
  });
});

describe("the 4B's part", () => {
  const f = facts("Does Brazil have more people than Russia?")!;
  it("keeps at most 2 sentences and strips citations", () => {
    expect(constrainToFacts("Brazil has more people than Russia [1]. It is bigger. Third sentence.", f)).toBe("Brazil has more people than Russia. It is bigger.");
  });
  it("drops a sentence with a number that is not in the facts", () => {
    expect(constrainToFacts("Brazil has 300 million people. Brazil has more people than Russia.", f)).toBe("Brazil has more people than Russia.");
  });
  it("accepts a rounded figure in million and the ratio", () => {
    expect(constrainToFacts("Brazil has about 214.2 million people, 1.47 times Russia's 146.1 million.", f)).toContain("214.2 million");
  });
  it("is empty when nothing is grounded", () => {
    expect(constrainToFacts("", f)).toBe("");
    expect(constrainToFacts("Brazil has 999 people.", f)).toBe("");
  });
  it("the instruction and user message carry the constraint", () => {
    expect(CF_INSTRUCTION).toMatch(/at most 2/i);
    expect(cfUserMessage("Q?", f)).toContain("Facts:");
    expect(cfUserMessage("Q?", f)).toContain("Question: Q?");
  });
});
