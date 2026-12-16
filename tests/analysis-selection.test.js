import { describe, expect, it } from "vitest";
import { selectedHistoryBatches, toggleHistoricalSelection } from "../src/analysis-selection.js";

describe("historical analysis selection", () => {
  const batches = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("limits overlays to two eligible completed batches and toggles them", () => {
    expect(toggleHistoricalSelection([], "a", ["a", "b", "c"])).toEqual(["a"]);
    expect(toggleHistoricalSelection(["a"], "b", ["a", "b", "c"])).toEqual(["a", "b"]);
    expect(toggleHistoricalSelection(["a", "b"], "c", ["a", "b", "c"])).toEqual(["a", "b"]);
    expect(toggleHistoricalSelection(["a"], "a", ["a", "b", "c"])).toEqual([]);
  });
  it("returns only selected real batches or last-five fallback", () => {
    expect(selectedHistoryBatches(batches, ["c", "missing"])).toEqual([{ id: "c" }]);
    expect(selectedHistoryBatches(batches, [])).toEqual(batches);
    expect(selectedHistoryBatches(null, ["c"])).toEqual([]);
  });
});
