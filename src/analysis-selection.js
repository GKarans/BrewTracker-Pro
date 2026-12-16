/** Keep user-selected overlays limited to real, completed batches. */
export function toggleHistoricalSelection(selectedIds, batchId, eligibleIds, limit = 2) {
  const selected = Array.isArray(selectedIds) ? selectedIds.filter((id) => eligibleIds.includes(id)) : [];
  if (selected.includes(batchId)) return selected.filter((id) => id !== batchId);
  if (!eligibleIds.includes(batchId) || selected.length >= limit) return selected;
  return [...selected, batchId];
}

export function selectedHistoryBatches(batches, selectedIds, fallbackCount = 5) {
  const history = Array.isArray(batches) ? batches : [];
  const ids = Array.isArray(selectedIds) ? selectedIds : [];
  if (!ids.length) return history.slice(-fallbackCount);
  return ids.map((id) => history.find((batch) => batch.id === id)).filter(Boolean);
}
