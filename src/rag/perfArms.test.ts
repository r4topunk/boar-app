import { afterEach, describe, expect, it, vi } from "vitest";
import { zstdCompressSync } from "node:zlib";
import { parsePerfFlags, perfFlags, setPerfFlags } from "./perfFlags";
import { beginStages, endStages, stages, timedAsync } from "./retrievalStages";
import { decompress, zstdModuleAvailable } from "./zstd";
import { parseEvalRequest } from "../eval/deviceEvalRequest.pure";

const OFF = { nativeZstd: false, vectorCache: false, sqlBatch: false };
const text = new TextEncoder().encode("Lisbon is the capital of Portugal. ".repeat(200));
const frame = new Uint8Array(zstdCompressSync(text));

afterEach(() => {
  setPerfFlags(OFF);
  delete (globalThis as any).expo;
  endStages();
});

describe("perfFlags", () => {
  it("parses the build-time list: unset = every arm on (ship default), 'none' = every arm off", () => {
    expect(parsePerfFlags(undefined)).toEqual({ nativeZstd: true, vectorCache: true, sqlBatch: true });
    expect(parsePerfFlags("")).toEqual({ nativeZstd: true, vectorCache: true, sqlBatch: true });
    expect(parsePerfFlags("none")).toEqual(OFF);
    expect(parsePerfFlags(" nativeZstd , sqlBatch,unknown")).toEqual({ nativeZstd: true, vectorCache: false, sqlBatch: true });
  });

  it("setPerfFlags returns the previous flags to restore", () => {
    const prev = setPerfFlags({ vectorCache: true });
    expect(perfFlags().vectorCache).toBe(true);
    setPerfFlags(prev);
    expect(perfFlags()).toEqual(prev);
  });
});

describe("zstd selector", () => {
  it("uses fzstd when the native module is absent (Node, Expo Go), flag or not", () => {
    setPerfFlags({ nativeZstd: true });
    expect(zstdModuleAvailable()).toBe(false);
    expect(decompress(frame)).toEqual(text);
  });

  it("calls the native module only with the flag on", () => {
    const native = vi.fn((d: Uint8Array) => text.slice().buffer);
    (globalThis as any).expo = { modules: { BoarZstd: { decompress: native, version: () => "1.5.7" } } };
    expect(decompress(frame)).toEqual(text);
    expect(native).not.toHaveBeenCalled();
    setPerfFlags({ nativeZstd: true });
    expect(decompress(frame)).toEqual(text);
    expect(native).toHaveBeenCalledTimes(1);
  });

  it("falls back to fzstd when the module refuses a block, and counts it", () => {
    (globalThis as any).expo = { modules: { BoarZstd: { decompress: () => { throw new Error("E_ZSTD"); }, version: () => "1.5.7" } } };
    setPerfFlags({ nativeZstd: true });
    beginStages({ ...perfFlags(), zstdModule: true });
    expect(decompress(frame)).toEqual(text);
    const s = endStages()!;
    expect(s.zstdBlocks).toBe(1);
    expect(s.zstdFallbacks).toBe(1);
    expect(s.zstdOutBytes).toBe(text.byteLength);
  });
});

describe("retrievalStages", () => {
  it("collects only between begin and end", async () => {
    expect(stages()).toBeNull();
    expect(await timedAsync((s, ms) => (s.embedMs += ms), async () => 7)).toBe(7);
    beginStages({ ...OFF, zstdModule: false });
    await timedAsync((s, ms) => ((s.embedMs += ms), s.embedCalls++), async () => 1);
    decompress(frame);
    const s = endStages()!;
    expect(s.embedCalls).toBe(1);
    expect(s.zstdBlocks).toBe(1);
    expect(s.perf).toEqual({ ...OFF, zstdModule: false });
    expect(s.totalMs).toBeGreaterThanOrEqual(0);
    expect(stages()).toBeNull();
  });
});

describe("device eval request perf", () => {
  it("accepts per-run arms on the answer pipeline only", () => {
    expect(parseEvalRequest('{"requestId":"r","pipeline":"answer","perf":{"nativeZstd":true,"vectorCache":false}}').perf).toEqual({ nativeZstd: true, vectorCache: false });
    expect(() => parseEvalRequest('{"requestId":"r","perf":{"nativeZstd":true}}')).toThrow(/perf/);
    expect(() => parseEvalRequest('{"requestId":"r","pipeline":"answer","perf":{"turbo":true}}')).toThrow(/perf/);
    expect(() => parseEvalRequest('{"requestId":"r","pipeline":"answer","perf":{"sqlBatch":"yes"}}')).toThrow(/perf/);
  });
});
