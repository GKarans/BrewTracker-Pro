const rigaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Riga", year: "numeric", month: "2-digit", day: "2-digit" });

export function rigaDateKey(value = new Date()) {
  return rigaDate.format(new Date(value));
}

export function batchYearForDate(value, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) throw new Error("Norādi derīgu vārīšanas datumu.");
  const date = new Date(value + "T00:00:00Z");
  const year = Number(value.slice(0, 4));
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || year < 2000) {
    throw new Error("Norādi derīgu vārīšanas datumu no 2000. gada.");
  }
  if (value > today) throw new Error("Vārīšanas datums nedrīkst būt nākotnē.");
  return year;
}

export function nextBatchSequence(batches, year) {
  return Math.max(0, ...batches.filter((batch) => Number(batch.year) === year).map((batch) => Number(batch.sequence))) + 1;
}

// Do not require or accept a work item just to log a reading. Only an
// already accepted measurement task on the reading's actual date is linked.
export function measurementWorkFields(items, batchId, measuredAt) {
  const date = rigaDateKey(measuredAt);
  const item = (items || []).find((candidate) =>
    candidate.batchId === batchId && candidate.type === "measure" &&
    candidate.status === "accepted" && candidate.dueAt && rigaDateKey(candidate.dueAt) === date
  );
  return item ? { workItemId: item.id, workItemVersion: item.version } : {};
}

export function sortMeasurements(measurements) {
  return [...measurements].sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt)
    || (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
}

export function measurementContext(batch, measuredAt) {
  const sorted = sortMeasurements(batch.measurements);
  const time = Date.parse(measuredAt);
  return {
    previous: sorted.filter((item) => Date.parse(item.measuredAt) <= time).at(-1) || null,
    latest: sorted.at(-1) || null,
  };
}
