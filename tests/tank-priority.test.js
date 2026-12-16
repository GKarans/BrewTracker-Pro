import { describe, expect, it } from "vitest";
import { orderActiveTanks } from "../src/tank-priority.js";

describe("active tank priority", () => {
  it("returns an empty result for absent list inputs", () => {
    expect(orderActiveTanks(undefined, null, undefined)).toEqual([]);
  });
});
