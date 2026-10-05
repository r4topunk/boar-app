/// <reference types="node" />
import { describe, it, expect, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decompress } from "fzstd";
import { nodeSqliteDatabase } from "./testing/nodeSqlite";
import { WikiPack } from "./wikiPack";

// TRAVELSEL: a Wikivoyage destination the question names, asked a practical slot, answers from that slot's section.
// Made-up, test-only guides: the section the slot lives in repeats the question's words less than a side section does.
const filler = (topic: string) =>
  Array.from({ length: 14 }, (_, i) => `${topic} filler sentence number ${i} about unrelated matters.`).join(" ");
const guide = (page_id: number, title: string, sections: string[]) => ({
  page_id, title, source: "enwikivoyage",
  text: [`# ${title}`, "", `${title} is a destination. ${filler(title)}`, "", ...sections].join("\n"),
});
const rows = [
  guide(6e9 + 1, "Zolvia", [
    "## Get in", "", "### By bus", "", "Minivans leave the Marda terminal every hour; the trip takes three hours. " + filler("Minivan"),
    "### By road", "", "The winding road has many curves and the police report frequent accidents. " + filler("Highway"),
    "## Buy", "", "### Groceries", "", "A supermarket near the Marda terminal sells groceries and a Marda souvenir. Marda terminal Marda terminal. " + filler("Shop"),
    "## Cope", "", "### Electricity", "", "Outlets take two round pins and the mains is 230 V. " + filler("Power"),
    "## Stay safe", "", "Pickpockets work the Marda terminal; keep valuables close. " + filler("Pocket"),
    "## Go next", "", "Marda terminal buses also go on to Ketra and Lumo. " + filler("Next"),
  ]),
  guide(6e9 + 2, "Marda", ["## Understand", "", "Marda is a hill town. Marda terminal is the bus station of Marda. " + filler("Hill"), "## Get in", "", "### By bus", "", "Buses from Zolvia arrive at the Marda terminal. " + filler("Bus")]),
  // A topic guide: no Get in section, so nothing is preferred in it.
  guide(6e9 + 3, "Zolvia tourism", ["## See", "", "### Get in the mood", "", "The Marda terminal is a fine place to start. " + filler("Mood")]),
];

let pack: WikiPack;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "boar-pack-travelsel-"));
  const shard = join(dir, "t.jsonl");
  writeFileSync(shard, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const out = join(dir, "t.sqlite");
  execFileSync(process.execPath, ["scripts/build-wiki-pack.mjs", "--out", out, "--shards", shard, "--no-embed"], { stdio: "pipe" });
  pack = await WikiPack.open(nodeSqliteDatabase(out), decompress);
}, 60000);

const sections = async (q: string, title = "Zolvia") =>
  (await pack.search(q)).filter((h) => h.title === title).map((h) => h.section);

describe("TRAVELSEL on a Wikivoyage destination", () => {
  it("a get-in question takes the destination's Get in sections, not the side sections that repeat its words", async () => {
    const s = await sections("How do I get to Zolvia from the Marda terminal?");
    expect(s.filter((x) => x.startsWith("Get in")).length).toBe(2);
    expect(s).not.toContain("Buy > Groceries");
    expect(s).not.toContain("Go next");
  });

  it("a plug question takes Cope > Electricity; a safety question takes Stay safe", async () => {
    expect(await sections("What plug type and voltage does Zolvia use?")).toContain("Cope > Electricity");
    expect(await sections("Is it safe to visit Zolvia near the Marda terminal?")).toContain("Stay safe");
  });

  it("keeps the number of passages: the slot's sections replace others", async () => {
    const withSlot = await pack.search("How do I get to Zolvia from the Marda terminal?");
    // The lead and two section passages, as for any named article.
    expect(withSlot.filter((h) => h.title === "Zolvia").length).toBe(3);
  });

  it("a question without a slot is untouched (same passages as before the rule)", async () => {
    const hits = await pack.search("Tell me about the Marda terminal in Zolvia");
    expect(hits.map((h) => h.section)).not.toEqual(expect.arrayContaining(["Get in > By bus", "Get in > By road"]));
  });

  it("a guide without a Get in section (a topic guide) is untouched", async () => {
    const a = await pack.search("How do I get to Zolvia tourism?");
    const b = await pack.search("What is Zolvia tourism?");
    expect(a.filter((h) => h.title === "Zolvia tourism").map((h) => h.section)).toEqual(b.filter((h) => h.title === "Zolvia tourism").map((h) => h.section));
  });

  it("the place after 'to' is the destination of a get-in question ('get from Marda to Zolvia' reads Zolvia's Get in)", async () => {
    const hits = await pack.search("How do I get from Marda to Zolvia?");
    expect(hits[0].title).toBe("Zolvia");
  });
});
