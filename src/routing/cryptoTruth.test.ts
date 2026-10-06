import { describe, it, expect } from "vitest";
import { eipCard, eipCardTarget, norecGuard, norecLine, passagesMention, questionEntities } from "./cryptoTruth";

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

// Pack text of EIP-4444 (shared-data/crypto/boar-crypto.sqlite), chunk bodies as the engine returns them.
const T4444 = "Ethereum EIPs/ERCs: EIP-4444: Bound Historical Data in Execution Clients";
const H4444 = { chunkId: "pack:crypto:8873", title: T4444, body: "Prune history older than the consensus-layer block retention window\nStatus: Draft\nType: Standards Track (Networking)\nCreated: 2021-11-02" };
const A4444 = { chunkId: "pack:crypto:8874", title: T4444, body: "Abstract: Clients must stop serving historical headers, bodies, and receipts older than 33,024 epochs on the p2p layer. Clients may locally prune this historical data." };
const T7805 = "Ethereum EIPs/ERCs: EIP-7805: Fork-choice enforced Inclusion Lists (FOCIL)";
const H7805 = { chunkId: "pack:crypto:19577", title: T7805, body: "Allow a committee of validators to force-include a set of transactions in every block\nStatus: Draft\nType: Standards Track (Core)\nCreated: 2024-11-01" };
const M7805 = { chunkId: "pack:crypto:19581", title: T7805, body: "Motivation > Roles And Participants: This section outlines the workflow of FOCIL." };

describe("eipCardTarget (CRYPTOTRUTH rule B)", () => {
  it("one EIP/ERC number, no calculation cue: the id", () => {
    expect(eipCardTarget("What is EIP-4444?")).toBe("EIP-4444");
    expect(eipCardTarget("What is FOCIL (EIP-7805) and what problem does it solve?")).toBe("EIP-7805");
    expect(eipCardTarget("Explain erc 4337.")).toBe("ERC-4337");
  });
  it("a calculation, a quantity, another field, two numbers, a BIP or a digit besides the number: null", () => {
    expect(eipCardTarget("I want to stake 10,000 ETH. How many validators did I need before EIP-7251, and what is the minimum after it?")).toBeNull();
    expect(eipCardTarget("What does EIP-4444 history expiry change for node operators, and how much disk does it save?")).toBeNull();
    expect(eipCardTarget("Who wrote EIP-1559?")).toBeNull();
    expect(eipCardTarget("What is the difference between EIP-1559 and EIP-4844?")).toBeNull();
    expect(eipCardTarget("What is BIP-32?")).toBeNull();
    expect(eipCardTarget("What does EIP-155 change in 2016?")).toBeNull();
    expect(eipCardTarget("What is d/acc?")).toBeNull();
  });
});

describe("eipCard", () => {
  it("title, status and the abstract sentences verbatim, cited to the abstract chunk", () => {
    const c = eipCard("EIP-4444", [H4444, A4444]);
    expect(c?.text).toBe(
      "EIP-4444: Bound Historical Data in Execution Clients\nStatus: Draft\n\nClients must stop serving historical headers, bodies, and receipts older than 33,024 epochs on the p2p layer. Clients may locally prune this historical data. [1]"
    );
    expect(c?.source.chunkId).toBe("pack:crypto:8874");
  });
  it("no abstract chunk: the page's own one-line description, cited to the header chunk", () => {
    const c = eipCard("EIP-7805", [H7805, M7805]);
    expect(c?.text).toBe("EIP-7805: Fork-choice enforced Inclusion Lists (FOCIL)\nStatus: Draft\n\nAllow a committee of validators to force-include a set of transactions in every block [1]");
    expect(c?.source.chunkId).toBe("pack:crypto:19577");
  });
  it("an abstract that is code falls back to the description; only the asked number's page counts; no header, no card", () => {
    const code = { chunkId: "x1", title: T4444, body: "Abstract: We introduce a new type, with the format `0x02 || rlp([chain_id, nonce])`." };
    expect(eipCard("EIP-4444", [H4444, code])?.source.chunkId).toBe("pack:crypto:8873");
    expect(eipCard("EIP-4444", [H7805, M7805])).toBeNull();
    expect(eipCard("EIP-4444", [A4444])).toBeNull();
  });
  it("list lines and a table are never abstract sentences", () => {
    const a = { chunkId: "x2", title: T4444, body: "Abstract: Prune old data.\n- one\n- two" };
    expect(eipCard("EIP-4444", [H4444, a])?.text).toContain("\n\nPrune old data. [1]");
  });
});
