export function batchStageLabel(batch) {
  if (batch?.status === "finished") return "Pabeigta";
  if (batch?.status === "cooling") return "Dzesēšana";
  if (batch?.status === "dry_hop") return "Dry Hop";
  if (batch?.status === "active") return "Fermentācija";
  return "Statuss nav zināms";
}

export function workItemState(item, operatorName = "") {
  if (item?.status === "accepted") return { label: operatorName ? `Pieņemts · ${operatorName}` : "Pieņemts", tone: "accepted" };
  if (item?.status === "postponed") return { label: "Atlikts · gaida izpildi", tone: "postponed" };
  if (item?.status === "todo") return { label: "Jāpieņem", tone: "todo" };
  if (item?.status === "completed") return { label: "Izpildīts", tone: "completed" };
  if (item?.status === "skipped") return { label: "Izlaists", tone: "skipped" };
  return { label: "Statuss nav zināms", tone: "unknown" };
}

export function anomalySummary(item) {
  const count = item?.warningCodes?.length || 0;
  if (!count) return null;
  const critical = (item.warningDetails || []).some((warning) => warning.severity === "critical");
  return {
    count,
    label: critical ? "Kritiska novirze" : "Brīdinājums",
    tone: critical ? "critical" : "warning",
  };
}
