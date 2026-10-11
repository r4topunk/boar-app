import React from "react";
import { describe, expect, it, vi } from "vitest";

// Plain host elements instead of the native views, so the note renders in Node.
vi.mock("react-native", () => ({
  View: (p: any) => React.createElement("View", p),
  StyleSheet: { create: (s: any) => s, hairlineWidth: 1 },
}));
vi.mock("./AppText", () => ({ Text: (p: any) => React.createElement("Text", p) }));

import { SAFETY_CAVEAT, SafetyNote } from "./SafetyNote";

/** Renders function components down to host elements and returns the visible text. */
function renderText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(renderText).join("\n");
  const el = node as React.ReactElement<any>;
  if (typeof el.type === "function") return renderText((el.type as any)(el.props));
  return renderText(el.props?.children);
}

describe("SafetyNote", () => {
  it("renders the review caveat verbatim, with the emergency line", () => {
    const out = renderText(<SafetyNote emergencyLine="Not a substitute for emergency services." />);
    expect(out).toContain("AI-reviewed, not clinically reviewed");
    expect(out).toContain("Not a substitute for emergency services.");
    expect(SAFETY_CAVEAT).toBe("AI-reviewed, not clinically reviewed");
  });

  it("keeps the caveat in English whatever the emergency line's language", () => {
    expect(renderText(<SafetyNote emergencyLine="Não substitui os serviços de emergência." />)).toMatch(/AI-reviewed, not clinically reviewed/);
  });
});

describe("ChatScreen wiring", () => {
  it("renders the SafetyNote for every message the bridge marks safety", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../ChatScreen.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/safety: showsSafetyNote\(s\)/);
    expect(src).toMatch(/\{item\.safety \? \(\s*<SafetyNote /);
  });
});

describe("emergencyLineFor", () => {
  it("en/pt lines, English fallback", async () => {
    const { emergencyLineFor } = await import("./SafetyNote");
    expect(emergencyLineFor("pt-BR")).toMatch(/^Não substitui/);
    expect(emergencyLineFor("en")).toMatch(/^Not a substitute/);
    expect(emergencyLineFor("es")).toMatch(/^Not a substitute/);
  });
});
