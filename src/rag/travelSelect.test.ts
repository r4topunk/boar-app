import { describe, it, expect } from "vitest";
import { asksGetIn, isDestinationText, slotPreference, travelSlots } from "./travelSelect";

describe("travelSlots: the practical slot a travel question asks", () => {
  it.each([
    ["How do I get from Lisbon airport to the city center?", "getin"],
    ["How do I get from Chiang Mai to Pai, and what should I know about the road?", "getin"],
    ["How can I get to Kyoto from Osaka?", "getin"],
    ["How do people get around Bangkok?", "around"],
    ["What plug type and voltage does Brazil use?", "electricity"],
    ["Is it safe to walk at night in Medellin?", "safety"],
    ["What currency do they use in Peru and are there ATMs?", "money"],
    ["Do I need a visa for Vietnam?", "visa"],
    ["Is the tap water okay in Mexico City?", "health"],
  ])("%s -> %s", (q, slot) => {
    expect(travelSlots(q)).toContain(slot);
  });

  it("asks nothing for questions that only look like travel", () => {
    for (const q of [
      "How far is it to walk from Paris to Rome and back?",
      "Which is more densely populated, Japan or Germany, and by how much?",
      "How do Rust sockets work?",
      "Tell me the best vegan restaurants in Lisbon",
      "Tell me about Japan",
      "How do I get better at chess?",
      "What is the capital of Brazil?",
    ]) expect(travelSlots(q), q).toBeNull();
  });

  it("never on health or danger questions, nor when the question asks what to do", () => {
    expect(travelSlots("My friend was stung by a jellyfish in Thailand, is it safe to swim?")).toBeNull();
    expect(travelSlots("After a flood the tap water might be contaminated. How do I make water safe?")).toBeNull();
    expect(travelSlots("How do I get from Lisbon airport to the city center?", true)).toBeNull();
  });

  it("asksGetIn is only the get-in slot", () => {
    expect(asksGetIn("How do I get from Chiang Mai to Pai?")).toBe(true);
    expect(asksGetIn("What plug type does Brazil use?")).toBe(false);
    expect(asksGetIn("Is it safe to visit Rio?")).toBe(false);
  });
});

describe("slotPreference: which sections a slot prefers", () => {
  it("prefers the named section at any level of the heading path", () => {
    expect(slotPreference("Get in > By road", ["getin"])).toBe(2);
    expect(slotPreference("Get in", ["getin"])).toBe(2);
    expect(slotPreference("Get around > By bus", ["around"])).toBe(2);
    expect(slotPreference("Stay safe > Scams", ["safety"])).toBe(2);
    expect(slotPreference("Stay healthy", ["health"])).toBe(2);
    expect(slotPreference("Cope > Electricity", ["electricity"])).toBe(2);
    expect(slotPreference("Get in > Visa and entry", ["visa"])).toBe(2);
  });

  it("weights a parent section below the named one (Cope for plugs, Buy for money)", () => {
    expect(slotPreference("Cope", ["electricity"])).toBe(1);
    expect(slotPreference("Cope > Electricity", ["electricity"])).toBe(2);
    expect(slotPreference("Buy > Shopping", ["money"])).toBe(1);
    expect(slotPreference("Buy > Money", ["money"])).toBe(2);
  });

  it("is 0 for other sections and for other slots' sections", () => {
    expect(slotPreference("Buy > Groceries", ["getin"])).toBe(0);
    expect(slotPreference("Go next", ["getin"])).toBe(0);
    expect(slotPreference("See > Get in the mood", ["getin"])).toBe(0);
    expect(slotPreference("Stay safe", ["getin"])).toBe(0);
    expect(slotPreference("", ["getin"])).toBe(0);
  });
});

describe("isDestinationText", () => {
  it("a guide with a Get in section is a destination; a topic or airport guide is not", () => {
    expect(isDestinationText("# Pai\n\nlead\n\n## Get in\n\n### By road\n\ntext")).toBe(true);
    expect(isDestinationText("# Lord of the Rings tourism\n\n## See\n\n### Get in the mood\n\ntext")).toBe(false);
    expect(isDestinationText("# Lisbon Airport\n\n## Ground transportation\n\n### By train")).toBe(false);
  });
});
