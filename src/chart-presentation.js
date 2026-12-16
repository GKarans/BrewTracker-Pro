const DAY_MS = 86_400_000;

/** Fractional elapsed days from the brew date's Riga midnight, for chart placement only. */
export function fermentationChartDay(brewDate, timestamp) {
  const instant = Date.parse(timestamp || "");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(brewDate || ""));
  if (!Number.isFinite(instant) || !match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const localStart = Date.UTC(year, month - 1, day);
  let start = localStart;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Riga", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(start));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
    start = localStart - (represented - start);
  }
  return Math.max(0, (instant - start) / DAY_MS);
}

/** Split plotted observations when a fermentation day has no measurement. */
export function splitSeriesAtGaps(points = []) {
  const segments = [];
  for (const point of points) {
    if (!point || point.day == null || point.value == null || !Number.isFinite(Number(point.day)) || !Number.isFinite(Number(point.value))) continue;
    const segment = segments.at(-1);
    if (!segment || Number(point.day) - Number(segment.at(-1).day) > 1) segments.push([point]);
    else segment.push(point);
  }
  return segments;
}

/** A small set of explicit fermentation-day labels for narrow and wide charts. */
export function chartDayTicks(maxDay) {
  const last = Math.max(1, Math.ceil(Number(maxDay) || 1));
  return [...new Set([0, Math.round(last / 3), Math.round((last * 2) / 3), last])];
}

/** Phase markers are derived only from recorded actions; no phase is inferred. */
export function recordedPhaseMarkers(batch) {
  const labels = {
    spund: "Vārsts",
    dry_hop: "DH1",
    dry_hop_2: "DH2",
    cool: "Dzesēšana",
    finish: "Pildīšana",
  };
  const start = Date.parse(`${batch?.brewDate || ""}T00:00:00Z`);
  if (!Number.isFinite(start)) return [];
  return (Array.isArray(batch?.actions) ? batch.actions : []).flatMap((action) => {
    const label = labels[action?.type];
    const instant = Date.parse(action?.performedAt || "");
    if (!label || !Number.isFinite(instant)) return [];
    const day = Math.max(0, Math.floor((instant - start) / DAY_MS));
    const position = fermentationChartDay(batch.brewDate, action.performedAt);
    return [{ day: position == null ? day : Math.floor(position), chartDay: position, type: action.type, label, performedAt: action.performedAt }];
  }).sort((a, b) => a.day - b.day || a.performedAt.localeCompare(b.performedAt));
}

/** Historical phase timing is shown only when the configured sample count recorded it. */
export function averageRecordedPhaseMarkers(batches = [], types = ["spund", "dry_hop", "dry_hop_2", "cool"], minimumBatches = 3) {
  const labels = { spund: "Vārsts", dry_hop: "DH1", dry_hop_2: "DH2", cool: "Dzesēšana" };
  return types.flatMap((type) => {
    const positions = (Array.isArray(batches) ? batches : []).flatMap((batch) => {
      const action = (Array.isArray(batch?.actions) ? batch.actions : [])
        .filter((entry) => entry?.type === type && Number.isFinite(Date.parse(entry?.performedAt || "")))
        .sort((a, b) => Date.parse(a.performedAt) - Date.parse(b.performedAt))[0];
      const chartDay = action ? fermentationChartDay(batch?.brewDate, action.performedAt) : null;
      return chartDay == null ? [] : [chartDay];
    });
    if (positions.length < minimumBatches) return [];
    const chartDay = positions.reduce((sum, value) => sum + value, 0) / positions.length;
    return [{ type, label: `Vid. ${labels[type]}`, chartDay, day: Math.floor(chartDay), count: positions.length, isAverage: true }];
  });
}

/** Mean day of the last real measurement per completed batch; no readings are synthesized. */
export function averageLatestMeasurementDay(batches = [], metric, minimumBatches = 3) {
  const positions = (Array.isArray(batches) ? batches : []).flatMap((batch) => {
    const readings = (Array.isArray(batch?.measurements) ? batch.measurements : [])
      .filter((measurement) => Number.isFinite(Date.parse(measurement?.measuredAt || "")) && measurement[metric] != null && Number.isFinite(Number(measurement[metric])))
      .sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt));
    const latest = readings.at(-1);
    const chartDay = latest ? fermentationChartDay(batch?.brewDate, latest.measuredAt) : null;
    return chartDay == null ? [] : [chartDay];
  });
  if (positions.length < minimumBatches) return null;
  const chartDay = positions.reduce((sum, value) => sum + value, 0) / positions.length;
  return { chartDay, day: Math.floor(chartDay), count: positions.length };
}

/** Highest recorded temperature in the batch; this is a measured reference, not a setpoint. */
export function highestRecordedTemperature(batch) {
  const coolTime = (Array.isArray(batch?.actions) ? batch.actions : [])
    .filter((action) => action?.type === "cool" && Number.isFinite(Date.parse(action?.performedAt || "")))
    .map((action) => Date.parse(action.performedAt))
    .sort((a, b) => a - b)[0];
  const values = (Array.isArray(batch?.measurements) ? batch.measurements : [])
    .filter((measurement) => Number.isFinite(Date.parse(measurement?.measuredAt || "")) && (coolTime == null || Date.parse(measurement.measuredAt) <= coolTime))
    .filter((measurement) => measurement?.temperature !== null && measurement?.temperature !== undefined && measurement?.temperature !== "")
    .map((measurement) => Number(measurement?.temperature))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 26.7);
  return values.length ? Math.max(...values) : null;
}

export function formatChartPointLabel(batchNumber, point, metric, precision = 1) {
  const value = Number(point?.value);
  const date = Date.parse(point?.measuredAt || "");
  const timestamp = Number.isFinite(date)
    ? new Intl.DateTimeFormat("lv-LV", { timeZone: "Europe/Riga", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)
    : null;
  const formatted = Number.isFinite(value) ? value.toLocaleString("lv-LV", { maximumFractionDigits: precision, minimumFractionDigits: precision }) : "—";
  const unit = metric?.unit ? ` ${metric.unit}` : "";
  const method = point?.co2MeasurementMethod ? ` · metode: ${point.co2MeasurementMethod}` : "";
  return `Partija #${batchNumber} · ${point?.day}. fermentācijas diena${timestamp ? ` · ${timestamp}` : ""} · ${metric?.label || "Mērījums"}: ${formatted}${unit}${method}`;
}
