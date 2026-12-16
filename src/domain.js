import { parseDecimalInput } from "./numeric-input.js";

const arrayOrEmpty = (value) => Array.isArray(value) ? value : [];

export const BATCH_STATUS = Object.freeze({
  ACTIVE: "active",
  DRY_HOP: "dry_hop",
  COOLING: "cooling",
  FINISHED: "finished",
});

export const ACTION_TYPES = Object.freeze({
  SPUND: "spund",
  DRY_HOP: "dry_hop",
  DRY_HOP_2: "dry_hop_2",
  COOL: "cool",
  FINISH: "finish",
});

export const ACTION_LABELS = Object.freeze({
  spund: "Aizgriezt vārstu",
  dry_hop: "Pievienot Dry Hop",
  dry_hop_2: "Pievienot Dry Hop 2",
  cool: "Iestatīt 0 °C",
  finish: "Pildīšana",
});

export const FERMENTERS = Object.freeze([
  ...Array.from({ length: 9 }, (_, index) => ({ number: index + 1, name: `Tvertne ${index + 1}`, capacityTons: 4, type: "fermenter" })),
  { number: 10, name: "Tvertne 10", capacityTons: 1, type: "fermenter" },
  { number: 11, name: "Tvertne 11", capacityTons: 8, type: "fermenter" },
  { number: 12, name: "Tvertne 12", capacityTons: 8, type: "fermenter" },
  { number: 13, name: "Dzidra", capacityTons: 4, type: "brite" },
]);

export function getFermenter(number) {
  return FERMENTERS.find((item) => item.number === Number(number));
}

export function requiredPackagingRuns(volumeTons) {
  return Math.ceil(Number(volumeTons) / 4);
}

export function completedPackagingVolume(batch) {
  return (batch.packagingRuns || [])
    .filter((run) => run.status === "packaged")
    .reduce((total, run) => total + Number(run.volumeTons), 0);
}

export function packagingCyclesComplete(batch) {
  return (batch.packagingRuns || []).filter((run) => run.status === "packaged").length
    >= requiredPackagingRuns(batch.volumeTons);
}

export function filteredVolume(batch) {
  return (batch.packagingRuns || []).reduce((total, run) => total + Number(run.volumeTons), 0);
}

export function remainingInFermenter(batch) {
  return Math.max(0, Number(batch.volumeTons) - filteredVolume(batch));
}

// The brewery's centrifuge meter is deliberately NOT used in these
// calculations as product output: it includes discharge/cleaning liquid.
// A stage is only calculated when both sides of that stage were measured.
export function estimatedKettleResidueLiters(volumeTons) {
  return Math.ceil(Number(volumeTons) / 2) * 150;
}

export function estimatedFermenterHeelLiters(volumeTons) {
  return Number(volumeTons) > 4 ? 350 : 200;
}

export function calculateLossLedger(batch) {
  const runs = batch.packagingRuns || [];
  const measured = (key) => runs.filter((run) => run[key] != null).reduce((total, run) => total + Number(run[key]), 0);
  const sourceRuns = runs.filter((run) => run.sourceDrawnLiters != null);
  const briteRuns = runs.filter((run) => run.briteReceivedLiters != null);
  const packagedRuns = runs.filter((run) => run.packagedLiters != null);
  const grossRuns = runs.filter((run) => run.centrifugeLiters != null);
  const sourceLiters = sourceRuns.length ? measured("sourceDrawnLiters") : null;
  const briteLiters = briteRuns.length ? measured("briteReceivedLiters") : null;
  const packagedLiters = packagedRuns.length ? measured("packagedLiters") : null;
  const centrifugeGrossLiters = grossRuns.length ? measured("centrifugeLiters") : null;
  const stageDifference = (from, to) => from != null && to != null ? from - to : null;
  const percent = (amount, base) => amount != null && base ? (amount / base) * 100 : null;
  const expectedCycles = requiredPackagingRuns(batch.volumeTons);
  const sourceReleased = runs.filter((run) => run.status === "packaged").length >= expectedCycles;
  const nominalLiters = Number(batch.volumeTons) * 1000;
  return {
    nominalLiters,
    kettleResidueEstimateLiters: estimatedKettleResidueLiters(batch.volumeTons),
    fermenterHeelEstimateLiters: sourceReleased ? estimatedFermenterHeelLiters(batch.volumeTons) : null,
    sourceLiters,
    briteLiters,
    packagedLiters,
    centrifugeGrossLiters,
    // This is a system difference, not a claimed beer loss: gross includes
    // water/product expelled during centrifuge discharge and cleaning.
    centrifugeSystemDifferenceLiters: stageDifference(centrifugeGrossLiters, briteLiters),
    sourceToBriteLossLiters: stageDifference(sourceLiters, briteLiters),
    briteToPackageLossLiters: stageDifference(briteLiters, packagedLiters),
    totalNominalToPackageDifferenceLiters: stageDifference(nominalLiters, packagedLiters),
    sourceToBriteLossPercent: percent(stageDifference(sourceLiters, briteLiters), sourceLiters),
    briteToPackageLossPercent: percent(stageDifference(briteLiters, packagedLiters), briteLiters),
    yieldPercent: percent(packagedLiters, nominalLiters),
  };
}

export function formatBatchNumber(year, sequence, fermenterNumber) {
  const shortYear = String(year).slice(-2);
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999) {
    throw new Error("Kārtas numuram jābūt no 1 līdz 999.");
  }
  if (!Number.isInteger(fermenterNumber) || fermenterNumber < 1 || fermenterNumber > 13) {
    throw new Error("Tvertnes numuram jābūt no 1 līdz 13.");
  }
  return `${shortYear}${String(sequence).padStart(2, "0")}${fermenterNumber}`;
}

export function validateGravity(value, required = true) {
  const normalized = value == null ? "" : String(value).trim().replace(",", ".");
  if (!normalized && !required) return null;
  const specificGravity = /^[01]\.\d{3}$/.test(normalized);
  const parsed = parseDecimalInput(value, required);
  const number = specificGravity ? Math.round(parsed * 1000) : parsed;
  if (!Number.isInteger(number) || number < 950 || number > 1200) {
    throw new Error("Blīvumam jābūt veselam skaitlim no 950 līdz 1200, piemēram, 1056.");
  }
  return number;
}

export function validatePh(value, required = true) {
  const number = parseDecimalInput(value, required);
  if (number == null) return null;
  if (!Number.isFinite(number) || number < 0 || number > 14) {
    throw new Error("pH jābūt skaitlim no 0 līdz 14.");
  }
  return number;
}

export function validateTemperature(value, required = true) {
  const number = parseDecimalInput(value, required);
  if (number == null) return null;
  if (!Number.isFinite(number) || number < -5 || number > 50) {
    throw new Error("Temperatūrai jābūt no -5 līdz 50 °C.");
  }
  return number;
}

export function validatePressure(value, required = false) {
  const number = parseDecimalInput(value, required);
  if (number == null) return null;
  if (!Number.isFinite(number) || number < 0 || number > 2) {
    throw new Error("Spiedienam jābūt no 0 līdz 2 bar. Virs 2 bar mērījumu saglabāt nedrīkst.");
  }
  return number;
}

export function validateCo2(value, required = false) {
  const number = parseDecimalInput(value, required);
  if (number == null) return null;
  if (!Number.isFinite(number) || number < 0 || number > 5) {
    throw new Error("CO₂ jābūt no 0 līdz 5 vol.");
  }
  return number;
}

const warning = (code, severity, message, delta = null) => ({ code, severity, message, delta });

/** Pure warning detector. Missing optional values are deliberately ignored. */
export function detectMeasurementWarnings(draft, previous = null, recent = [], profile = {}) {
  const warnings = [];
  const gravityRise = previous ? Number(draft.gravity) - Number(previous.gravity) : 0;
  if (previous && gravityRise > (profile.gravityRisePoints ?? 3)) {
    warnings.push(warning("gravity_increase", gravityRise >= 10 ? "critical" : "warning",
      `Blīvums pieaudzis no ${previous.gravity} uz ${draft.gravity} (+${gravityRise} punkti).`, gravityRise));
  }

  if (Number(draft.ph) < (profile.phLow ?? 2.5) || Number(draft.ph) > (profile.phHigh ?? 6.5)) {
    warnings.push(warning("ph_unusual", "warning", `pH ${draft.ph} ir ārpus ierastā alus diapazona.`));
  }

  if (previous) {
    const temperatureDelta = Math.abs(Number(draft.temperature) - Number(previous.temperature));
    if (temperatureDelta >= (profile.temperatureWarningDelta ?? 5)) {
      const coolingExpected = draft.actionType === ACTION_TYPES.COOL && Number(draft.temperature) < Number(previous.temperature);
      warnings.push(warning("temperature_jump", temperatureDelta >= 10 && !coolingExpected ? "critical" : "warning",
        `Temperatūra mainījusies no ${previous.temperature} uz ${draft.temperature} °C (${temperatureDelta.toFixed(1)} °C).${coolingExpected ? " Ir atzīmēta dzesēšana." : ""}`, temperatureDelta));
    }
  }

  if (draft.pressure != null && Number(draft.pressure) > (profile.pressureWarningBar ?? 1.8)) {
    warnings.push(warning("pressure_high", "warning", `Spiediens ${draft.pressure} bar ir tuvu 2 bar darbības robežai.`));
  }

  const measuredTime = new Date(draft.measuredAt).getTime();
  const now = profile.now ? new Date(profile.now).getTime() : Date.now();
  if (measuredTime > now + (profile.futureToleranceMinutes ?? 15) * 60_000) {
    warnings.push(warning("timestamp_future", "critical", "Mērījuma laiks ir vairāk nekā 15 minūtes nākotnē."));
  }
  const latest = profile.latest || previous;
  if (latest && measuredTime < new Date(latest.measuredAt).getTime()) {
    warnings.push(warning("timestamp_old", "warning", `Mērījuma laiks ir agrāks par pēdējo ierakstu (${new Date(latest.measuredAt).toLocaleString("lv-LV")}).`));
  }

  const duplicate = recent.some((item) => Math.abs(new Date(item.measuredAt).getTime() - measuredTime) <= 15 * 60_000
    && Number(item.gravity) === Number(draft.gravity)
    && Number(item.ph) === Number(draft.ph)
    && Number(item.temperature) === Number(draft.temperature)
    && (item.pressure == null ? null : Number(item.pressure)) === (draft.pressure == null ? null : Number(draft.pressure))
    && (item.co2Vol == null ? null : Number(item.co2Vol)) === (draft.co2Vol == null ? null : Number(draft.co2Vol)));
  if (duplicate) warnings.push(warning("duplicate", "critical", "Tāds pats mērījums jau saglabāts 15 minūšu intervālā."));
  return warnings;
}

export function daysBetween(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + Math.round(days));
  return result.toISOString().slice(0, 10);
}

export function calculateHistoryStats(batches, beerTypeId) {
  const allBatches = arrayOrEmpty(batches);
  const relevant = allBatches.filter((batch) => batch.beerTypeId === beerTypeId && batch.status === BATCH_STATUS.FINISHED);
  const actionTypes = [ACTION_TYPES.SPUND, ACTION_TYPES.DRY_HOP, ACTION_TYPES.DRY_HOP_2, ACTION_TYPES.COOL, ACTION_TYPES.FINISH];
  return Object.fromEntries(actionTypes.map((type) => {
    const values = relevant.flatMap((batch) => {
      const action = arrayOrEmpty(batch.actions).find((item) => item.type === type);
      if (!action) return [];
      return [{ days: daysBetween(batch.brewDate, action.performedAt.slice(0, 10)), ...action }];
    });
    if (!values.length) return [type, null];
    const averageDays = values.reduce((sum, item) => sum + item.days, 0) / values.length;
    return [type, { count: values.length, averageDays, last: values.at(-1) }];
  }));
}

// Historical BeerSmith notes can contain incomplete or wrongly dated action
// lines. Do not turn a clearly implausible historical average into an
// operational deadline. Dry-hopped beers also need a real contact window:
// the first addition is not predicted before day 8 and cooling not before day
// 14. Actual gravity-triggered actions remain the operator's decision.
export function plannedActionDay(batch, type, stat) {
  if (!stat || !Number.isFinite(Number(stat.averageDays)) || Number(stat.averageDays) > 28) return null;
  const minimum = type === ACTION_TYPES.DRY_HOP || type === ACTION_TYPES.DRY_HOP_2 ? 8
    : type === ACTION_TYPES.COOL && batch.hasDryHop ? 14
      : 0;
  return Math.max(Number(stat.averageDays), minimum);
}

export function getRecommendedAction(batch) {
  const latest = arrayOrEmpty(batch.measurements).at(-1);
  if (!latest) return { type: "measure", label: "Ievadi pirmo mērījumu", tone: "neutral" };
  const completed = new Set(arrayOrEmpty(batch.actions).map((action) => action.type));
  if (!completed.has(ACTION_TYPES.SPUND) && latest.gravity <= batch.spundGravity) {
    return { type: ACTION_TYPES.SPUND, label: "Aizgriez vārstu", tone: "urgent" };
  }
  if (batch.hasDryHop && !completed.has(ACTION_TYPES.DRY_HOP) && latest.gravity <= batch.dryHopGravity) {
    return { type: ACTION_TYPES.DRY_HOP, label: "Pievieno Dry Hop", tone: "urgent" };
  }
  if (batch.dryHop2Gravity != null && !completed.has(ACTION_TYPES.DRY_HOP_2) && latest.gravity <= batch.dryHop2Gravity) {
    return { type: ACTION_TYPES.DRY_HOP_2, label: "Pievieno Dry Hop 2", tone: "urgent" };
  }
  if (!completed.has(ACTION_TYPES.COOL) && latest.gravity <= batch.coolingGravity) {
    return { type: ACTION_TYPES.COOL, label: "Iestati temperatūru uz 0 °C", tone: "urgent" };
  }
  if (completed.has(ACTION_TYPES.COOL) && latest.gravity <= batch.fgTarget) {
    const activeRun = (batch.packagingRuns || []).find((run) => run.status === "filtered");
    if (activeRun) return { type: "package", label: "Sapildi alu no Dzidras", tone: "urgent" };
  }
  return { type: "wait", label: "Turpini fermentāciju un veic mērījumu", tone: "normal" };
}

export function getDailyTasks(batch, date = new Date()) {
  if (batch.status === BATCH_STATUS.FINISHED) return [];
  // The brewery does not take routine readings on Saturday or Sunday.
  // Process actions are still shown when they are due; only the automatic
  // daily-measurement reminder is suppressed.
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Riga", weekday: "short" }).format(date);
  const weekend = weekday === "Sat" || weekday === "Sun";
  const dateKey = localDateKey(date);
  const latest = arrayOrEmpty(batch.measurements).at(-1);
  const recommendation = getRecommendedAction(batch);
  const completed = new Set(arrayOrEmpty(batch.actions).map((action) => action.type));
  const tasks = [];

  if (["urgent", "ready"].includes(recommendation.tone)) {
    tasks.push({ type: recommendation.type, label: recommendation.label, tone: recommendation.tone });
  }

  const measuredToday = arrayOrEmpty(batch.measurements).some((measurement) => localDateKey(measurement.measuredAt) === dateKey);
  if (!weekend && !measuredToday && !completed.has(ACTION_TYPES.COOL) && recommendation.type !== "package") {
    tasks.push({
      type: "measure",
      label: latest ? "Paņem obligāto dienas mērījumu" : "Ievadi pirmo mērījumu",
      tone: "urgent",
    });
  }

  return tasks;
}

export function buildWorkTimeline(batches, date = new Date()) {
  batches = arrayOrEmpty(batches);
  const dateKey = localDateKey(date);
  const active = batches.filter((batch) => batch.status !== BATCH_STATUS.FINISHED);
  return active.flatMap((batch) => {
    const daily = getDailyTasks(batch, date).map((task) => ({
      ...task,
      batchId: batch.id,
      date: dateKey,
      source: "current",
    }));
    const dailyTypes = new Set(daily.map((task) => task.type));
    const completed = new Set(arrayOrEmpty(batch.actions).map((action) => action.type));
    const stats = calculateHistoryStats(batches, batch.beerTypeId);
    const types = [ACTION_TYPES.SPUND, ...(batch.hasDryHop ? [ACTION_TYPES.DRY_HOP] : []), ...(batch.dryHop2Gravity != null ? [ACTION_TYPES.DRY_HOP_2] : []), ACTION_TYPES.COOL, ACTION_TYPES.FINISH];
    const predictions = types.flatMap((type) => {
      const stat = stats[type];
      if (!stat || completed.has(type) || dailyTypes.has(type)) return [];
      const plannedDay = plannedActionDay(batch, type, stat);
      if (plannedDay == null) return [];
      const predictedDate = addDays(batch.brewDate, plannedDay);
      const overdue = predictedDate < dateKey;
      return [{
        batchId: batch.id,
        type: `prediction_${type}`,
        date: predictedDate,
        predictedDate,
        label: overdue ? `Pārbaudi — prognozēts: ${ACTION_LABELS[type]}` : `Prognozēts: ${ACTION_LABELS[type]}`,
        tone: overdue ? "urgent" : "planned",
        source: "history",
        sampleCount: stat.count,
      }];
    });
    return [...daily, ...predictions];
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.tone === "urgent" ? -1 : 1));
}

/** Warn on Thursday and Friday about history-based actions forecast for this weekend. */
export function weekendPreparationWarnings(workItems, date = new Date()) {
  const todayKey = localDateKey(date);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Riga", weekday: "short" }).format(date);
  if (weekday !== "Thu" && weekday !== "Fri") return [];
  const daysUntilSaturday = weekday === "Thu" ? 2 : 1;
  const saturday = addDays(todayKey, daysUntilSaturday);
  const sunday = addDays(saturday, 1);
  return arrayOrEmpty(workItems).filter((item) => {
    const planned = item.predictedDate || item.dueAt || item.date;
    const day = planned ? localDateKey(new Date(`${String(planned).slice(0, 10)}T12:00:00Z`)) : null;
    return item.source === "history" && (day === saturday || day === sunday);
  }).map((item) => ({ ...item, weekendDate: item.predictedDate || item.dueAt || item.date, noticeDay: weekday === "Thu" ? "ceturtdien" : "piektdien" }));
}

function localDateKey(value) {
  return new Intl.DateTimeFormat("en-CA", { timeZone:"Europe/Riga", year:"numeric", month:"2-digit", day:"2-digit" }).format(value instanceof Date ? value : new Date(value));
}
