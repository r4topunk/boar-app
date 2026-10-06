import { describe, expect, it } from "vitest";
import { isFollowUp, recoverHealthFollowUp } from "./healthFollowUp";

const u = (...t: string[]) => t.map((text) => ({ role: "user", text }));

describe("HFUFIX recoverHealthFollowUp", () => {
  it("recovers the condition for a pronoun follow-up (EN/PT)", () => {
    expect(recoverHealthFollowUp("How do I prevent it?", u("Tell me about heatstroke."))).toBe("heatstroke");
    expect(recoverHealthFollowUp("What should I do if I get it?", u("Tell me about frostbite."))).toBe("frostbite");
    expect(recoverHealthFollowUp("e como previne isso?", u("o que é hipotermia?"))).toBe("hypothermia");
  });
  it("uses the last two user turns only, ignoring assistant turns", () => {
    const turns = [{ role: "user", text: "Tell me about heatstroke." }, { role: "assistant", text: "Heatstroke is..." }, ...u("thanks", "how do I prevent it?").slice(0, 1)];
    expect(recoverHealthFollowUp("how do I prevent it?", turns)).toBe("heatstroke");
    expect(recoverHealthFollowUp("how do I prevent it?", u("Tell me about heatstroke.", "ok", "thanks"))).toBeNull();
  });
  it("does not apply without a history, without a condition, or when several conditions are named", () => {
    expect(recoverHealthFollowUp("How do I prevent it?", [])).toBeNull();
    expect(recoverHealthFollowUp("Where can I see it?", u("who painted The Night Watch?"))).toBeNull();
    expect(recoverHealthFollowUp("explica como se eu tivesse 10 anos", u("como funciona uma vacina?"))).toBeNull();
    expect(recoverHealthFollowUp("how do I prevent it?", u("heatstroke and frostbite in the Alps"))).toBeNull();
  });
  it("does not apply when the message names its own topic, or is already a health question", () => {
    expect(recoverHealthFollowUp("What about Kyoto in it?", u("Tell me about heatstroke."))).toBeNull(); // named entity
    expect(recoverHealthFollowUp("and what about frostbite?", u("Tell me about heatstroke."))).toBeNull(); // another condition
    expect(recoverHealthFollowUp("and is it safe to drink the water?", u("Tell me about heatstroke."))).toBeNull(); // already health on its own
  });
  it("keeps the FOLLOWQ follow-up rule: no entity, pronoun or opener", () => {
    expect(isFollowUp("how do I prevent it?", u("x"))).toBe(true);
    expect(isFollowUp("how do I prevent heat?", u("x"))).toBe(false);
    expect(isFollowUp("it", [])).toBe(false);
  });
});
