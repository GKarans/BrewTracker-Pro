import { describe, expect, it } from "vitest";
import { batchYearForDate, formatMeasurementGap, measurementContext, measurementWorkFields, nextBatchSequence, sortMeasurements } from "../src/record-entry.js";
import { detectMeasurementWarnings, formatBatchNumber } from "../src/domain.js";

describe("manual brewery records", () => {
  const measuredAt = "2026-12-09T22:30:00Z"; // 10 December in Riga
  const work = { id: "task", version: 3, batchId: "batch", type: "measure", status: "accepted", dueAt: "2026-12-10T05:00:00Z" };

  it("allows extra readings after cooling when there is no task", () => {
    expect(measurementWorkFields([], "batch", measuredAt)).toEqual({});
    expect(measurementWorkFields([{ ...work, type: "cool" }], "batch", measuredAt)).toEqual({});
    expect(measurementWorkFields([{ ...work, status: "completed" }], "batch", measuredAt)).toEqual({});
    expect(measurementWorkFields([{ ...work, status: "todo" }], "batch", measuredAt)).toEqual({});
  });

  it("keeps absent measurement collections empty in sorting and context helpers", () => {
    expect(sortMeasurements(undefined)).toEqual([]);
    expect(measurementContext({ measurements: undefined }, "2026-12-10T08:00:00Z"))
      .toMatchObject({ previous: null, latest: null, elapsedMs: null });
    expect(nextBatchSequence(undefined, 2026)).toBe(1);
  });

  it("links only accepted measurement work for that batch and Riga date", () => {
    expect(measurementWorkFields([work], "batch", measuredAt)).toEqual({ workItemId: "task", workItemVersion: 3 });
    expect(measurementWorkFields([work], "other", measuredAt)).toEqual({});
    expect(measurementWorkFields([work], "batch", "2026-12-09T21:59:00Z")).toEqual({});
  });

  it("keeps a backdated reading in history without changing the latest reading", () => {
    const base = { id: "base", measuredAt: "2026-12-08T12:00:00Z", gravity: 1014, ph: 4.5, temperature: 1, pressure: 0.6 };
    const latest = { ...base, id: "latest", measuredAt: "2026-12-10T12:00:00Z", gravity: 1010 };
    const historical = { ...base, id: "old", measuredAt: "2026-12-09T12:00:00Z", gravity: 1012, co2Vol: 2.5 };
    const { previous, latest: reference } = measurementContext({ measurements: [base, latest] }, historical.measuredAt);
    expect(previous).toBe(base);
    expect(reference).toBe(latest);
    expect(detectMeasurementWarnings(historical, previous, [base, latest], { latest: reference, now: new Date(latest.measuredAt) }).map((notice) => notice.code)).toEqual(["timestamp_old"]);
    expect(sortMeasurements([latest, base, historical])).toEqual([base, historical, latest]);
  });

  it("selects the immediately preceding reading at the chosen time and reports the gap", () => {
    const older = { id: "older", measuredAt: "2026-12-08T08:00:00Z", gravity: 1018, ph: null, temperature: 17, pressure: null };
    const middle = { id: "middle", measuredAt: "2026-12-09T08:00:00Z", gravity: 1014, ph: 4.4, temperature: null, pressure: 0.6 };
    const latest = { id: "latest", measuredAt: "2026-12-10T08:00:00Z", gravity: 1010 };
    const context = measurementContext({ measurements: [latest, older, middle] }, "2026-12-09T20:30:00Z");
    expect(context.previous).toBe(middle);
    expect(context.latest).toBe(latest);
    expect(formatMeasurementGap(context.elapsedMs)).toBe("12 h 30 min");
    expect(context.previous.ph).toBe(4.4);
    expect(context.previous.temperature).toBeNull();
    expect(formatMeasurementGap(null)).toBeNull();
  });

  it("uses the actual brew year, including when a previous year's date is chosen", () => {
    const today = "2026-12-10";
    const batches = [{ year: 2026, sequence: 99 }, { year: 2025, sequence: 111 }];
    expect(nextBatchSequence(batches, batchYearForDate("2026-12-09", today))).toBe(100);
    expect(nextBatchSequence(batches, batchYearForDate("2025-12-31", today))).toBe(112);
    expect(formatBatchNumber(2026, 100, 7)).toBe("261007");
    const newYear = batchYearForDate("2027-01-01", "2027-01-01");
    expect(formatBatchNumber(newYear, nextBatchSequence(batches, newYear), 1)).toBe("27011");
    expect(() => batchYearForDate("2026-12-11", today)).toThrow();
    expect(() => batchYearForDate("2026-02-29", today)).toThrow();
  });
});
