import { openDB } from "idb";
import { normalizeAppState } from "./state-normalization.js";

const DB_NAME = "brewtracker-pro";
const STORE_NAME = "app-state";
const STATE_KEY = "current";

const defaultState = {
  operators: [
    { id: crypto.randomUUID(), name: "Operators", color: "#f3a712" },
  ],
  activeOperatorId: null,
  beerTypes: [],
  fermenters: [],
  batches: [],
  deletedBatches: [],
  workItems: [],
  workItemEvents: [],
  cleaningCycles: [],
  cleaningEvents: [],
  volumeEvents: [],
  carbonationAdvisories: {},
  backupExports: [],
  backupRestoreDrills: [],
  carbonationCalibrationLogs: [],
  backupMetadata: null,
  pendingSync: [],
  breweryDataVersion: null,
};

async function database() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      db.createObjectStore(STORE_NAME);
    },
  });
}

export async function loadState() {
  const db = await database();
  const stored = await db.get(STORE_NAME, STATE_KEY);
  if (stored) return normalizeAppState(stored);
  const initial = normalizeAppState(structuredClone(defaultState));
  initial.activeOperatorId = initial.operators[0].id;
  await db.put(STORE_NAME, initial, STATE_KEY);
  return initial;
}

export async function saveState(state, syncEvent = null) {
  const db = await database();
  const next = normalizeAppState(structuredClone(state));
  if (syncEvent) {
    next.pendingSync.push({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...syncEvent });
  }
  await db.put(STORE_NAME, next, STATE_KEY);
  return next;
}

export async function clearLocalData() {
  const db = await database();
  await db.delete(STORE_NAME, STATE_KEY);
}

// Drafts use separate keys so a remote state refresh cannot overwrite input.
export async function readMeasurementDraft(key) {
  return (await database()).get(STORE_NAME, key);
}

export async function writeMeasurementDraft(key, value) {
  const db = await database();
  if (value === null) await db.delete(STORE_NAME, key);
  else await db.put(STORE_NAME, value, key);
}

// Compare and delete in the same IndexedDB transaction. Another tab or a
// newly mounted form may have written a replacement during the RPC.
export async function clearSubmittedDraft(key, submitted) {
  const db = await database();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const current = await tx.store.get(key);
  if (current?.updatedAt === submitted.updatedAt &&
      JSON.stringify(current.values) === JSON.stringify(submitted.values)) {
    await tx.store.delete(key);
  }
  await tx.done;
}
