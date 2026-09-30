/// <reference types="node" />
import { describe, it, expect, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decompress } from "fzstd";
import { nodeSqliteDatabase } from "./testing/nodeSqlite";
import { WikiPack, conceptTitles } from "./wikiPack";

// A concept the question names in other words than its answer's article (QUANTUM-DECLINE, v1.1.0 smoke):
// "quantum resistant" never reached the chunks that name ML-DSA / SLH-DSA, which say "post-quantum".
const filler = (topic: string) => Array.from({ length: 6 }, (_, i) => `${topic} filler sentence number ${i} about unrelated matters.`).join(" ");
const rows = [
  {
    page_id: 1, title: "Post-quantum cryptography", source: "enwiki",
    text: ["# Post-quantum cryptography", "", "Post-quantum cryptography is also called quantum-resistant cryptography. " + filler("Lead"), "",
      "## Open Quantum Safe project", "", "liboqs is a library for quantum-resistant cryptographic algorithms, including several signature schemes. " + filler("Library")].join("\n"),
  },
  {
    page_id: 2, title: "NIST Post-Quantum Cryptography Standardization", source: "enwiki",
    text: ["# NIST Post-Quantum Cryptography Standardization", "", "NIST standardized post-quantum cryptography in FIPS 203, FIPS 204 and FIPS 205. " + filler("Standard"), "",
      "## First release", "", "The signature standards are ML-DSA (CRYSTALS-Dilithium) in FIPS 204 and SLH-DSA (SPHINCS+) in FIPS 205. " + filler("Release")].join("\n"),
  },
];

let pack: WikiPack;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "boar-pack-concepts-"));
  const shard = join(dir, "c.jsonl");
  writeFileSync(shard, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const out = join(dir, "c.sqlite");
  execFileSync(process.execPath, ["scripts/build-wiki-pack.mjs", "--out", out, "--shards", shard, "--no-embed"], { stdio: "pipe" });
  pack = await WikiPack.open(nodeSqliteDatabase(out), decompress);
}, 60000);

describe("concept titles", () => {
  it("maps quantum-resistant / quantum-safe / post-quantum questions to the standardization article, and nothing else", () => {
    for (const q of ["Which signature algorithms are quantum resistant?", "Is Ethereum quantum-safe?", "What are post-quantum signatures?"]) {
      expect(conceptTitles(q), q).toEqual(["NIST Post-Quantum Cryptography Standardization"]);
    }
    for (const q of ["What is quantum computing?", "How does quantum key distribution work?", "Which signature algorithms does Ethereum use?"]) {
      expect(conceptTitles(q), q).toEqual([]);
    }
  });

  it("puts the article that names the standards among the passages of a 'quantum resistant' question", async () => {
    const hits = await pack.search("Which signature algorithms are quantum resistant?");
    const named = hits.filter((h) => h.via === "title");
    expect(named.some((h) => h.title === "NIST Post-Quantum Cryptography Standardization")).toBe(true);
    expect(hits.map((h) => h.text).join(" ")).toMatch(/ML-DSA|SLH-DSA/);
  });
});
