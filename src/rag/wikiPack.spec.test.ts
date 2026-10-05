/// <reference types="node" />
/**
 * CRYPTOSEL on a real (small) format-2 pack: three EIP pages (src/rag/testing/fixtures/crypto-spec.jsonl, CC0 text
 * of EIP-7251, EIP-4444 and EIP-1559, test-only) with source "eips". The question's EIP number or named constant
 * picks the passages inside the page; the pages' other questions are untouched.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decompress } from "fzstd";
import { nodeSqliteDatabase } from "./testing/nodeSqlite";
import { WikiPack } from "./wikiPack";

let pack: WikiPack;
beforeAll(async () => {
  const out = join(mkdtempSync(join(tmpdir(), "boar-spec-")), "spec.sqlite");
  execFileSync(process.execPath, ["scripts/build-wiki-pack.mjs", "--out", out, "--no-embed", "--shards", "src/rag/testing/fixtures/crypto-spec.jsonl"], { stdio: "pipe" });
  pack = await WikiPack.open(nodeSqliteDatabase(out), decompress);
}, 60000);

const texts = async (q: string, k = 6) => (await pack.search(q, { k })).map((h) => `${h.title} | ${h.section} | ${h.text}`);

describe("spec passages", () => {
  it("brings the constants table that holds the answer (EIP-7251: 2048 ETH) into the hits", async () => {
    const t = await texts("I want to stake 10,000 ETH. How many validators did I need before EIP-7251, and what is the minimum after it?");
    expect(t.some((x) => /MAX_EFFECTIVE_BALANCE_ELECTRA[^\n]*2048 ETH/.test(x))).toBe(true);
  });

  it("brings the Abstract of the page named by number (EIP-4444: clients stop serving history)", async () => {
    const t = await texts("What does EIP-4444 history expiry change for node operators, and how much disk does it save?");
    expect(t.some((x) => /Abstract \| Clients must stop serving historical headers/.test(x))).toBe(true);
  });

  it("names a constant without the number: the table that lists it", async () => {
    const t = await texts("What value does HISTORY_PRUNE_EPOCHS have?");
    expect(t.some((x) => /HISTORY_PRUNE_EPOCHS` \| 33024/.test(x))).toBe(true);
  });

  it("does not add passages for a question that names no standard or constant", async () => {
    const id = (await pack.resolveTitle("EIP-7251: Increase the MAX_EFFECTIVE_BALANCE", { source: "eips" }))!;
    expect(id).not.toBeNull();
    const stems = await pack.stems("How does staking work?");
    expect(await pack.specPassages(id, stems, "How does staking work?")).toEqual([]);
  });

  it("returns at most two passages per page, one per section, a matching table first", async () => {
    const id = (await pack.resolveTitle("EIP-7251: Increase the MAX_EFFECTIVE_BALANCE", { source: "eips" }))!;
    const q = "How many validators before EIP-7251?";
    const ps = await pack.specPassages(id, await pack.stems(q), q);
    expect(ps.length).toBeLessThanOrEqual(2);
    expect(new Set(ps.map((p) => p.section)).size).toBe(ps.length);
    expect(ps[0].text).toMatch(/MAX_EFFECTIVE_BALANCE_ELECTRA/);
  });

  it("leaves another standard's page alone when the question names a different EIP", async () => {
    const id = (await pack.resolveTitle("EIP-1559: Fee market change for ETH 1.0 chain", { source: "eips" }))!;
    const q = "How many validators before EIP-7251?";
    expect(await pack.specPassages(id, await pack.stems(q), q)).toEqual([]);
  });
});
