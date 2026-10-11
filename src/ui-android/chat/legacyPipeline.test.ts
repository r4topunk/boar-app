import { describe, expect, it, vi } from "vitest";

const files: Record<string, string> = {};
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///docs/",
  readAsStringAsync: async (uri: string) => {
    if (!(uri in files)) throw new Error("ENOENT");
    return files[uri];
  },
}));

import { getLegacyChatPipeline } from "./legacyPipeline";

describe("getLegacyChatPipeline", () => {
  it("off in release builds whatever the file says; dev builds read the setting (default off)", async () => {
    expect(await getLegacyChatPipeline(true)).toBe(false);
    files["file:///docs/settings.json"] = JSON.stringify({ legacyChatPipeline: true });
    expect(await getLegacyChatPipeline(false)).toBe(false);
    expect(await getLegacyChatPipeline(true)).toBe(true);
    files["file:///docs/settings.json"] = "{not json";
    expect(await getLegacyChatPipeline(true)).toBe(false);
  });
});
