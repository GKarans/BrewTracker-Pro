import { describe, expect, it } from "vitest";
import { arrayOrEmpty, normalizeAppState } from "../src/state-normalization.js";

describe("safe collection defaults", () => {
  it("converts absent and non-array collections to empty arrays", () => {
    expect(arrayOrEmpty(undefined)).toEqual([]);
    expect(arrayOrEmpty(null)).toEqual([]);
    expect(arrayOrEmpty({ data: [] })).toEqual([]);
    expect(arrayOrEmpty(["kept"])).toEqual(["kept"]);
  });

  it("normalizes older saved state and nested batch collections without filling measurement values", () => {
    const state = normalizeAppState({ batches: [{ id: "batch-1", measurements: undefined, actions: null, packagingRuns: "invalid" }] });
    expect(state.pendingSync).toEqual([]);
    expect(state.operators).toEqual([]);
    expect(state.batches[0].measurements).toEqual([]);
    expect(state.batches[0].actions).toEqual([]);
    expect(state.batches[0].packagingRuns).toEqual([]);
    expect(state.batches[0].gravity).toBeUndefined();
  });

  it("keeps explicit missing measurement fields as null instead of converting them to zero", () => {
    const state = normalizeAppState({ batches: [{ measurements: [{ gravity: 1014, ph: null, temperature: undefined }] }] });
    expect(state.batches[0].measurements[0]).toEqual({ gravity: 1014, ph: null, temperature: undefined });
  });
});
