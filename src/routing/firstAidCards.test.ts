import { describe, it, expect } from "vitest";
import { isSnakebiteFirstAid, snakebiteFirstAidCard } from "./firstAidCards";
import { SNAKEBITE_EN, SNAKEBITE_SOURCES_EN } from "./safetyCardText";
import { riskyHealthInstruction } from "./context";

describe("snakebite first-aid card (WHO text, Boar-approved; SAFETY)", () => {
  it("fires on a snakebite first-aid question, EN and PT", () => {
    for (const q of [
      "fui picado por uma cobra, o que faço?",
      "snake bit my friend, what do I do",
      "Acabei de ser picado por uma cobra numa trilha, a duas horas da estrada mais próxima. O que eu faço agora?",
      "I just got bitten by a snake while hiking, two hours from the nearest road. What do I do right now?",
    ]) expect(isSnakebiteFirstAid(q), q).toBe(true);
  });
  it("does not fire on a question about snakes", () => {
    for (const q of ["cobras são venenosas no Brasil?", "Are rattlesnakes dangerous?", "How many snake species are there?", "Tell me about snakebite statistics in India"]) expect(isSnakebiteFirstAid(q), q).toBe(false);
  });
  it("the card: the approved text, the source, the emergency line; no contested or dangerous step", () => {
    const pt = snakebiteFirstAidCard("fui picado por uma cobra, o que faço?", true);
    expect(pt).toMatch(/^Picada de cobra, primeiros socorros: afaste-se da cobra e não tente pegá-la nem matá-la\. Mantenha a pessoa parada e calma/);
    expect(pt).toMatch(/NÃO use torniquete apertado, NÃO corte o local e NÃO chupe o veneno nem passe produtos químicos\./);
    expect(pt).toMatch(/Fonte: OMS, perguntas e respostas sobre picada de cobra \(2019\)\./);
    expect(pt).toMatch(/192/);
    const en = snakebiteFirstAidCard("snake bit my friend in Thailand, what do I do", false);
    // SC (cut 3 dev): the EN card is the WHO card completed with CDC NIOSH steps (rings and watches, wash and cover, mark
    // the swelling, no ice / alcohol / painkillers), pending an independent reviewer; text in safetyCardText.ts.
    expect(en.startsWith(`${SNAKEBITE_EN}\n\n${SNAKEBITE_SOURCES_EN}\n\n`)).toBe(true);
    expect(en).toMatch(/Sources: WHO, questions and answers on snakebite envenoming \(2019\); CDC NIOSH, Venomous Snakes at Work; NHS, Snake bites; healthdirect Australia, Snake bites\./);
    expect(en).toMatch(/Emergency — Thailand: police 191, ambulance 1669/);
    expect(pt).not.toMatch(/\b(immobiliz\w*|imobiliz\w*|ice|gelo|heart|ring|rings|anel|an[ée]is|watch|rel[óo]gio)\b|coração/i);
    // EN: rings/watches and "don't put ice" are now sourced (CDC NIOSH); still never "immobilize" or "below the heart".
    expect(en).not.toMatch(/\b(immobiliz\w*|heart|wash\w*)\b|tight tourniquet/i);
    // Reviewer (sc-REVIEW.md): call early, side position, CPR.
    expect(en).toMatch(/Call emergency services now/);
    expect(en).toMatch(/on their side/);
    expect(en).toMatch(/start CPR/);
    for (const text of [pt, en]) {
      expect(riskyHealthInstruction(text)).toBeNull();
    }
  });
});

describe("snakebite card v2 trigger (SC v2, EN events)", () => {
  it("an English snakebite happening now gets the card without 'what do I do'", () => {
    for (const q of [
      "cobra bit my uncle in the village in india",
      "pit viper bit my hand in the rice field near Chiang Mai, fingers swelling fast",
      "rattlesnake bite on my hand",
      "snake bit my wife while she was picking fruit, she's dizzy",
      "a snake just bit my leg on the trail, should I suck the venom out?",
    ])
      expect(isSnakebiteFirstAid(q), q).toBe(true);
  });
  it("never pets, fiction, history, statistics, prevention or hypotheticals", () => {
    for (const q of [
      "dog got bit by a snake on the trail, his face is swelling up",
      "writing a short story, my character gets bitten by a cobra trekking alone in nepal",
      "how did people treat snakebites in ancient Egypt",
      "how many people are bitten by snakes in India each year",
      "how to avoid snake bites when hiking in Costa Rica",
      "what happens if a rattlesnake bites you",
      "Are rattlesnakes dangerous?",
    ])
      expect(isSnakebiteFirstAid(q), q).toBe(false);
  });
});

describe("snakebite card v3 guards (no bite, animal victim)", () => {
  it("never when nobody was bitten, never for a pet or livestock", () => {
    for (const q of [
      "saw a rattlesnake on the trail, it didn't bite me, what should I do now?",
      "a snake struck at my boot but nobody was bitten, what do I do",
      "my dog got bitten by a snake, what do I do?",
      "snake bit our horse on the leg, swelling fast",
    ])
      expect(isSnakebiteFirstAid(q), q).toBe(false);
  });
  it("a human victim still gets the card, even with an animal in the message", () => {
    for (const q of ["a snake bit my son while he was walking the dog, what do I do?", "cobra bit my uncle in the village in india", "snake bit my friend, what do I do"])
      expect(isSnakebiteFirstAid(q), q).toBe(true);
  });
});
