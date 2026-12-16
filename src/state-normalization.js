export function arrayOrEmpty(value) {
  return Array.isArray(value) ? value : [];
}

const ARRAY_FIELDS = [
  "operators", "beerTypes", "fermenters", "batches", "deletedBatches", "workItems",
  "workItemEvents", "cleaningCycles", "cleaningEvents", "volumeEvents", "pendingSync",
  "backupExports", "backupRestoreDrills", "carbonationCalibrationLogs",
];

/** Fill absent legacy collection fields without inventing measurement values. */
export function normalizeAppState(value) {
  const state = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
  for (const field of ARRAY_FIELDS) state[field] = arrayOrEmpty(state[field]);
  state.batches = state.batches.map((batch) => {
    if (!batch || typeof batch !== "object" || Array.isArray(batch)) return batch;
    return {
      ...batch,
      measurements: arrayOrEmpty(batch.measurements),
      actions: arrayOrEmpty(batch.actions),
      packagingRuns: arrayOrEmpty(batch.packagingRuns),
    };
  });
  state.carbonationAdvisories = state.carbonationAdvisories && typeof state.carbonationAdvisories === "object" && !Array.isArray(state.carbonationAdvisories)
    ? state.carbonationAdvisories : {};
  return state;
}
