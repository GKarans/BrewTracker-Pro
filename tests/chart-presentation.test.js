import { describe, expect, it } from "vitest";
import { chartDayTicks, fermentationChartDay, formatChartPointLabel, recordedPhaseMarkers, splitSeriesAtGaps } from "../src/chart-presentation.js";

describe("analysis chart presentation", () => {
  it("breaks the plotted line where no measurement exists and does not add points", () => {
    const measured = [{ day: 0, value: 1050 }, { day: 1, value: 1040 }, { day: 2, value: null }, { day: 4, value: 1020 }];
    expect(splitSeriesAtGaps(measured)).toEqual([[measured[0], measured[1]], [measured[3]]]);
    expect(splitSeriesAtGaps(measured).flat()).toHaveLength(3);
  });

  it("keeps a single observation as a point-only segment", () => {
    expect(splitSeriesAtGaps([{ day: 3, value: 1008 }])).toEqual([[{ day: 3, value: 1008 }]]);
  });

  it("chooses readable, unique time ticks for mobile and desktop widths", () => {
    expect(chartDayTicks(9)).toEqual([0, 3, 6, 9]);
    expect(chartDayTicks(1)).toEqual([0, 1]);
  });

  it("places multiple readings on a Riga-local fermentation timeline at their measured times", () => {
    const morning = fermentationChartDay("2026-12-10", "2026-12-11T06:00:00Z");
    const afternoon = fermentationChartDay("2026-12-10", "2026-12-11T14:00:00Z");
    expect(morning).toBeCloseTo(1.3333, 3);
    expect(afternoon).toBeCloseTo(1.6667, 3);
    expect(afternoon).toBeGreaterThan(morning);
    expect(fermentationChartDay("2026-12-10", "not-a-date")).toBeNull();
  });

  it("labels a point with its measured time and leaves missing time unfilled", () => {
    const metric = { label: "Spiediens", unit: "bar" };
    const point = { day: 2, value: 0.8, measuredAt: "2026-12-16T08:15:00Z" };
    expect(formatChartPointLabel("269911", point, metric)).toMatch(/Partija #269911 · 2\. fermentācijas diena · .*16\.12\.2026 10:15 · Spiediens: 0,8 bar/);
    expect(formatChartPointLabel("269911", { day: 2, value: 0.8 }, metric)).not.toContain("2026");
  });

  it("shows only explicitly recorded process phases", () => {
    const batch = { brewDate: "2026-12-10", actions: [
      { type: "dry_hop", performedAt: "2026-12-18T07:00:00Z" },
      { type: "cool", performedAt: "2026-12-24T07:00:00Z" },
      { type: "unrecorded", performedAt: "2026-12-20T07:00:00Z" },
    ] };
    expect(recordedPhaseMarkers(batch).map(({ day, label }) => ({ day, label }))).toEqual([
      { day: 8, label: "DH1" }, { day: 14, label: "Dzesēšana" },
    ]);
    expect(recordedPhaseMarkers({ brewDate: "2026-12-10", actions: [] })).toEqual([]);
  });
});
