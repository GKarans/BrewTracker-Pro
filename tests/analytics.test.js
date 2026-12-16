import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { averageCurve, carbonationAdjustment, carbonationCoolingPlan, carbonationEstimateHistory, carbonationReadiness, estimatedCo2VolumesFromGaugeBar, fermentationMetrics, pureCo2EquilibriumGaugeBar, seriesForBatch } from "../src/analytics.js";

const batch = (id, measurements, extra = {}) => ({ id, brewDate: "2026-11-01", fgTarget: 1012, co2Target: 2.4, hasDryHop: false, measurements, ...extra });
const measurement = (day, gravity, extra = {}) => ({ measuredAt: `2026-11-${String(day + 1).padStart(2, "0")}T08:00:00Z`, gravity, ph: 4.4, temperature: 17, pressure: .7, ...extra });

describe("fermentation analysis", () => {
  it("treats absent collection inputs as no observations, not as invented zero values", () => {
    expect(averageCurve(undefined, "gravity")).toEqual([]);
    expect(seriesForBatch({ brewDate: "2026-11-01", measurements: undefined }, "gravity")).toEqual([]);
    expect(carbonationEstimateHistory(undefined)).toEqual({ sampleCount: 0, meanDifference: null });
  });
  it("keeps missing metric fields as gaps", () => {
    expect(seriesForBatch(batch("a", [measurement(0, 1050, { pressure: null }), measurement(2, 1030)]), "pressure")).toHaveLength(1);
  });
  it("keeps a pH observation when the imported row has no gravity", () => {
    const imported = measurement(1, null, { ph: 4.31 });
    expect(seriesForBatch(batch("a", [imported]), "ph")).toEqual([{ day: 1, chartDay: expect.any(Number), value: 4.31, measuredAt: imported.measuredAt, co2MeasurementMethod: null }]);
  });
  it("averages only measured/interpolatable historic values", () => {
    const curve = averageCurve([batch("a", [measurement(0, 1050), measurement(2, 1030)]), batch("b", [measurement(0, 1052), measurement(2, 1032)])], "gravity");
    expect(curve.find((point) => point.day === 1).value).toBe(1041);
  });
  it("reports rates, attenuation and a cautious FG projection", () => {
    const stats = fermentationMetrics(batch("a", [measurement(0, 1050), measurement(1, 1040), measurement(2, 1030)]), []);
    expect(stats.gravityRate).toBe(-10);
    expect(stats.apparentAttenuation).toBeCloseTo(40);
    expect(stats.predictedFgDay).toBeGreaterThan(2);
  });
  it("blocks carbonation without the full physical checklist", () => {
    const result = carbonationReadiness(batch("a", [measurement(1, 1012, { co2Vol: 2.4, temperature: 0.5 })]), {});
    expect(result.ready).toBe(false);
    expect(result.blockers).toContain("nav tvertnes sertificētās maksimālās darba spiediena robežas");
  });
  it("caps the advisor ceiling at 2 bar but never calculates a setpoint", () => {
    const result = carbonationReadiness(batch("a", [measurement(1, 1012, { co2Vol: 2.4, co2MeasurementMethod: "CBox", temperature: 0.5 })]), {
      confirmedTerminalGravity: 1012, beerVolumeLiters: 3500, headspaceLiters: 500,
      hardwareMaxBar: 2, prvLimitBar: 1.8, deviceLimitBar: 2, pressureBasis: "gauge", altitudeMeters: 10,
    });
    expect(result.ready).toBe(true);
    expect(result.ceiling).toBe(1.8);
    expect(result.setpoint).toBeUndefined();
  });
  it("gives a bounded pure-CO2 equilibrium reference without turning it into a setpoint", () => {
    expect(pureCo2EquilibriumGaugeBar(0.5, 2.4, 0)).toBeCloseTo(0.54, 1);
    expect(pureCo2EquilibriumGaugeBar(17, 2.4, 15)).toBeGreaterThan(1);
    expect(pureCo2EquilibriumGaugeBar(30, 2.4, 0)).toBeNull();
    const result = carbonationReadiness(batch("a", [measurement(1, 1012, { co2Vol: 2.4, co2MeasurementMethod: "CBox", temperature: 17 })]), {
      confirmedTerminalGravity: 1012, beerVolumeLiters: 3500, headspaceLiters: 500,
      hardwareMaxBar: 2, prvLimitBar: 2, deviceLimitBar: 2, pressureBasis: "gauge", altitudeMeters: 15,
    });
    expect(result.equilibriumGaugeBar).toBeGreaterThan(1);
    expect(result.setpoint).toBeUndefined();
  });
  it("keeps the cold equilibrium reference separate from a closed-vessel cooling estimate", () => {
    const result = carbonationCoolingPlan(batch("cooling", [measurement(1, 1008, {
      temperature: 16.9, pressure: 1.5, co2Vol: 2.4, co2MeasurementMethod: "CBox",
    })]), {
      confirmedTerminalGravity: 1008, beerVolumeLiters: 3700, headspaceLiters: 675, altitudeMeters: 15,
    });
    expect(result.ready).toBe(true);
    expect(result.coldTargetPressure).toBeCloseTo(0.54, 1);
    expect(result.preCoolGaugeBar).toBeGreaterThan(result.coldTargetPressure);
    expect(result.predictedColdVolumes).not.toBeNull();
    expect(result.setpoint).toBeUndefined();
  });
  it("can plan cooling before a CBox sample, but only predicts current beer from a CBox sample", () => {
    const withoutCbox = carbonationCoolingPlan(batch("cooling", [measurement(1, 1008, { temperature: 17, pressure: 1.45 })]), {
      beerVolumeLiters: 3700, headspaceLiters: 675, altitudeMeters: 15,
    });
    expect(withoutCbox.ready).toBe(true);
    expect(withoutCbox.predictedColdVolumes).toBeNull();
    expect(estimatedCo2VolumesFromGaugeBar(17, 1.45, 15)).toBeCloseTo(2.26, 1);
  });
  it("learns only from rows with a measured CO2 value and method", () => {
    const history = carbonationEstimateHistory([batch("learn", [measurement(1, 1008, { temperature: 17, pressure: 1.45, co2Vol: 2.3, co2MeasurementMethod: "CBox" }), measurement(2, 1008, { co2Vol: null })])], { altitudeMeters: 15 });
    expect(history.sampleCount).toBe(1);
    expect(history.meanDifference).toBeCloseTo(0.04, 1);
  });
  it("blocks advisory when a CO2 value has no method on the measurement", () => {
    const result = carbonationReadiness(batch("a", [measurement(1, 1012, { co2Vol: 2.4, temperature: 0.5 })]), {
      confirmedTerminalGravity: 1012, beerVolumeLiters: 3500, headspaceLiters: 500,
      hardwareMaxBar: 2, prvLimitBar: 1.8, deviceLimitBar: 2, pressureBasis: "gauge", altitudeMeters: 10,
    });
    expect(result.blockers).toContain("aktuālajam CO₂ mērījumam nav norādīta metode/ierīce");
  });
  it("keeps carbonation configuration behind a session-validated RPC", async () => {
    const sql = await readFile(new URL("../supabase/migrations/202611240005_fermentation_analysis_and_carbonation.sql", import.meta.url), "utf8");
    expect(sql).toContain("public.validate_operator_session(session_token)");
    expect(sql).toContain("co2_measurement_method");
    expect(sql).toContain("hardware_limit > 2");
    expect(sql).not.toMatch(/recommended_pressure|pressure_setpoint/i);
  });
});

describe("overcarbonation analysis", () => {
  const reading = (day, extra = {}) => measurement(day, 1007, {
    co2Vol: 2.9, co2MeasurementMethod: "Test meter", temperature: 0.6, pressure: 0.5, ...extra
  });

  it("uses the measured 2.9 vol at 0.6 °C against the 2.4 vol target", () => {
    const result = carbonationAdjustment(batch("test", [reading(1)]), { altitudeMeters: 15 });
    expect(result).toMatchObject({ actual: 2.9, target: 2.4, difference: 0.5,
      temperature: 0.6, pressure: 0.5, pressureRelation: "below", outOfDate: false, hasMethod: true });
    expect(result.reference.toFixed(2)).toBe("0.54");
    expect(result.setpoint).toBeUndefined();
    expect(result.duration).toBeUndefined();
  });

  it("distinguishes above-target headspace pressure and missing pressure", () => {
    expect(carbonationAdjustment(batch("test", [reading(1, { pressure: 0.8 })])).pressureRelation).toBe("above");
    const missing = carbonationAdjustment(batch("test", [reading(1, { pressure: null, temperature: null })]));
    expect(missing).toMatchObject({ difference: 0.5, pressureRelation: null, reference: null });
    expect(carbonationAdjustment(batch("test", [reading(1, { temperature: 30 })])).reference).toBeNull();
  });

  it("does not mix measurements across rows or treat an unverified reading as current", () => {
    const previous = reading(1, { co2MeasurementMethod: null });
    const newTempOnly = reading(2, { co2Vol: null, temperature: 0.4, pressure: 0.6 });
    expect(carbonationAdjustment(batch("test", [newTempOnly, previous]))).toMatchObject({
      measured: previous, temperature: 0.6, pressure: 0.5, outOfDate: true, hasMethod: false,
    });
  });

  it("does not keep reporting an old excess when CO₂ was measured again at the target", () => {
    const old = reading(1);
    const current = reading(2, { co2Vol: 2.4 });
    expect(carbonationAdjustment(batch("test", [old, current]))).toMatchObject({ measured: current, difference: 0 });
    expect(carbonationAdjustment(batch("test", [old, reading(2, { co2Vol: 0 })])).actual).toBe(0);
    expect(carbonationAdjustment(batch("test", [reading(1, { co2Vol: "" })]))).toBeNull();
  });
});
