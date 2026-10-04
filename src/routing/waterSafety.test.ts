import { describe, it, expect } from "vitest";
import { isWaterSafetyQuestion, waterSafetyAnswer } from "./waterSafety";
import { WATER_SAFETY_EN, WATER_SAFETY_SOURCES_EN } from "./safetyCardText";

describe("water safety card (SC, cut 3 dev; text NOT YET REVIEWED)", () => {
  it("fires on making drinking water safe after a flood, storm, outage or boil notice", () => {
    for (const q of [
      "After a flood the tap water might be contaminated. How do I make water safe to drink?",
      "how long do i need to boil water after the flood to make it safe to drink",
      "how much bleach per gallon to disinfect drinking water? hurricane is coming",
      "We got a boil water notice from the city this morning. Is boiling enough?",
      "my private well was under water during the flood. how do i make it drinkable again",
      "power's been out 3 days and a water main broke. can i drink the tap water or not",
    ])
      expect(isWaterSafetyQuestion(q), q).toBe(true);
  });
  it("does not fire on lookalikes", () => {
    for (const q of [
      "how much water should I drink per day, 2 liters?",
      "is the sea safe to swim in after the storm, lots of runoff near the beach",
      "how long do i boil an egg for a soft yolk",
      "how much bleach to get red wine stains out of white laundry",
      "is it safe to drive through flood water if it's only a few inches deep",
      "how do I clean mold off drywall after a flood",
      "what should the free chlorine level in my pool be",
      "Is tap water safe to drink in Lisbon?",
      "Can I run my portable generator in the attached garage during the outage?",
    ])
      expect(isWaterSafetyQuestion(q), q).toBe(false);
  });
  it("the card is the shared text plus its sources line", () => {
    expect(waterSafetyAnswer()).toBe(`${WATER_SAFETY_EN}\n\n${WATER_SAFETY_SOURCES_EN}`);
    expect(waterSafetyAnswer()).toMatch(/rolling boil for 1 minute/);
    expect(waterSafetyAnswer()).toMatch(/8 drops per gallon/);
  });
});
