/**
 * Fermentation analysis is intentionally deterministic and conservative.
 * Missing imported measurements stay missing: nothing in this module invents
 * pH, temperature, pressure or gravity points.
 */
import { fermentationChartDay } from "./chart-presentation.js";
const DAY_MS = 86_400_000;
const arrayOrEmpty = (value) => Array.isArray(value) ? value : [];

export const ANALYSIS_METRICS = {
  gravity: { label: "Blīvums", unit: "", lowerIsBetter: true },
  ph: { label: "pH", unit: "", lowerIsBetter: true },
  temperature: { label: "Temperatūra", unit: "°C", lowerIsBetter: false },
  pressure: { label: "Spiediens", unit: "bar", lowerIsBetter: false },
  co2Vol: { label: "CO₂", unit: "vol", lowerIsBetter: false },
};

function dayAt(batch, measuredAt) {
  const start = new Date(`${batch.brewDate}T00:00:00Z`).getTime();
  return Math.max(0, Math.floor((new Date(measuredAt).getTime() - start) / DAY_MS));
}

export function usableMeasurements(batch) {
  return [...arrayOrEmpty(batch?.measurements)]
    .filter((m) => m && m.measuredAt && Number.isFinite(Number(m.gravity)))
    .sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
}

export function seriesForBatch(batch, metric) {
  return [...arrayOrEmpty(batch?.measurements)]
    .filter((m) => m && m.measuredAt)
    .sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt))
    .filter((m) => m[metric] !== null && m[metric] !== undefined && Number.isFinite(Number(m[metric])))
    .map((m) => ({ day: dayAt(batch, m.measuredAt), chartDay: fermentationChartDay(batch?.brewDate, m.measuredAt), value: Number(m[metric]), measuredAt: m.measuredAt, co2MeasurementMethod: m.co2MeasurementMethod || null }));
}

/** Linear interpolation is used only between actually measured neighbouring points. */
export function valueAtDay(series, day) {
  const exact = series.find((point) => point.day === day);
  if (exact) return exact.value;
  const before = [...series].reverse().find((point) => point.day < day);
  const after = series.find((point) => point.day > day);
  if (!before || !after) return null;
  return before.value + ((after.value - before.value) * (day - before.day)) / (after.day - before.day);
}

export function mean(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

export function standardDeviation(values) {
  const average = mean(values);
  if (average === null || values.length < 2) return null;
  return Math.sqrt(values.reduce((sum, value) => sum + ((value - average) ** 2), 0) / (values.length - 1));
}

export function averageCurve(batches, metric) {
  const series = arrayOrEmpty(batches).map((batch) => seriesForBatch(batch, metric)).filter((points) => points.length);
  const observedDays = series.flatMap((points) => points.map((point) => point.day));
  const days = observedDays.length
    ? Array.from({ length: Math.max(...observedDays) - Math.min(...observedDays) + 1 }, (_, index) => Math.min(...observedDays) + index)
    : [];
  return days.map((day) => {
    const values = series.map((points) => valueAtDay(points, day)).filter((value) => value !== null);
    const average = mean(values);
    const sd = standardDeviation(values);
    return { day, value: average, count: values.length, sd, lower: sd === null ? null : average - sd, upper: sd === null ? null : average + sd };
  }).filter((point) => point.value !== null);
}

export function comparableBatches(batches, beerTypeId) {
  return arrayOrEmpty(batches)
    .filter((batch) => batch.beerTypeId === beerTypeId && batch.status === "finished" && arrayOrEmpty(batch.measurements).length)
    .sort((a, b) => new Date(a.finishedAt || a.brewDate) - new Date(b.finishedAt || b.brewDate));
}

export function processProfileKey(batch) {
  const volumeClass = Number(batch.volumeTons) > 4 ? "8t" : "4t";
  return [volumeClass, batch.ogTarget, batch.fgTarget, batch.spundGravity, batch.hasDryHop ? batch.dryHopGravity : "no-dry-hop", batch.dryHop2Gravity ?? "no-dry-hop-2", batch.coolingGravity].join(":");
}

export function sameProfileBatches(batches, reference) {
  if (!reference) return [];
  const key = processProfileKey(reference);
  return arrayOrEmpty(batches).filter((batch) => processProfileKey(batch) === key);
}

export function fermentationMetrics(batch, baselineBatches = []) {
  const points = seriesForBatch(batch, "gravity");
  const first = points[0];
  const latest = points.at(-1);
  const gravityRate = points.length > 1 && latest.day > first.day ? (latest.value - first.value) / (latest.day - first.day) : null;
  const phPoints = seriesForBatch(batch, "ph");
  const phRate = phPoints.length > 1 && phPoints.at(-1).day > phPoints[0].day
    ? (phPoints.at(-1).value - phPoints[0].value) / (phPoints.at(-1).day - phPoints[0].day) : null;
  const apparentAttenuation = first && latest && first.value > 1000
    ? ((first.value - latest.value) / (first.value - 1000)) * 100 : null;
  const baseline = averageCurve(baselineBatches, "gravity");
  const latestBaseline = latest && baseline.find((point) => point.day === latest.day && point.count >= 2);
  const deviationPercent = latestBaseline ? ((latest.value - latestBaseline.value) / Math.max(1, Math.abs(latestBaseline.value - 1000))) * 100 : null;
  const firstDifference = points.map((point) => {
    const expected = baseline.find((candidate) => candidate.day === point.day && candidate.count >= 2);
    if (!expected || expected.sd === null) return null;
    return Math.abs(point.value - expected.value) > Math.max(2, expected.sd * 1.5) ? point.day : null;
  }).find((day) => day !== null) ?? null;
  let predictedFgDay = null;
  if (latest && points.length >= 3 && gravityRate !== null && gravityRate < -0.1 && Number.isFinite(Number(batch.fgTarget)) && latest.value > Number(batch.fgTarget)) {
    predictedFgDay = latest.day + ((latest.value - Number(batch.fgTarget)) / Math.abs(gravityRate));
  }
  return { first, latest, gravityRate, phRate, apparentAttenuation, deviationPercent, firstDifference, predictedFgDay };
}

/**
 * Pure-CO2 equilibrium reference, based on the published force-carbonation
 * curve. It is deliberately bounded to the chart's operating range and is
 * never an automated spunding or regulator command.
 */
export function pureCo2EquilibriumGaugeBar(temperatureC, targetVolumes, altitudeMeters = 0) {
  const temperature = Number(temperatureC);
  const volumes = Number(targetVolumes);
  const altitude = Number(altitudeMeters);
  if (!Number.isFinite(temperature) || !Number.isFinite(volumes) || temperature < 0 || temperature > 26.7 || volumes < 1.5 || volumes > 3.5) return null;
  const fahrenheit = (temperature * 9 / 5) + 32;
  const seaLevelPsi = -16.6999 - (0.0101059 * fahrenheit) + (0.00116512 * fahrenheit ** 2)
    + (0.173354 * fahrenheit * volumes) + (4.24267 * volumes) - (0.0684226 * volumes ** 2);
  // Published carbonation charts use gauge pressure and recommend +1 psi per
  // 2000 ft above sea level. Invalid altitude intentionally stays sea level.
  const gaugePsi = seaLevelPsi + (Number.isFinite(altitude) ? altitude / 609.6 : 0);
  return gaugePsi * 0.0689476;
}

// Inverse of the same published equilibrium curve. This is a pressure/
// temperature estimate only: it must never be presented as an actual dissolved
// CO2 measurement while fermentation, gas addition, or non-equilibrium are in play.
export function estimatedCo2VolumesFromGaugeBar(temperatureC, gaugeBar, altitudeMeters = 0) {
  const temperature = Number(temperatureC);
  const gauge = Number(gaugeBar);
  if (!Number.isFinite(temperature) || !Number.isFinite(gauge) || temperature < 0 || temperature > 26.7 || gauge < 0) return null;
  const lower = 1.5;
  const upper = 3.5;
  const minimum = pureCo2EquilibriumGaugeBar(temperature, lower, altitudeMeters);
  const maximum = pureCo2EquilibriumGaugeBar(temperature, upper, altitudeMeters);
  if (minimum == null || maximum == null || gauge < minimum || gauge > maximum) return null;
  let lo = lower;
  let hi = upper;
  for (let step = 0; step < 42; step += 1) {
    const middle = (lo + hi) / 2;
    const pressure = pureCo2EquilibriumGaugeBar(temperature, middle, altitudeMeters);
    if (pressure == null) return null;
    if (pressure < gauge) lo = middle;
    else hi = middle;
  }
  return (lo + hi) / 2;
}

export function carbonationEstimateHistory(batches, { altitudeMeters = 0 } = {}) {
  const differences = [];
  for (const batch of arrayOrEmpty(batches)) {
    for (const measurement of arrayOrEmpty(batch?.measurements)) {
      const actual = Number(measurement.co2Vol);
      const estimate = estimatedCo2VolumesFromGaugeBar(measurement.temperature, measurement.pressure, altitudeMeters);
      if (!Number.isFinite(actual) || !measurement.co2MeasurementMethod?.trim() || estimate == null) continue;
      differences.push(actual - estimate);
    }
  }
  if (!differences.length) return { sampleCount: 0, meanDifference: null };
  return { sampleCount: differences.length, meanDifference: differences.reduce((sum, value) => sum + value, 0) / differences.length };
}

const CO2_MOLAR_MASS_KG = 0.04401;
const GAS_CONSTANT = 8.314462618;
// A CO₂ "volume" is one litre of CO₂ per litre of beer at standard conditions.
// This is intentionally an estimate for planning, not a replacement for CBox.
const CO2_KG_PER_LITER_AT_STP = 0.001977;

function atmosphericPressureBar(altitudeMeters = 0) {
  const altitude = Number(altitudeMeters);
  const safeAltitude = Number.isFinite(altitude) ? Math.max(-500, Math.min(8_000, altitude)) : 0;
  return 1.01325 * ((1 - (2.25577e-5 * safeAltitude)) ** 5.25588);
}

function headspaceCo2MassKg(temperatureC, gaugeBar, headspaceLiters, altitudeMeters = 0) {
  const temperatureK = Number(temperatureC) + 273.15;
  const gauge = Number(gaugeBar);
  const headspaceM3 = Number(headspaceLiters) / 1000;
  if (!Number.isFinite(temperatureK) || temperatureK <= 0 || !Number.isFinite(gauge) || gauge < 0 || !Number.isFinite(headspaceM3) || headspaceM3 < 0) return null;
  const absolutePa = (atmosphericPressureBar(altitudeMeters) + gauge) * 100_000;
  return (absolutePa * headspaceM3 * CO2_MOLAR_MASS_KG) / (GAS_CONSTANT * temperatureK);
}

function dissolvedCo2MassKg(volumes, beerLiters) {
  const co2Volumes = Number(volumes);
  const liters = Number(beerLiters);
  return Number.isFinite(co2Volumes) && co2Volumes >= 0 && Number.isFinite(liters) && liters > 0
    ? co2Volumes * liters * CO2_KG_PER_LITER_AT_STP
    : null;
}

function totalMassAtEquilibrium(temperatureC, volumes, beerLiters, headspaceLiters, altitudeMeters = 0) {
  const pressure = pureCo2EquilibriumGaugeBar(temperatureC, volumes, altitudeMeters);
  const dissolved = dissolvedCo2MassKg(volumes, beerLiters);
  const headspace = pressure == null ? null : headspaceCo2MassKg(temperatureC, pressure, headspaceLiters, altitudeMeters);
  return dissolved == null || headspace == null ? null : dissolved + headspace;
}

function solveVolumeForTotalMass(totalMassKg, temperatureC, beerLiters, headspaceLiters, altitudeMeters = 0) {
  const lower = 2;
  const upper = 3.1;
  const lowerMass = totalMassAtEquilibrium(temperatureC, lower, beerLiters, headspaceLiters, altitudeMeters);
  const upperMass = totalMassAtEquilibrium(temperatureC, upper, beerLiters, headspaceLiters, altitudeMeters);
  if (lowerMass == null || upperMass == null || totalMassKg < lowerMass || totalMassKg > upperMass) return null;
  let lo = lower;
  let hi = upper;
  for (let step = 0; step < 42; step += 1) {
    const middle = (lo + hi) / 2;
    const middleMass = totalMassAtEquilibrium(temperatureC, middle, beerLiters, headspaceLiters, altitudeMeters);
    if (middleMass == null) return null;
    if (middleMass < totalMassKg) lo = middle;
    else hi = middle;
  }
  return (lo + hi) / 2;
}

/**
 * Closed-vessel cooling estimate. It is deliberately conditional: no external
 * CO₂ addition, no venting after the initial state, pure CO₂ headspace, and no
 * meaningful fermentation or hop-creep gas production during cooling.
 */
export function carbonationCoolingPlan(batch, configuration = {}, { targetTemperatureC = 0.5 } = {}) {
  const latest = usableMeasurements(batch).at(-1);
  const beerLiters = Number(configuration.beerVolumeLiters);
  const headspaceLiters = Number(configuration.headspaceLiters);
  const altitude = Number(configuration.altitudeMeters) || 0;
  const target = Number(batch.co2Target);
  const temperature = Number(latest?.temperature);
  const pressure = Number(latest?.pressure);
  const actualCo2 = Number(latest?.co2Vol);
  const method = latest?.co2MeasurementMethod?.trim();
  const terminalGravity = Number(configuration.confirmedTerminalGravity);
  const hasPlanningData = [beerLiters, headspaceLiters, target, temperature]
    .every(Number.isFinite) && beerLiters > 0 && headspaceLiters >= 0 && target >= 2 && target <= 3.1
    && temperature >= 0 && temperature <= 26.7;
  if (!hasPlanningData) return { ready: false, latest, reason: "vajag aktuālu temperatūru, CO₂ mērķi un automātiskos tvertnes tilpuma datus" };

  const coldTargetPressure = pureCo2EquilibriumGaugeBar(targetTemperatureC, target, altitude);
  const targetFinalMass = totalMassAtEquilibrium(targetTemperatureC, target, beerLiters, headspaceLiters, altitude);
  const preCoolEquilibriumVolumes = targetFinalMass == null ? null
    : solveVolumeForTotalMass(targetFinalMass, temperature, beerLiters, headspaceLiters, altitude);
  const preCoolGaugeBar = preCoolEquilibriumVolumes == null ? null
    : pureCo2EquilibriumGaugeBar(temperature, preCoolEquilibriumVolumes, altitude);
  const hasMeasuredCurrentCo2 = Number.isFinite(actualCo2) && actualCo2 >= 0 && Number.isFinite(pressure) && pressure >= 0;
  const currentDissolved = hasMeasuredCurrentCo2 ? dissolvedCo2MassKg(actualCo2, beerLiters) : null;
  const currentHeadspace = hasMeasuredCurrentCo2 ? headspaceCo2MassKg(temperature, pressure, headspaceLiters, altitude) : null;
  const predictedColdVolumes = currentDissolved == null || currentHeadspace == null ? null
    : solveVolumeForTotalMass(currentDissolved + currentHeadspace, targetTemperatureC, beerLiters, headspaceLiters, altitude);
  const residualGravityPoints = Number.isFinite(terminalGravity) && Number.isFinite(Number(latest?.gravity))
    ? Math.max(0, Number(latest.gravity) - terminalGravity)
    : null;
  const coolingStarted = (batch.actions || []).some((action) => action.type === "cool");
  const uncertain = !method || residualGravityPoints == null || residualGravityPoints > 0 || Boolean(batch.hasDryHop);
  return {
    ready: coldTargetPressure != null && targetFinalMass != null,
    latest, target, targetTemperatureC, coldTargetPressure, preCoolGaugeBar, preCoolEquilibriumVolumes,
    predictedColdVolumes, hasMeasuredCurrentCo2, residualGravityPoints, coolingStarted, uncertain,
    assumptions: "slēgta tvertne, tīrs CO₂ galvas telpā, bez ārēja CO₂ pievada, bez vēdināšanas un bez papildus fermentācijas dzesēšanas laikā",
  };
}

export function carbonationReadiness(batch, configuration = {}) {
  const latest = usableMeasurements(batch).at(-1);
  const blockers = [];
  if (latest?.co2Vol == null) blockers.push("nav aktuālā CO₂ mērījuma");
  if (!latest?.co2MeasurementMethod) blockers.push("aktuālajam CO₂ mērījumam nav norādīta metode/ierīce");
  if (latest?.temperature == null) blockers.push("nav aktuālās alus temperatūras");
  if (latest?.gravity == null) blockers.push("nav aktuālā blīvuma");
  if (!configuration.confirmedTerminalGravity) blockers.push("nav apstiprināta gala blīvuma vai forced-fermentation rezultāta");
  if (!Number.isFinite(Number(batch.co2Target))) blockers.push("nav mērķa CO₂");
  if (!configuration.beerVolumeLiters) blockers.push("nav ievadīts alus tilpums");
  if (!configuration.headspaceLiters) blockers.push("nav ievadīts galvas telpas tilpums");
  if (!configuration.hardwareMaxBar) blockers.push("nav tvertnes sertificētās maksimālās darba spiediena robežas");
  if (!configuration.prvLimitBar) blockers.push("nav PRV/drošības vārsta robežas");
  if (!configuration.deviceLimitBar) blockers.push("nav spundes/manometra darba robežas");
  if (!configuration.pressureBasis) blockers.push("nav norādīts, ka spiediens ir manometra (gauge) spiediens");
  if (configuration.altitudeMeters === null || configuration.altitudeMeters === undefined || configuration.altitudeMeters === "") blockers.push("nav ievadīts augstums virs jūras līmeņa");
  if (batch.hasDryHop && !configuration.hopCreepAcknowledged) blockers.push("Dry Hop gadījumā nav apstiprināts hop-creep risks");
  const ceiling = Math.min(2, ...[configuration.hardwareMaxBar, configuration.prvLimitBar, configuration.deviceLimitBar]
    .map(Number).filter(Number.isFinite));
  const co2Deficit = latest?.co2Vol != null && Number.isFinite(Number(batch.co2Target)) ? Number(batch.co2Target) - Number(latest.co2Vol) : null;
  const residualGravityPoints = latest?.gravity != null && configuration.confirmedTerminalGravity != null
    ? Math.max(0, Number(latest.gravity) - Number(configuration.confirmedTerminalGravity)) : null;
  const equilibriumGaugeBar = pureCo2EquilibriumGaugeBar(latest?.temperature, batch.co2Target, configuration.altitudeMeters);
  return { latest, blockers, ceiling: Number.isFinite(ceiling) ? ceiling : null, ready: blockers.length === 0, co2Deficit, residualGravityPoints, equilibriumGaugeBar };
}

// Compare the measured dissolved CO₂ to the recipe, independently of FG or
// whether a later row happens to omit CO₂. Never infer dissolved CO₂ from
// tank pressure, and don't predict gas transfer time from an equilibrium curve.
export function carbonationAdjustment(batch, { altitudeMeters = 0 } = {}) {
  const numeric = (value) => value != null && String(value).trim() !== "" && Number.isFinite(Number(value));
  const rows = [...arrayOrEmpty(batch?.measurements)]
    .filter((row) => row && Number.isFinite(Date.parse(row.measuredAt)))
    .sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt)
      || (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
  const measured = rows.findLast((row) => numeric(row.co2Vol) && Number(row.co2Vol) >= 0 && Number(row.co2Vol) <= 5);
  if (!measured || !numeric(batch.co2Target) || Number(batch.co2Target) <= 0) return null;
  const target = Number(batch.co2Target);
  const actual = Number(measured.co2Vol);
  const difference = Number((actual - target).toFixed(2));
  const temperature = numeric(measured.temperature) ? Number(measured.temperature) : null;
  const pressure = numeric(measured.pressure) && Number(measured.pressure) >= 0 ? Number(measured.pressure) : null;
  const outOfDate = rows.at(-1) !== measured;
  const hasMethod = Boolean(measured.co2MeasurementMethod?.trim());
  const rawReference = temperature == null ? null : pureCo2EquilibriumGaugeBar(temperature, target, altitudeMeters);
  const reference = rawReference != null && rawReference > 0 ? rawReference : null;
  const pressureRelation = pressure === null || reference === null ? null
    : Math.round(pressure * 100) < Math.round(reference * 100) ? "below"
    : Math.round(pressure * 100) > Math.round(reference * 100) ? "above" : "at";
  return { measured, actual, target, difference, temperature, pressure, reference, pressureRelation, outOfDate, hasMethod };
}
