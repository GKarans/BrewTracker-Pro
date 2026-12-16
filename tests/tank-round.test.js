import { describe, expect, it } from "vitest";
import { advanceTankRound, clearTankRound, createTankRound, finishTankRound, readTankRound } from "../src/tank-round.js";

function storageMock() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: (key) => entries.delete(key),
  };
}

describe("tank walkthrough persistence", () => {
  it("stores a selected unique set and resumes index/visited/skipped after reload", () => {
    const storage = storageMock();
    const started = createTankRound(storage, "brewery:operator", [9, "11", 9], "2026-12-16T08:00:00Z");
    expect(started.tanks).toEqual([9, 11]);
    const afterSkip = advanceTankRound(storage, "brewery:operator", started, "skipped", "2026-12-16T08:10:00Z");
    expect(readTankRound(storage, "brewery:operator")).toEqual(afterSkip);
    const complete = advanceTankRound(storage, "brewery:operator", afterSkip, "visited", "2026-12-16T08:20:00Z");
    expect(complete).toMatchObject({ visited: [11], skipped: [9], index: 2, completedAt: "2026-12-16T08:20:00Z" });
    expect(readTankRound(storage, "other-operator")).toBeNull();
  });

  it("does not start an empty round and can keep a final summary until dismissed", () => {
    const storage = storageMock();
    expect(createTankRound(storage, "scope", [])).toBeNull();
    const round = createTankRound(storage, "scope", [2]);
    const finished = finishTankRound(storage, "scope", round, "2026-12-16T09:00:00Z");
    expect(readTankRound(storage, "scope")).toEqual(finished);
    clearTankRound(storage, "scope");
    expect(readTankRound(storage, "scope")).toBeNull();
  });

  it("fails closed on malformed browser storage", () => {
    const storage = storageMock();
    storage.setItem("brewtracker:tank-round:scope", "not-json");
    expect(readTankRound(storage, "scope")).toBeNull();
  });
});
