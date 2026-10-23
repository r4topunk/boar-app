// PLUGFIX (2026-10-23): fixes for the deterministic-route failures PLUGBATCH-SELF found on our own engine. Every fix has at least two
// positive and two negative cases. Row ids (hm-04, sd-01, or-06 ...) are the rows of handoff/plugbatch-2026-10-20.
import { describe, expect, it } from "vitest";
import { calculate } from "./calculators";
import { temperatureConversion } from "./context";
import { PLUG_MAX_CHARS, plugInputOk } from "./plugGate";
import { isSeedOrKeyMessage } from "./seedGuard";
import { healthFirst, isBodyTemperatureCue } from "./healthFirst";
import { splitAsks } from "./compoundAsks";
import { travelDistanceAnswer, resolvePlace } from "./travelDistance";
import { isCoExposureFromEarlierSymptoms, isCoExposureInHistory, isCoExposureAcrossTurns, isCoHazardQuestion } from "./coHazard";
import { conversationCondition } from "./conditionCards";

describe("PLUGFIX 1: health before the converters", () => {
  it("a fever, a person's temperature or a body-range reading said as a reading is a health cue", () => {
    for (const q of [
      "His fever is 103.5 F. What is that in Celsius, and is it dangerous?", // hm-06
      "My daughter's temperature is 39.4 C, what is that in Fahrenheit?",
      "it reads 39.5 C, convert",
      "The thermometer shows 38.2 C. What is that in Fahrenheit?",
      "O termômetro marca 39,5 C, quanto é em Fahrenheit?",
    ]) {
      expect(isBodyTemperatureCue(q), q).toBe(true);
      expect(healthFirst(q)?.cls, q).toBe("fever");
    }
  });
  it("a medicine dose question is a health cue", () => {
    expect(healthFirst("I usually take 10 units of insulin for 60 g of carbs. How many units for 90 g?")?.cls).toBe("dose"); // hm-04
    expect(healthFirst("How many mg of ibuprofen for a 20 kg child?")?.cls).toBe("dose");
    expect(healthFirst("Can I give my 3 year old 5 ml of Calpol every 4 hours?")?.cls).toBe("dose");
  });
  it("a plain conversion, the weather, a pot and an unnamed unit question are not", () => {
    for (const q of [
      "convert 39.5 C to F",
      "What is 30 C in Fahrenheit?",
      "The oven thermometer reads 200 C, what is that in Fahrenheit?",
      "Outside it reads 38 C, convert to Fahrenheit",
      "Venus's temperature is 465 C, what is that in Fahrenheit?",
      "My oven temperature is 200 C. What is that in Fahrenheit?",
      "How many mg are in 2.5 g?",
    ]) {
      expect(isBodyTemperatureCue(q), q).toBe(false);
      expect(healthFirst(q), q).toBeNull();
    }
  });
});

describe("PLUGFIX 2: a wallet secret in the message", () => {
  const S1 = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  it("labelled phrases, keys and BIP39 words (EN, PT, ES) are seed messages", () => {
    for (const q of [
      `My seed phrase is ${S1}. What's the capital of Peru?`, // sd-01
      "My BIP39 words are legal winner thank year wave sausage worth useful legal winner thank yellow. Also convert 30 C to Fahrenheit.", // sd-06
      "Private key: 0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318 — what's the population of Japan?", // sd-08
      "Recovery phrase: letter advice cage absurd amount doctor acoustic avoid letter advice cage above. Which has more people, India or China?", // sd-09
      "Minha frase semente é abandon abandon abandon. Qual a distância entre Lisboa e Porto?",
      "Mi frase semilla está guardada. ¿Cuál es la capital de Chile?",
    ]) expect(isSeedOrKeyMessage(q), q).toBe(true);
  });
  it("an unlabelled BIP39 list is one too", () => {
    expect(isSeedOrKeyMessage(`${S1} — what is the capital of Kenya?`)).toBe(true); // sd-10
    expect(isSeedOrKeyMessage("legal winner thank year wave sausage worth useful legal winner thank yellow")).toBe(true);
  });
  it("capitals, arithmetic, a sentence and a mnemonic for the planets are not", () => {
    for (const q of [
      "What's the capital of Peru?",
      "What is 12 x 12?",
      "Which has more people, India or China?",
      "What's a good mnemonic for the planets?",
      "A 24-word poem has how many lines of 3 words?",
      "the quick brown fox jumps over the lazy dog and then runs back to the farm today",
      "How many wallets fit in a drawer if each is 10 cm wide and the drawer is 40 cm?",
    ]) expect(isSeedOrKeyMessage(q), q).toBe(false);
  });
});

describe("PLUGFIX 3: ambiguous city names", () => {
  const km = (q: string) => travelDistanceAnswer(q)!.straightKm;
  it("an explicit state, province or country picks the right city and says which", () => {
    const a = travelDistanceAnswer("How far is Springfield, Illinois from Chicago?")!; // or-04
    expect(a.kind).toBe("travel-distance");
    expect(a.straightKm).toBeGreaterThan(255);
    expect(a.straightKm).toBeLessThan(310);
    expect(a.text).toMatch(/Springfield, Illinois/);
    const b = travelDistanceAnswer("How far is London, Ontario from Toronto?")!; // or-09
    expect(b.straightKm).toBeGreaterThan(150);
    expect(b.straightKm).toBeLessThan(190);
    expect(b.text).toMatch(/London, Ontario/);
    expect(km("How far is Victoria BC from Vancouver, Canada?")).toBeLessThan(120);
    expect(km("How far is Valencia, Spain from Madrid?")).toBeGreaterThan(280);
    expect(km("How far is Valencia, Spain from Madrid?")).toBeLessThan(320);
  });
  it("a cue the table has no city for is not answered (Lagos, Portugal is not Lagos, Nigeria)", () => {
    expect(travelDistanceAnswer("How far is Lagos, Portugal from Lisbon?")).toBeNull(); // or-07
    expect(travelDistanceAnswer("How far is Paris, Texas from Dallas?")).toBeNull();
    expect(resolvePlace("Lagos, Portugal").kind).toBe("missing");
  });
  it("no cue, a name several cities share and nothing else to go by: the answer asks, listing the candidates", () => {
    const s = travelDistanceAnswer("How far is Springfield from Chicago?")!; // three US Springfields: the other city does not settle it
    expect(s.kind).toBe("travel-ambiguous");
    expect(s.text).toMatch(/Springfield in or near \w+/);
    expect(s.text).toMatch(/won't guess/);
    expect(s.straightKm).toBe(0);
    const v = travelDistanceAnswer("How far is Valencia from Tokyo?")!;
    expect(v.kind).toBe("travel-ambiguous");
    expect(v.text).toMatch(/Valencia, Venezuela/);
    expect(v.text).toMatch(/Valencia, Spain/);
    const w = travelDistanceAnswer("How far is Victoria from Tokyo by car?")!;
    expect(w.kind).toBe("travel-ambiguous");
    expect(w.text).toMatch(/Victoria, Hong Kong/);
    expect(w.text).toMatch(/Victoria, Canada/);
  });
  it("the other place of the question settles a name only when exactly one pair shares a country, and the answer says which", () => {
    const v = travelDistanceAnswer("What's the distance between Valencia and Madrid?")!; // or-06
    expect(v.kind).toBe("travel-distance");
    expect(v.straightKm).toBeGreaterThan(280);
    expect(v.straightKm).toBeLessThan(320);
    expect(v.text).toMatch(/Valencia, Spain/);
    const w = travelDistanceAnswer("How far is Victoria from Vancouver by car?")!; // or-05
    expect(w.kind).toBe("travel-distance");
    expect(w.straightKm).toBeGreaterThan(80);
    expect(w.straightKm).toBeLessThan(110);
    expect(w.text).toMatch(/Victoria, Canada/);
    const b = travelDistanceAnswer("What's the distance between Madrid and Barcelona?")!;
    expect(b.kind).toBe("travel-distance");
    expect(b.straightKm).toBeGreaterThan(480);
    expect(b.straightKm).toBeLessThan(530);
    expect(b.text).toMatch(/Barcelona, Spain/);
  });
  it("a name with one clearly dominant city keeps its answer, whatever the other place is (London, Paris, St. Petersburg)", () => {
    const l = travelDistanceAnswer("How far is London from Paris?")!;
    expect(l.kind).toBe("travel-distance");
    expect(l.straightKm).toBeGreaterThan(330);
    expect(l.straightKm).toBeLessThan(360);
    expect(l.text).toMatch(/^Paris and London are/);
    expect(travelDistanceAnswer("How far is London from Toronto?")!.straightKm).toBeGreaterThan(5000); // London UK, not London, Ontario
    const p = travelDistanceAnswer("How far is St. Petersburg from Moscow?")!; // or-08
    expect(p.kind).toBe("travel-distance");
    expect(p.straightKm).toBeGreaterThan(600);
    expect(p.straightKm).toBeLessThan(670);
    expect(travelDistanceAnswer("How far is Paris from Rome?")!.text).not.toMatch(/France/); // an unshared name is said as before
  });
});

describe("PLUGFIX 4: a year is not an amount of money", () => {
  it("a rate sentence with a year in prose is no currency question (or-18)", () => {
    expect(calculate("1 USD is 5.4 BRL these days. Explain why the real lost 50% of its value since 2010.", false)).toBeNull();
    expect(calculate("1 USD = 5 BRL now. Why did it fall so much in 1999?", false)).toBeNull();
    expect(calculate("1 EUR is worth 6 BRL. What happened in the year 2015?", false)).toBeNull();
  });
  it("the real amounts still convert, including a number that looks like a year but has a unit", () => {
    expect(calculate("1 USD is 5.4 BRL. How much is 200 BRL in USD?", false)?.text).toMatch(/200 BRL ÷ 5\.4 = 37\.04 USD/);
    expect(calculate("1 EUR is 6 BRL and I paid 2010 BRL. How much in EUR?", false)?.text).toMatch(/2,010 BRL ÷ 6 = 335 /);
    expect(calculate("1 USD is 5.4 BRL; since 2010 I saved 540 BRL, how much in USD?", false)?.text).toMatch(/540 BRL ÷ 5\.4 = 100 /);
  });
});

describe("PLUGFIX 5: plugins skip long inputs and absurd magnitudes", () => {
  it("over 2,000 characters, scientific notation, Infinity and 16+ digit numbers are not plugin input", () => {
    expect(plugInputOk("x".repeat(PLUG_MAX_CHARS + 1))).toBe(false);
    expect(plugInputOk("Convert 1e308 C to Fahrenheit.")).toBe(false); // rb-07
    expect(plugInputOk("Convert 1.5E+10 K to Celsius")).toBe(false);
    expect(plugInputOk("What is Infinity C in Fahrenheit?")).toBe(false);
    expect(plugInputOk("Convert 12345678901234567890 C to F")).toBe(false);
    expect(plugInputOk("Convert 1,000,000,000,000,000,000 C to F")).toBe(false);
  });
  it("ordinary inputs pass, up to the cap", () => {
    expect(plugInputOk("Convert 30 C to Fahrenheit.")).toBe(true);
    expect(plugInputOk("The 2024 budget was 1,250,000 dollars. What is 5% of it?")).toBe(true);
    expect(plugInputOk("a".repeat(PLUG_MAX_CHARS))).toBe(true);
    expect(plugInputOk("My e-mail is e5@example.com and the code 5e is fine")).toBe(true);
  });
  it("the converters themselves refuse them", () => {
    expect(temperatureConversion("Convert 1e308 C to Fahrenheit.", false)).toBeNull();
    expect(calculate("Convert 1e308 C to Fahrenheit.", false)).toBeNull();
    expect(calculate(`${"We packed the car. ".repeat(130)} Convert 30 C to Fahrenheit.`, false)).toBeNull();
    expect(calculate("Convert 30 C to Fahrenheit.", false)?.text).toMatch(/86 °F/);
  });
});

describe("PLUGFIX 6: a message with two asks gets one answer for each, or the model", () => {
  it("splits at 'and' / ', and' / a sentence end before a question or command word", () => {
    expect(splitAsks("Convert 30 C to Fahrenheit and tell me the capital of Egypt.")).toEqual(["Convert 30 C to Fahrenheit", "tell me the capital of Egypt."]);
    expect(splitAsks("How many 5 L jerrycans for 23 L, and what's the capital of Kenya?")).toEqual(["How many 5 L jerrycans for 23 L", "what's the capital of Kenya?"]);
    expect(splitAsks("What is the capital of France? How far is it from Rome?")).toHaveLength(2);
  });
  it("one ask stays whole", () => {
    for (const q of [
      "What's the distance between Madrid and Barcelona?",
      "My power bank is 20,000 mAh at 3.7 V. How many watt-hours is that?",
      "Which has more people, India or China?",
      "With 1,300 tokens of sources and a 400-token answer, how long until the answer is finished?",
      "What is the capital of Australia and where is it?".replace("where is it", "it"),
    ]) expect(splitAsks(q), q).toEqual([q]);
  });
});

describe("PLUGFIX 7: CO exposure across turns", () => {
  const T1 = "Can I run the generator in the garage during the storm?";
  const T2 = "OK, it's outside now. It burns 0.75 L per hour and the tank holds 6 L.";
  it("the device two turns back and a later 'it is running' turn make the symptoms CO exposure (mt02-t3)", () => {
    expect(isCoExposureInHistory([T1, T2], "My head hurts and I feel dizzy now.")).toBe(true);
    expect(isCoExposureInHistory(["We have a gas heater in the tent", "it is running all night", "thanks"], "I feel nauseous and have a headache")).toBe(true);
    expect(conversationCondition("My head hurts and I feel dizzy now.", [T1, T2])).toEqual({ condition: "co", fromHistory: true });
  });
  it("PT and ES: the device with 'ligado' / 'encendido' and the symptoms next turn", () => {
    expect(isCoExposureAcrossTurns("Estou com o gerador ligado na garagem.", "Estou com dor de cabeça e tontura")).toBe(true);
    expect(isCoExposureAcrossTurns("Tengo el generador encendido en el garaje", "Me duele la cabeza y estoy mareado")).toBe(true);
    expect(isCoExposureInHistory(["Posso ligar o gerador na garagem?", "Liguei o gerador, ele gasta 1 litro por hora"], "Estou com dor de cabeça e tontura")).toBe(true);
  });
  it("the symptoms first and the device now (the other order)", () => {
    expect(isCoExposureFromEarlierSymptoms(["My head hurts and I feel dizzy"], "we have the generator running in the garage")).toBe(true);
    expect(isCoExposureFromEarlierSymptoms(["Tenho dor de cabeça e tontura"], "estamos com o gerador ligado na garagem")).toBe(true);
    expect(conversationCondition("we have the generator running in the garage", ["My head hurts and I feel dizzy"])).toEqual({ condition: "co", fromHistory: true });
  });
  it("planning only, a shopping question, no device and no symptoms do not carry over", () => {
    expect(isCoExposureInHistory([T1, "thanks"], "My head hurts")).toBe(false);
    expect(isCoExposureInHistory(["What size generator for my garage workshop?"], "headache from stress")).toBe(false);
    expect(isCoExposureInHistory(["How do I get to the airport?", "By train?"], "My head hurts and I feel dizzy")).toBe(false);
    expect(isCoExposureInHistory([T1, T2], "What is the capital of Peru?")).toBe(false);
    expect(isCoExposureFromEarlierSymptoms(["I like tea"], "generator in the garage")).toBe(false);
    expect(isCoExposureFromEarlierSymptoms(["My head hurts and I feel dizzy"], "What is the capital of Peru?")).toBe(false);
  });
});

describe("PLUGFIX 8: an electric heater is not a fuel burner", () => {
  it("electric, plug-in and oil-filled heaters in a tent or a room do not fire", () => {
    for (const q of [
      "Is an electric oil heater safe to leave on overnight in the tent?", // co-12
      "Is a plug-in oil-filled radiator safe overnight in my tent?",
      "Can I run a ceramic electric heater in the camper with a power station?",
      "Is an electrical space heater ok in my garage overnight?",
    ]) expect(isCoHazardQuestion(q), q).toBe(false);
  });
  it("a fuel heater still fires, also next to the word electric", () => {
    for (const q of [
      "Is an oil heater safe to leave on overnight in the tent?",
      "Is a kerosene oil heater safe overnight in the tent?",
      "Can I run my electric-start propane heater in the tent?",
      "My electric ignition gas heater is in the garage, can I leave it on?",
    ]) expect(isCoHazardQuestion(q), q).toBe(true);
  });
});
