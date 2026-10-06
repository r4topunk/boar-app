import { describe, expect, it } from "vitest";
import { followUpQuery, isFollowUp } from "./followUpQuery";

const t = (u: string) => [
  { role: "user", text: u },
  { role: "assistant", text: "ok" },
];

describe("followUpQuery (FOLLOWQ-G)", () => {
  it("never fires without an earlier user turn", () => {
    for (const q of ["e como previne?", "what about it?", "how many people live there?", "¿y cómo se llega?"]) {
      expect(isFollowUp(q, undefined)).toBe(false);
      expect(isFollowUp(q, [])).toBe(false);
      expect(isFollowUp(q, [{ role: "assistant", text: "hi" }])).toBe(false);
      expect(followUpQuery(q, [])).toBe(q);
    }
  });
  it("fires on a pronoun or ellipsis opener with no entity", () => {
    expect(followUpQuery("e como previne?", t("o que é a dengue?"))).toBe("o que é a dengue? e como previne?");
    expect(followUpQuery("how many people live there?", t("what's the capital of Australia?"))).toBe("what's the capital of Australia? how many people live there?");
    expect(followUpQuery("¿y cómo se llega?", t("háblame de Machu Picchu"))).toBe("háblame de Machu Picchu ¿y cómo se llega?");
    expect(isFollowUp("what if her face starts swelling?", t("how do I treat a bee sting?"))).toBe(true);
  });
  it("does not fire when the message names an entity, an identifier or has no marker", () => {
    expect(isFollowUp("¿y Buenos Aires?", t("¿cuántos habitantes tiene Montevideo?"))).toBe(false);
    expect(isFollowUp("and what about EIP-7251?", t("what is staking?"))).toBe(false);
    expect(isFollowUp("and the 2024 one?", t("what is staking?"))).toBe(false);
    expect(isFollowUp("resume em uma frase", t("o que é inflação?"))).toBe(false);
    expect(isFollowUp("what is the capital of France?", t("hi"))).toBe(false);
  });
  it("uses the latest earlier user turn", () => {
    const turns = [...t("quem foi Oscar Niemeyer?"), { role: "user", text: "e a Lina Bo Bardi?" }, { role: "assistant", text: "x" }];
    expect(followUpQuery("e onde ela nasceu?", turns)).toBe("e a Lina Bo Bardi? e onde ela nasceu?");
  });
});
