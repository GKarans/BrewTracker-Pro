import { describe, expect, it } from "vitest";
import { filterHistoryBatches } from "../src/history-filter.js";

const beers = [{ id: "p", name: "Plava" }, { id: "j", name: "Ješka" }];
const batches = [
  { batchNumber: "269001", beerTypeId: "p", fermenterNumber: 6, brewDate: "2026-12-01" },
  { batchNumber: "269002", beerTypeId: "j", fermenterNumber: 9, brewDate: "2026-12-12" },
  { batchNumber: "269003", beerTypeId: "p", fermenterNumber: 4, brewDate: null },
];

describe("completed batch history filters", () => {
  it("filters by beer, case-insensitive Latvian text, batch, vessel, and date bounds", () => {
    expect(filterHistoryBatches(batches, beers, { beerTypeId: "p" })).toEqual([batches[0], batches[2]]);
    expect(filterHistoryBatches(batches, beers, { query: "JEŠKA" })).toEqual([batches[1]]);
    expect(filterHistoryBatches(batches, beers, { query: "269001", from: "2026-12-01", to: "2026-12-10" })).toEqual([batches[0]]);
  });

  it("does not invent dates for historical rows with no brew date", () => {
    expect(filterHistoryBatches(batches, beers, { from: "2026-12-01" })).toEqual([batches[0], batches[1]]);
    expect(filterHistoryBatches(undefined, undefined)).toEqual([]);
  });
});
