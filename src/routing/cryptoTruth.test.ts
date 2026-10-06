import { describe, it, expect } from "vitest";
import { norecGuard, norecLine, passagesMention, questionEntities } from "./cryptoTruth";

// The answers below are the 4B's own (v0.1 EN dev traces, cut 4), byte for byte.
const DACC_ANSWER =
  'This answer is not from an offline source on this phone; check it before relying on it.\n\n"d/acc" is not a recognized or standard term in common usage or context. It may be a typo, abbreviation, or specific to a niche field—no clear definition exists in available knowledge. If you meant something else, please clarify.';
const PP_ANSWER =
  "Privacy Pools and Tornado Cash are both privacy-focused cryptocurrency mixing services, but Tornado Cash is a specific, well-known decentralized protocol that uses cryptographic proofs to obscure transaction links. Privacy Pools is not a widely recognized or documented service in the context of cryptocurrency privacy tools, and there is no verified public information distinguishing it from Tornado Cash.";
const TORNADO = [{ title: "Tornado Cash", body: "Tornado Cash is a cryptocurrency mixing service that uses smart contracts on Ethereum." }];

describe("questionEntities", () => {
  it("finds slashed tokens, capitalized runs, identifiers and quoted spans, not question words", () => {
    expect(questionEntities("What is d/acc?")).toEqual(["d/acc"]);
    expect(questionEntities("What is the difference between Privacy Pools and Tornado Cash?")).toEqual(["Privacy Pools", "Tornado Cash"]);
    expect(questionEntities("What is EIP-99999?")).toEqual(["EIP-99999"]);
    expect(questionEntities("Explain the Zorblax consensus protocol.")).toEqual(["Zorblax"]);
    expect(questionEntities('What does the "blue sky" rule mean?')).toContain("blue sky");
  });
});

describe("passagesMention", () => {
  it("ignores case and punctuation, needs whole words", () => {
    expect(passagesMention("d/acc", [{ title: "Defensive acceleration", body: "" }])).toBe(false);
    expect(passagesMention("d/acc", [{ title: "", body: "the d/acc idea" }])).toBe(true);
    expect(passagesMention("Pools", [{ title: "Swimming", body: "Whirlpools are" }])).toBe(false);
  });
});

describe("norecGuard (CRYPTOTRUTH rule A)", () => {
  it("d/acc: no passage on it, 'not a recognized term / typo / no clear definition' -> the honest line alone", () => {
    const r = norecGuard("What is d/acc?", DACC_ANSWER, []);
    expect(r?.entity).toBe("d/acc");
    expect(r?.text).toBe("I couldn't find d/acc in the offline library, so I can't say what it is.");
  });
  it("Privacy Pools vs Tornado Cash: only the unmentioned entity is denied; the uncited rest goes", () => {
    const r = norecGuard("What is the difference between Privacy Pools and Tornado Cash?", PP_ANSWER, TORNADO);
    expect(r?.entity).toBe("Privacy Pools");
    expect(r?.text).toBe(norecLine("Privacy Pools"));
  });
  it("keeps cited sentences (already checked against their passage)", () => {
    const a = "Tornado Cash is a mixer that runs on Ethereum smart contracts [1]. Privacy Pools is not a widely recognized service.";
    const r = norecGuard("What is the difference between Privacy Pools and Tornado Cash?", a, TORNADO);
    expect(r?.text).toBe(`${norecLine("Privacy Pools")}\n\nTornado Cash is a mixer that runs on Ethereum smart contracts [1].`);
  });
  it("a passage that mentions the entity: the denial stays (nothing changes)", () => {
    const withPP = [...TORNADO, { title: "Privacy Pools", body: "Privacy Pools are a proposal." }];
    expect(norecGuard("What is the difference between Privacy Pools and Tornado Cash?", PP_ANSWER, withPP)).toBeNull();
  });
  it("no assertion in the closed list: null; a denial of something the question does not name: null", () => {
    expect(norecGuard("What is d/acc?", "d/acc is a philosophy of defensive acceleration.", [])).toBeNull();
    expect(norecGuard("What is d/acc?", "Gold is not a recognized currency in this country.", [])).toBeNull();
  });
  it("a pronoun denial with one unmentioned entity in the question names that entity", () => {
    const r = norecGuard("Explain the Zorblax consensus protocol.", "It is not a known protocol, and there is no clear definition.", []);
    expect(r?.entity).toBe("Zorblax");
  });
  it("an answer with no sentence break and no assertion is untouched", () => {
    expect(norecGuard("What is d/acc?", "", [])).toBeNull();
  });
});
