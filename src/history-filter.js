export function filterHistoryBatches(batches, beerTypes, { query = "", beerTypeId = "all", from = "", to = "" } = {}) {
  const rows = Array.isArray(batches) ? batches : [];
  const beers = Array.isArray(beerTypes) ? beerTypes : [];
  const normalizedQuery = String(query).trim().toLocaleLowerCase("lv");
  return rows.filter((batch) => {
    if (!batch) return false;
    if (beerTypeId !== "all" && batch.beerTypeId !== beerTypeId) return false;
    const brewDate = typeof batch.brewDate === "string" ? batch.brewDate.slice(0, 10) : "";
    if (from && (!brewDate || brewDate < from)) return false;
    if (to && (!brewDate || brewDate > to)) return false;
    if (!normalizedQuery) return true;
    const beerName = beers.find((beer) => beer?.id === batch.beerTypeId)?.name || "";
    return `${beerName} ${batch.batchNumber || ""} ${batch.fermenterNumber ?? ""}`
      .toLocaleLowerCase("lv").includes(normalizedQuery);
  });
}
