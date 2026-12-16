import { beforeEach, describe, expect, it, vi } from "vitest";

const { responses, supabaseMock } = vi.hoisted(() => {
  const responses = new Map();
  const supabaseMock = {
    from: vi.fn((table) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        then: (resolve, reject) => Promise.resolve(responses.get(table) ?? { data: undefined, error: null }).then(resolve, reject),
      };
      return query;
    }),
    rpc: vi.fn(async () => ({ data: undefined, error: null })),
  };
  return { responses, supabaseMock };
});

vi.mock("../src/supabase.js", () => ({ supabase: supabaseMock }));

import { fetchRemoteState } from "../src/sync.js";

describe("remote state loading with empty API data", () => {
  beforeEach(() => responses.clear());

  it("completes hydration when successful REST responses have undefined data", async () => {
    const state = await fetchRemoteState({ pendingSync: undefined, deletedBatches: undefined }, "brewery-1");
    expect(state.fermenters).toEqual([]);
    expect(state.beerTypes).toEqual([]);
    expect(state.batches).toEqual([]);
    expect(state.workItems).toEqual([]);
    expect(state.pendingSync).toEqual([]);
  });

  it("keeps a fetched batch but defaults absent nested rows to empty collections", async () => {
    responses.set("batches", { data: [{ id: "batch-1", batch_number: "269999", volume_tons: 4, brew_date: "2026-12-01" }], error: null });
    const state = await fetchRemoteState({}, "brewery-1");
    expect(state.batches).toHaveLength(1);
    expect(state.batches[0].measurements).toEqual([]);
    expect(state.batches[0].actions).toEqual([]);
    expect(state.batches[0].packagingRuns).toEqual([]);
  });

  it("keeps rejecting a real API error instead of hiding it as an empty result", async () => {
    responses.set("batches", { data: null, error: new Error("permission denied") });
    await expect(fetchRemoteState({}, "brewery-1")).rejects.toThrow("permission denied");
  });
});
