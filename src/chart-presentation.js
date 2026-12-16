const DAY_MS = 86_400_000;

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
    return [{ day: Math.max(0, Math.floor((instant - start) / DAY_MS)), label, performedAt: action.performedAt }];
  }).sort((a, b) => a.day - b.day || a.performedAt.localeCompare(b.performedAt));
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
