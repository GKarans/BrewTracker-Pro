import "./styles.css";
import { enhanceAccessibleUi } from "./ui-foundation.js";
import { renderIconSvg } from "./ui-icons.js";
import { normalizeReading, prepareGroup, projectGroup } from "./measurement-group.js";
import { orderActiveTanks } from "./tank-priority.js";
import { clearSubmittedDraft } from "./store.js";
import { archiveRejected, showRejected, mountMeasurementDraft, flushMeasurementDraft } from "./measurement-drafts.js";
import { ACTION_LABELS, ACTION_TYPES, BATCH_STATUS, FERMENTERS, addDays, buildWorkTimeline, calculateHistoryStats, calculateLossLedger, completedPackagingVolume, detectMeasurementWarnings, formatBatchNumber, getDailyTasks, getFermenter, getRecommendedAction, packagingCyclesComplete, plannedActionDay, remainingInFermenter, requiredPackagingRuns, validateCo2, validateGravity, validatePh, validatePressure, validateTemperature, weekendPreparationWarnings } from "./domain.js";
import { loadState, saveState } from "./store.js";
import { isSupabaseConfigured, supabase } from "./supabase.js";
import { deleteMeasurement, editMeasurement, fetchRemoteState, importBeerSmithHistory, syncEvent } from "./sync.js";
import { ANALYSIS_METRICS, averageCurve, carbonationAdjustment, carbonationCoolingPlan, carbonationEstimateHistory, carbonationReadiness, comparableBatches, estimatedCo2VolumesFromGaugeBar, fermentationMetrics, pureCo2EquilibriumGaugeBar, seriesForBatch } from "./analytics.js";
import { parseBeerSmithUpload } from "./beersmith-import.js";
import { BACKUP_SCHEMA_VERSION, EXPORT_TABLES, canonicalJson, archivePayload, createBackupArchive, downloadText, toCsv, validateBackupArchive } from "./backup.js";
import { openBatchPdfReport } from "./batch-report.js";
import { batchYearForDate, formatMeasurementGap, measurementContext, nextBatchSequence, rigaDateKey, sortMeasurements } from "./record-entry.js";
import { anomalySummary, batchStageLabel, workItemState } from "./ui-status.js";
import { operatorSessionBadge, operatorSwitchMarkup, operatorUnlockMarkup } from "./operator-session-ui.js";
import { advanceTankRound, clearTankRound, createTankRound, finishTankRound, readTankRound } from "./tank-round.js";
import { averageLatestMeasurementDay, averageRecordedPhaseMarkers, chartDayTicks, formatChartPointLabel, highestRecordedTemperature, recordedPhaseMarkers, splitSeriesAtGaps } from "./chart-presentation.js";
import { filterHistoryBatches } from "./history-filter.js";

const app = document.querySelector("#app");
let state = await loadState();
let route = new URLSearchParams(location.search).get("route") === "tasks" ? "tasks" : "dashboard";
let selectedBatchId = null;
let authSession = null;
let authMode = "login";
let brewery = null;
let operatorUnlocked = false;
let requestedWorkItemId = new URLSearchParams(location.search).get("work");
let requestedTankNumber = new URLSearchParams(location.search).get("tank");
let selectedAnalysisBeerId = null;
let historyQuery = "";
let historyBeerTypeId = "all";
let historyFrom = "";
let historyTo = "";
let tankFilter = "all";
let tankView = "cards";
let tankRoundScope = "";
let tankRound = null;
let measurementSubmitting = false;
let lastMeasurementNotice = "";
let idleLockTimer = null;

const OPERATOR_ID_SESSION_KEY = "brewtracker-operator-id";
const OPERATOR_TOKEN_SESSION_KEY = "brewtracker-operator-session";
const UI_PREFERENCES_KEY = "brewtracker-ui-preferences";

function readUiPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY) || "{}");
    return { highContrast: value.highContrast === true, textScale: value.textScale === "large" ? "large" : "normal", idleLockMinutes: [0,5,15,30].includes(Number(value.idleLockMinutes)) ? Number(value.idleLockMinutes) : 0 };
  } catch { return { highContrast:false, textScale:"normal", idleLockMinutes:0 }; }
}

function applyUiPreferences() {
  const prefs = readUiPreferences();
  document.documentElement.dataset.contrast = prefs.highContrast ? "high" : "normal";
  document.documentElement.dataset.textScale = prefs.textScale;
}

function resetIdleLockTimer() {
  clearTimeout(idleLockTimer);
  const minutes = readUiPreferences().idleLockMinutes;
  if (!operatorUnlocked || !minutes) return;
  idleLockTimer = setTimeout(async () => {
    const measurementForm = app.querySelector("#measurement-form");
    if (measurementForm) {
      try { await flushMeasurementDraft(measurementForm); } catch { /* The draft remains in its per-operator local queue. */ }
    }
    try { await revokeCurrentOperatorSession(); } catch { /* Local lock remains fail-closed when offline. */ }
    clearOperatorSession();
    operatorUnlockPage("Sesija bloķēta neaktivitātes dēļ. Melnraksts saglabāts; ievadi PIN, lai turpinātu.");
  }, minutes * 60_000);
}

function clearOperatorSession() {
  sessionStorage.removeItem(OPERATOR_ID_SESSION_KEY);
  sessionStorage.removeItem(OPERATOR_TOKEN_SESSION_KEY);
  operatorUnlocked = false;
}

function operatorSessionToken() {
  return sessionStorage.getItem(OPERATOR_TOKEN_SESSION_KEY);
}

async function revokeCurrentOperatorSession() {
  const token = operatorSessionToken();
  if (token && isSupabaseConfigured && !navigator.onLine) {
    throw new Error("Lai droši beigtu operatora sesiju, nepieciešams interneta savienojums.");
  }
  if (token && isSupabaseConfigured) {
    const { error } = await supabase.rpc("revoke_operator_session", { session_token: token });
    if (error) throw error;
  }
  clearOperatorSession();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character]);
}

function rememberOperatorSession(operatorId, sessionToken) {
  sessionStorage.setItem(OPERATOR_ID_SESSION_KEY, operatorId);
  sessionStorage.setItem(OPERATOR_TOKEN_SESSION_KEY, sessionToken);
}

async function createOperatorSession(operatorId, pin) {
  const { data, error } = await supabase.rpc("create_operator_session", {
    target_operator_id: operatorId,
    operator_pin: pin,
  });
  const session = Array.isArray(data) ? data[0] : data;
  if (error) throw error;
  return session?.session_token ? session : null;
}

async function revalidateOpenOperatorSession() {
  if (!operatorUnlocked || !navigator.onLine || !authSession) return;
  const token = operatorSessionToken();
  if (!token) { clearOperatorSession(); operatorUnlockPage(); return; }
  const { data, error } = await supabase.rpc("validate_operator_session", { session_token: token });
  if (error) return; // Preserve the token on retryable network/server failures.
  if (data !== state.activeOperatorId) {
    clearOperatorSession();
    operatorUnlockPage("Operatora sesija ir beigusies. Ievadi PIN, lai turpinātu.");
  }
}

function icon(name, size = 20) {
  return renderIconSvg(name, size);
}

function authPage(message = "", isError = false) {
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><div class="auth-brand"><span class="brand-mark">BT</span><div><h1>BrewTracker Pro</h1><p>Alus fermentācijas procesa asistents</p></div></div><div class="auth-tabs"><button type="button" data-auth-mode="login" class="${authMode === "login" ? "active" : ""}">Ieiet</button><button type="button" data-auth-mode="signup" class="${authMode === "signup" ? "active" : ""}">Reģistrēties</button></div><form id="auth-form"><div class="field"><label>E-pasts</label><input name="email" type="email" autocomplete="email" required placeholder="daritava@epasts.lv"></div><div class="field"><label>Parole</label><input name="password" type="password" autocomplete="${authMode === "login" ? "current-password" : "new-password"}" minlength="8" required placeholder="Vismaz 8 rakstzīmes"></div>${authMode === "signup" ? `<div class="field"><label>Atkārto paroli</label><input name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" required></div>` : ""}<div class="auth-message ${isError ? "error" : ""}">${escapeHtml(message)}</div><button class="primary full" type="submit">${authMode === "login" ? "Ieiet aplikācijā" : "Izveidot kontu"}</button></form><p class="auth-note">Šis būs viens kopīgs alus darītavas konts. Darbinieku darbības tiks nošķirtas ar operatoru profiliem un PIN.</p></section></main>`;
}

function onboardingPage(message = "") {
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><div class="auth-brand"><span class="brand-mark">BT</span><div><h1>Sākotnējā iestatīšana</h1><p>Izveido alus darītavu un pirmo operatoru</p></div></div><form id="onboarding-form"><div class="field"><label>Alus darītavas nosaukums</label><input name="breweryName" required value="Labietis" autocomplete="organization"></div><div class="field"><label>Pirmā operatora vārds</label><input name="operatorName" required autocomplete="name" placeholder="Piemēram, Jānis"></div><div class="field"><label>Operatora PIN</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required placeholder="4–8 cipari"></div><div class="field"><label>Atkārto PIN</label><input name="pinConfirm" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required></div><div class="auth-message error">${escapeHtml(message)}</div><button class="primary full" type="submit">Izveidot darba vidi</button></form><p class="auth-note">Tiks automātiski izveidotas 13 fermentācijas tvertnes. Vēlāk varēsi pievienot pārējos operatorus.</p></section></main>`;
}

function operatorUnlockPage(message = "", selectedOperatorId = "") {
  selectedOperatorId ||= app.querySelector('#operator-unlock-form select[name="operatorId"]')?.value || "";
  app.innerHTML = operatorUnlockMarkup({ breweryName:brewery?.name, operators:state.operators, message, selectedOperatorId });
  if (message) app.querySelector('#operator-pin')?.focus();
}

async function loadWorkspace() {
  let { data: breweryData, error } = await supabase.from("breweries").select("id, name, data_version").maybeSingle();
  if (error?.code === "42703" || error?.code === "PGRST204") {
    const fallback = await supabase.from("breweries").select("id, name").maybeSingle();
    breweryData = fallback.data ? { ...fallback.data, data_version: null } : null;
    error = fallback.error;
  }
  if (error) {
    if (error.code === "42P01") onboardingPage("Datubāzes tabulas nav atrastas. Pārbaudi, vai pirmā SQL migrācija ir izpildīta.");
    else onboardingPage(`Neizdevās ielādēt darba vidi: ${error.message}`);
    return;
  }
  brewery = breweryData;
  if (!brewery) { onboardingPage(); return; }
  if (state.breweryDataVersion != null && state.breweryDataVersion !== brewery.data_version) {
    state.beerTypes = [];
    state.batches = [];
    state.pendingSync = [];
  }
  state.breweryDataVersion = brewery.data_version;
  state = await saveState(state);
  const { data: operators, error: operatorError } = await supabase.from("operators").select("id, name, is_active").order("created_at");
  if (operatorError) { operatorUnlockPage(`Neizdevās ielādēt operatorus: ${operatorError.message}`); return; }
  state.operators = Array.isArray(operators) ? operators : [];
  const rememberedOperator = sessionStorage.getItem(OPERATOR_ID_SESSION_KEY);
  const rememberedToken = sessionStorage.getItem(OPERATOR_TOKEN_SESSION_KEY);
  if (rememberedOperator && rememberedToken && state.operators.some((operator) => operator.id === rememberedOperator)) {
    const { data: validatedOperator, error: sessionError } = await supabase.rpc("validate_operator_session", { session_token: rememberedToken });
    if (!sessionError && validatedOperator === rememberedOperator) {
      state.activeOperatorId = rememberedOperator;
      operatorUnlocked = true;
      state = await saveState(state);
      await refreshRemoteState();
      render();
      openRequestedTank();
      return;
    }
    if (sessionError) {
      operatorUnlocked = false;
      operatorUnlockPage("Sesiju pašlaik nevar pārbaudīt. Savienojuma kļūdas dēļ tā nav dzēsta; mēģini vēlreiz.");
      return;
    }
  }
  clearOperatorSession();
  operatorUnlockPage();
}

async function submitOnboarding(form) {
  const data = Object.fromEntries(new FormData(form));
  if (data.pin !== data.pinConfirm) { onboardingPage("PIN kodi nesakrīt."); return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true; button.textContent = "Veido darba vidi…";
  const { data: result, error } = await supabase.rpc("bootstrap_brewery", {
    brewery_name: data.breweryName.trim(),
    operator_name: data.operatorName.trim(),
    operator_pin: data.pin,
  });
  if (error) { onboardingPage(error.message.includes("Could not find") ? "Nav atrasta sākotnējās iestatīšanas funkcija. Izpildi jaunāko SQL migrāciju." : error.message); return; }
  brewery = { id: result.brewery_id, name: result.brewery_name };
  state.operators = [{ id: result.operator_id, name: result.operator_name, is_active: true }];
  let operatorSession;
  try {
    operatorSession = await createOperatorSession(result.operator_id, data.pin);
  } catch (sessionError) {
    operatorUnlockPage(`Darba vide izveidota, bet operatora sesiju neizdevās izveidot: ${sessionError.message}`);
    return;
  }
  if (!operatorSession) { operatorUnlockPage("Darba vide izveidota, bet PIN sesiju neizdevās izveidot."); return; }
  state.activeOperatorId = result.operator_id;
  operatorUnlocked = true;
  rememberOperatorSession(result.operator_id, operatorSession.session_token);
  state = await saveState(state);
  await refreshRemoteState();
  render();
  showDailyTasks(true);
  openRequestedWorkItem();
}

async function submitOperatorUnlock(form) {
  const data = Object.fromEntries(new FormData(form));
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true; button.textContent = "Pārbauda…";
  let operatorSession;
  try {
    operatorSession = await createOperatorSession(data.operatorId, data.pin);
  } catch (error) {
    operatorUnlockPage(`PIN pārbaudi neizdevās pabeigt: ${friendlySyncError(error)}`, data.operatorId);
    return;
  }
  if (!operatorSession) { operatorUnlockPage("PIN nav pareizs. Pārbaudi kodu un mēģini vēlreiz.", data.operatorId); return; }
  state.activeOperatorId = data.operatorId;
  operatorUnlocked = true;
  rememberOperatorSession(data.operatorId, operatorSession.session_token);
  state = await saveState(state);
  await refreshRemoteState();
  render();
  openRequestedWorkItem();
  openRequestedTank();
}

function openRequestedWorkItem() {
  if (!requestedWorkItemId) return;
  const id=requestedWorkItemId;
  requestedWorkItemId=null;
  history.replaceState({},"",location.pathname);
  setTimeout(()=>workItemDialog(id),0);
}

function openRequestedTank() {
  if (!requestedTankNumber) return;
  const number = Number(requestedTankNumber);
  requestedTankNumber = null;
  history.replaceState({}, "", location.pathname);
  if (!FERMENTERS.some((vessel) => vessel.number === number)) return;
  const batch = activeBatches().find((item) => item.fermenterNumber === number && !item.fermenterReleasedAt);
  if (batch) {
    selectedBatchId = batch.id;
    route = "batch";
    render();
    return;
  }
  route = "dashboard";
  render();
  requestAnimationFrame(() => {
    const card = app.querySelector(`[data-vessel-card="${number}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    card?.focus({ preventScroll: true });
  });
}

async function refreshRemoteState() {
  if (!navigator.onLine || !brewery || !operatorUnlocked) return;
  try {
    const token = operatorSessionToken();
    if (!token) throw new Error("Operatora sesija nav pieejama.");
    const legacyEvents = state.pendingSync.filter((event) => !event.operatorId);
    if (legacyEvents.length) {
      const legacySummary = legacyEvents.slice(0, 5).map((event) => {
        const relatedBatch = state.batches.find((batch) => (
          batch.id === event.entityId
          || batch.measurements.some((entry) => entry.id === event.entityId)
          || batch.actions.some((entry) => entry.id === event.entityId)
          || (batch.packagingRuns || []).some((entry) => entry.id === event.entityId)
        ));
        const beerName = state.beerTypes.find((beer) => beer.id === relatedBatch?.beerTypeId)?.name;
        const context = relatedBatch ? `#${relatedBatch.batchNumber}${beerName ? ` ${beerName}` : ""}` : event.entity;
        return `${event.createdAt ? formatDate(event.createdAt) : "Datums nav zināms"} · ${context}`;
      }).join("\n");
      const remainingCount = Math.max(0, legacyEvents.length - 5);
      const takeOwnership = window.confirm(
        `${legacyEvents.length} vecāki bezsaistes ieraksti nav piesaistīti operatoram:\n\n${legacySummary}`
        + `${remainingCount ? `\n…un vēl ${remainingCount}` : ""}\n\n`
        + `Vai apstiprini to piesaisti operatoram “${currentOperator()?.name || "Operators"}” un sinhronizāciju?`,
      );
      if (!takeOwnership) {
        alert("Vecie bezsaistes ieraksti netika nosūtīti. Tie paliek šajā ierīcē līdz apstiprināšanai.");
        return;
      }
      const confirmedAt = new Date().toISOString();
      state.pendingSync = state.pendingSync.map((event) => (event.operatorId ? event : {
        ...event,
        operatorId: state.activeOperatorId,
        legacyAttribution: { operatorId: state.activeOperatorId, confirmedAt, confirmedByUser: true },
      }));
      state = await saveState(state);
    }
    let syncStopped = false;
    for (const event of [...state.pendingSync]) {
      try {
        if (event.operatorId !== state.activeOperatorId) {
          alert("Rindā ir cita operatora ieraksts. Nosūtīšanai jāpieslēdzas tā autoram.");
          return;
        }
        if (!await syncEvent(state, event, brewery.id, token)) return;
        state.pendingSync = state.pendingSync.filter((item) => item.id !== event.id);
      } catch (error) {
        console.error("Queued synchronization failed", error);
        if (isTransientSyncError(error) || /session invalid|session expired/i.test(error.message)) return;
        await archiveRejected(event, friendlySyncError(error));
        state.pendingSync = state.pendingSync.filter((item) => item.id !== event.id);
        state = await saveState(state);
        const conflict = /VERSION_CONFLICT/i.test(error.message || "");
        alert(conflict
          ? "Bezsaistes izmaiņa konfliktē ar jaunāku ierakstu citā ierīcē un netika piemērota. Ielādēta servera versija."
          : `Bezsaistes izmaiņu nevarēja saglabāt: ${friendlySyncError(error)}`);
        syncStopped = true;
        break;
      }
    }
    if (state.pendingSync.length && !syncStopped) return;
    if (syncStopped) {
      await reloadRemotePreservingQueue(token);
      render();
      return;
    }
    const operatorId = state.activeOperatorId;
    const operators = state.operators;
    state = await fetchRemoteState(state, brewery.id, token);
    state.operators = operators;
    state.activeOperatorId = operatorId;
    await generatePersistedWorkItems(token);
    state = await saveState(state);
  } catch (error) {
    console.error("Supabase synchronization failed", error);
    if (!isTransientSyncError(error)) alert(`Datu ielāde neizdevās: ${friendlySyncError(error)}`);
  }
}

function generatedWorkPayload() {
  const generated = buildWorkTimeline(state.batches).map((task) => {
    const type=task.type.replace(/^prediction_/, "");
    const batch=state.batches.find((item)=>item.id===task.batchId);
    const occurrenceKey = workOccurrenceKey(batch, type, task.date);
    return { batch_id: task.batchId, occurrence_key: occurrenceKey, work_type:type, label:task.label.replace(/^Prognozēts: /,""), source:task.source, due_at:rigaLocalDateTimeToIso(task.date, 7) };
  });
  const currentDate=today();
  const monday=weekMondayKey(currentDate);
  generated.push({ batch_id:null, occurrence_key:`backup:${monday}`, work_type:"backup", label:"Lejupielādē nedēļas rezerves kopiju", source:"backup", due_at:rigaLocalDateTimeToIso(monday, 7) });
  return generated;
}

function weekMondayKey(dateKey) {
  const date=new Date(`${dateKey}T12:00:00Z`);
  const weekday=date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate()-weekday+1);
  return date.toISOString().slice(0,10);
}

function workOccurrenceKey(batch, type, dateKey) {
  if (type === "measure") return `${batch.id}:measure:${dateKey}`;
  if (["filter", "package"].includes(type)) {
    const filtered = (batch.packagingRuns || []).find((run) => run.status === "filtered");
    const cycle = type === "package" && filtered
      ? filtered.runNumber
      : (batch.packagingRuns || []).length + 1;
    return `${batch.id}:${type}:cycle-${Math.max(1, cycle)}`;
  }
  return `${batch.id}:${type}`;
}

async function generatePersistedWorkItems(token = operatorSessionToken()) {
  if (!navigator.onLine || !token || !isSupabaseConfigured) return;
  const payload = generatedWorkPayload();
  if (payload.length) {
    const { error } = await supabase.rpc("upsert_work_items", { session_token: token, generated_items: payload });
    if (error) throw error;
  }
  const [items, events] = await Promise.all([
    supabase.from("work_items").select("*").order("due_at"),
    supabase.from("work_item_events").select("*").order("created_at"),
  ]);
  if (items.error) throw items.error;
  if (events.error) throw events.error;
  state.workItems = (items.data || []).map((item) => ({ id:item.id, batchId:item.batch_id, occurrenceKey:item.occurrence_key, type:item.work_type, label:item.label, source:item.source, dueAt:item.due_at, status:item.status, acceptedBy:item.accepted_by, acceptedAt:item.accepted_at, completedBy:item.completed_by, completedAt:item.completed_at, postponedBy:item.postponed_by, postponedAt:item.postponed_at, postponeReason:item.postpone_reason, skippedBy:item.skipped_by, skippedAt:item.skipped_at, skipReason:item.skip_reason, linkedMeasurementId:item.linked_measurement_id, linkedActionId:item.linked_action_id, version:item.version }));
  state.workItemEvents = (events.data || []).map((item) => ({ id:item.id, workItemId:item.work_item_id, operatorId:item.operator_id, type:item.event_type, previousStatus:item.previous_status, newStatus:item.new_status, reason:item.reason, details:item.details, createdAt:item.created_at }));
  const badgeCount=state.workItems.filter((item)=>item.type!=="filter" && !["completed","skipped"].includes(item.status) && rigaDateKey(item.dueAt)<=today()).length;
  if("setAppBadge" in navigator) navigator.setAppBadge(badgeCount).catch(()=>{});
}

async function saveAndSync(event) {
  if (["processBundle", "packagingCompletion"].includes(event.entity)) {
    const batch = state.batches.find((item) => item.id === event.batchId);
    const action = batch?.actions.find((item) => item.id === event.actionId);
    const measurement = batch?.measurements.find((item) => item.id === event.measurementId);
    const packagingRun = batch?.packagingRuns?.find((item) => item.id === event.packagingRunId);
    if (!batch || !action || (event.entity === "processBundle" && !measurement) || (event.entity === "packagingCompletion" && !packagingRun)) {
      alert("Saistītās darbības dati nav pilnīgi; nekas netika sinhronizēts.");
      return false;
    }
    const beer = state.beerTypes.find((item) => item.id === batch.beerTypeId);
    const expectedVersions = {
      batch: batch.version ?? 0,
      action: action.version ?? 0,
      measurement: measurement?.version ?? 0,
      packagingRun: packagingRun?.version ?? 0,
      beer: beer?.version ?? 0,
    };
    batch.version = expectedVersions.batch + 1;
    action.version = expectedVersions.action + 1;
    if (measurement) measurement.version = expectedVersions.measurement + 1;
    if (packagingRun) packagingRun.version = expectedVersions.packagingRun + 1;
    if (beer) beer.version = expectedVersions.beer + 1;
    event = { ...event, entityId: batch.id, expectedVersions, beerExpectedVersion: expectedVersions.beer };
  }
  const entity = findLocalEntity(event.entity, event.entityId);
  const expectedVersion = event.expectedVersion ?? entity?.version ?? event.expectedVersions?.batch ?? 0;
  if (entity) entity.version = expectedVersion + 1;
  let beerExpectedVersion;
  if (event.entity === "batch" && ["create", "update"].includes(event.operation)) {
    const batch = state.batches.find((item) => item.id === event.entityId);
    const beer = state.beerTypes.find((item) => item.id === batch?.beerTypeId);
    if (beer) {
      beerExpectedVersion = beer.version ?? 0;
      beer.version = beerExpectedVersion + 1;
    }
  }
  const attributedEvent = { ...event, expectedVersion, beerExpectedVersion, operatorId: state.activeOperatorId };
  state = await saveState(event.entity === "measurementGroup" ? projectGroup(state,event) : state, attributedEvent);
  if (state.pendingSync.length > 1) {
    if (navigator.onLine && brewery && operatorUnlocked) await refreshRemoteState();
    return event.entity!=="measurementGroup" || state.pendingSync.some(e=>e.measurementId===event.measurementId)
      || state.batches.some(b=>b.id===event.batchId && b.measurements.some(m=>m.id===event.measurementId)
        && event.payload.actions.every(a=>b.actions.some(saved=>saved.id===a.id)));
  }
  if (!navigator.onLine || !brewery || !operatorUnlocked) return true;
  const queued = state.pendingSync.at(-1);
  try {
    if (!await syncEvent(state, queued, brewery.id, operatorSessionToken())) return true;
    state.pendingSync = state.pendingSync.filter((item) => item.id !== queued.id);
    state = await saveState(state);
    if (queued.workItemId || queued.entity==="measurementGroup") await refreshRemoteState();
    return true;
  } catch (error) {
    console.error("Change synchronization failed", error);
    if (queued.entity==="measurementGroup") {
      if (isTransientSyncError(error) || /session invalid|session expired/i.test(error.message)) return true;
      await archiveRejected(queued,friendlySyncError(error));
    }
    if (/VERSION_CONFLICT|ANOMALY_BASELINE_CHANGED/i.test(error.message || "")) {
      state.pendingSync = state.pendingSync.filter((item) => item.id !== queued.id);
      state = await saveState(state);
      alert(/ANOMALY_BASELINE_CHANGED/i.test(error.message || "")
        ? "Kopš ievades ir saglabāts jaunāks mērījums. Ielādēsim servera datus — pārbaudi novirzi un ievadi mērījumu vēlreiz."
        : "Šo ierakstu citā ierīcē jau mainīja. Tiks ielādēta jaunākā servera versija; pārbaudi datus un atkārto darbību.");
      await reloadRemotePreservingQueue(operatorSessionToken());
      render();
      return false;
    }
    if (/session invalid|session expired|does not match offline event/i.test(error.message || "")) {
      clearOperatorSession();
      operatorUnlockPage("Operatora sesija ir beigusies. Ievadi PIN, lai droši sinhronizētu izmaiņas.");
      return false;
    }
    if (isTransientSyncError(error)) return true;
    state.pendingSync = state.pendingSync.filter((item) => item.id !== queued.id);
    state = await saveState(state);
    alert(`Izmaiņu nevarēja saglabāt: ${friendlySyncError(error)}`);
    await reloadRemotePreservingQueue(operatorSessionToken());
    render();
    return false;
  }
}

function isTransientSyncError(error) {
  const message = `${error?.message || error || ""}`;
  const status = Number(error?.status || error?.statusCode || 0);
  return !navigator.onLine || status >= 500 || /failed to fetch|networkerror|network request|timeout|load failed/i.test(message);
}

function friendlySyncError(error) {
  const message = `${error?.message || error || "Nezināma kļūda"}`;
  if (/one_active_batch_per_fermenter/i.test(message)) return "tvertne jau ir aizņemta; vispirms atbrīvo tvertni.";
  if (/one_unreleased_batch_per_fermenter/i.test(message)) return "tvertne vēl ir piesaistīta citai partijai.";
  if (/duplicate key|unique constraint|batches_active_number/i.test(message)) return "partijas kārtas numurs jau tiek izmantots.";
  if (/VESSEL_NOT_READY/i.test(message)) return "tvertne ir netīra vai vēl nav gatava; vispirms reģistrē mazgāšanu.";
  return message;
}

async function reloadRemotePreservingQueue(token) {
  const pendingSync = [...state.pendingSync];
  const operatorId = state.activeOperatorId;
  const operators = state.operators;
  const remote = await fetchRemoteState(state, brewery.id, token);
  state = { ...remote, pendingSync, operators, activeOperatorId: operatorId };
  state = await saveState(state);
}

function findLocalEntity(entity, id) {
  if (entity === "batch") return state.batches.find((item) => item.id === id);
  for (const batch of state.batches) {
    if (entity === "measurement") { const item = batch.measurements.find((value) => value.id === id); if (item) return item; }
    if (entity === "action") { const item = batch.actions.find((value) => value.id === id); if (item) return item; }
    if (entity === "packagingRun") { const item = (batch.packagingRuns || []).find((value) => value.id === id); if (item) return item; }
  }
  return null;
}

async function submitAuth(form) {
  const data = Object.fromEntries(new FormData(form));
  if (authMode === "signup" && data.password !== data.passwordConfirm) {
    authPage("Paroles nesakrīt.", true);
    return;
  }
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = "Lūdzu, uzgaidi…";
  const result = authMode === "login"
    ? await supabase.auth.signInWithPassword({ email: data.email, password: data.password })
    : await supabase.auth.signUp({ email: data.email, password: data.password });
  if (result.error) {
    authPage(result.error.message === "Invalid login credentials" ? "Nepareizs e-pasts vai parole." : result.error.message, true);
    return;
  }
  if (authMode === "signup" && !result.data.session) {
    authMode = "login";
    authPage("Konts izveidots. Pārbaudi e-pastu un apstiprini reģistrāciju, pēc tam ienāc.");
    return;
  }
  authSession = result.data.session;
  await loadWorkspace();
}

function activeBatches() { return state.batches.filter((batch) => batch.status !== BATCH_STATUS.FINISHED); }
function activePackagingRun() { return state.batches.flatMap((batch) => (batch.packagingRuns || []).map((run) => ({ ...run, batch }))).find((item) => item.status === "filtered"); }
function vesselRecord(number) { return state.fermenters.find((item) => Number(item.number) === Number(number)); }
function vesselIsReady(number) { return ["free_clean", "legacy_ready"].includes(vesselRecord(number)?.cleanlinessStatus || "legacy_ready"); }
function vesselIsOccupied(number) {
  if (Number(number) === 13) return Boolean(activePackagingRun());
  return activeBatches().some((batch) => batch.fermenterNumber === Number(number) && !batch.fermenterReleasedAt);
}
function currentOperator() { return state.operators.find((operator) => operator.id === state.activeOperatorId) || state.operators[0]; }
function today() { return rigaDateKey(); }
function rigaLocalDateTimeToIso(dateKey, hour = 7, minute = 0) {
  const desired = Date.UTC(Number(dateKey.slice(0,4)), Number(dateKey.slice(5,7))-1, Number(dateKey.slice(8,10)), hour, minute);
  let instant = desired;
  for (let attempt=0; attempt<2; attempt+=1) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone:"Europe/Riga", hour12:false, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit" }).formatToParts(new Date(instant)).filter((part)=>part.type!=="literal").map((part)=>[part.type,part.value]));
    const represented = Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour)%24,Number(parts.minute));
    instant += desired-represented;
  }
  return new Date(instant).toISOString();
}
function localDateTimeValue(value = new Date()) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}
function formatDate(value) { return new Intl.DateTimeFormat("lv-LV", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${value.slice(0, 10)}T00:00:00`)); }

function dailyTaskItems() {
  if (isSupabaseConfigured && state.workItems?.length) {
    return state.workItems.filter((item) => item.type !== "filter" && !["completed", "skipped"].includes(item.status) && rigaDateKey(item.dueAt) <= today()).map((item) => {
      const batch = state.batches.find((candidate) => candidate.id === item.batchId);
      const beer = state.beerTypes.find((candidate) => candidate.id === batch?.beerTypeId);
      return { ...item, batch, beerName: beer?.name || (item.type === "backup" ? "BrewTracker Pro" : "Nezināms alus"), tone: rigaDateKey(item.dueAt) < today() ? "overdue" : "urgent" };
    }).filter((item) => item.batch || item.type === "backup");
  }
  return activeBatches().flatMap((batch) => {
    const beer = state.beerTypes.find((item) => item.id === batch.beerTypeId);
    const tasks = getDailyTasks(batch);
    const completed = new Set((batch.actions || []).map((action) => action.type));
    const stats = calculateHistoryStats(state.batches, batch.beerTypeId);
    const predictableActions = [ACTION_TYPES.SPUND, ...(batch.hasDryHop ? [ACTION_TYPES.DRY_HOP] : []), ...(batch.dryHop2Gravity != null ? [ACTION_TYPES.DRY_HOP_2] : []), ACTION_TYPES.COOL];
    for (const type of predictableActions) {
      const stat = stats[type];
      if (!stat || completed.has(type) || tasks.some((task) => task.type === type)) continue;
      const plannedDay = plannedActionDay(batch, type, stat);
      if (plannedDay == null) continue;
      const predictedDate = addDays(batch.brewDate, plannedDay);
      if (predictedDate <= today()) {
        tasks.push({ type: `check_${type}`, label: `Pārbaudi — prognozēts: ${ACTION_LABELS[type]}`, tone: "ready" });
      }
    }
    return tasks.map((task) => ({ ...task, batch, beerName: beer?.name || "Nezināms alus" }));
  });
}

function showDailyTasks(sendSystemNotification = false) {
  const tasks = dailyTaskItems();
  if (!tasks.length) return;
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<div class="dialog-card daily-dialog"><button class="dialog-close" data-close-daily>${icon("X")}</button><p class="eyebrow">Šodienas darbi</p><h2>${tasks.length} ${tasks.length === 1 ? "uzdevums" : "uzdevumi"}</h2><p>Atvēršana darbu nepieņem. Izvēlies darbu un nospied “Pieņemt”.</p><div class="daily-task-list">${tasks.map((task) => `<div class="daily-task-row"><button ${task.id ? `data-open-work-item="${escapeHtml(task.id)}"` : `data-daily-batch="${escapeHtml(task.batch?.id || "")}"`} class="daily-task ${escapeHtml(task.tone)}"><span class="tank-number">${task.type === "backup" ? icon("Download",18) : escapeHtml(task.batch?.fermenterNumber || "?")}</span><span><strong>${escapeHtml(task.beerName)}</strong><small>${task.batch ? `#${escapeHtml(task.batch.batchNumber)} · ` : ""}${escapeHtml(task.label)}</small></span>${icon("ChevronRight")}</button>${task.id ? `<button class="delete-daily-task" data-dismiss-daily-work="${escapeHtml(task.id)}" title="Dzēst paziņojumu">${icon("X",16)}</button>` : ""}</div>`).join("")}</div><button class="secondary full" data-close-daily>Aizvērt</button></div>`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", async (event) => {
    if (event.target === dialog || event.target.closest("[data-close-daily]")) dialog.close();
    const batchButton = event.target.closest("[data-daily-batch]");
    if (batchButton) {
      selectedBatchId = batchButton.dataset.dailyBatch;
      route = "batch";
      dialog.close();
      render();
    }
    const workButton = event.target.closest("[data-open-work-item]");
    if (workButton) { dialog.close(); workItemDialog(workButton.dataset.openWorkItem); }
    const dismissButton = event.target.closest("[data-dismiss-daily-work]");
    if (dismissButton) {
      const item = (state.workItems || []).find((candidate) => candidate.id === dismissButton.dataset.dismissDailyWork);
      if (!item || !confirm("Dzēst šo paziņojumu no darbu saraksta?")) return;
      try { await transitionWorkItem(item, "skip", { reason: "Operators manuāli izdzēsa paziņojumu." }); dialog.close(); render(); }
      catch (error) { alert(`Paziņojumu neizdevās dzēst: ${friendlySyncError(error)}`); }
    }
  });
  dialog.showModal();

  if (sendSystemNotification && "Notification" in window && Notification.permission === "granted") {
    navigator.serviceWorker?.ready.then((registration) => registration.showNotification("BrewTracker Pro — šodienas darbi", {
      body: tasks.slice(0, 3).map((task) => task.batch ? `Tvertne ${task.batch.fermenterNumber}: ${task.label}` : task.label).join("\n"),
      icon: "/icons/brewtracker.svg",
      badge: "/icons/brewtracker.svg",
      tag: `brewtracker-${today()}`,
    }));
  }
}

async function enableNotifications() {
  if (!("Notification" in window) || !("PushManager" in window) || !("serviceWorker" in navigator)) {
    alert("Šis pārlūks neatbalsta Web Push paziņojumus.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    alert("Paziņojumi netika atļauti. Tos vari ieslēgt Chrome vietnes iestatījumos.");
    render();
    return;
  }
  try {
    const configResponse = await fetch("/.netlify/functions/push-config");
    if (!configResponse.ok) throw new Error("Netlify Web Push atslēgas vēl nav konfigurētas.");
    const { publicKey } = await configResponse.json();
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const value = subscription.toJSON();
    const { error } = await supabase.rpc("register_push_subscription", {
      subscription_endpoint: value.endpoint,
      subscription_p256dh: value.keys.p256dh,
      subscription_auth: value.keys.auth,
      subscription_user_agent: navigator.userAgent,
    });
    if (error) throw error;
    alert("Web Push ieslēgts šim datoram. Katru rītu ap 07:00 saņemsi paziņojumu, ja būs neizpildīti darbi.");
  } catch (error) {
    alert(`Web Push neizdevās ieslēgt: ${error.message}`);
  }
  render();
}

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

function shell(content, title = "BrewTracker") {
  const taskCount = dailyTaskItems().length;
  app.innerHTML = `<div class="app-shell"><header class="topbar"><button class="brand" data-route="dashboard"><span class="brand-mark">BT</span><span>${escapeHtml(title)}</span></button><nav class="desktop-nav"><button data-route="dashboard" class="${route === "dashboard" ? "active" : ""}">${icon("LayoutDashboard", 17)} Tvertnes</button><button data-route="tasks" class="${route === "tasks" ? "active" : ""}">${icon("ListTodo", 17)} Darbi</button><button data-route="history" class="${route === "history" ? "active" : ""}">${icon("History", 17)} Vēsture</button><button data-route="analytics" class="${route === "analytics" ? "active" : ""}">${icon("ChartNoAxesCombined", 17)} Analīze</button><button data-route="settings" class="${route === "settings" ? "active" : ""}">${icon("Settings", 17)} Iestatījumi</button></nav>${taskCount ? `<button class="task-bell" data-show-daily-tasks title="Šodienas darbi">${icon("BellRing", 18)}<span>${taskCount}</span></button>` : ""}<div class="network ${navigator.onLine ? "online" : "offline"}">${navigator.onLine ? "Tiešsaistē" : "Bezsaistē"}</div>${operatorSessionBadge(currentOperator()?.name)}</header>${content}<nav class="bottom-nav"><button data-route="dashboard" class="${route === "dashboard" ? "active" : ""}">${icon("LayoutDashboard")}<span>Tvertnes</span></button><button data-route="tasks" class="${route === "tasks" ? "active" : ""}">${icon("ListTodo")}<span>Darbi</span></button><button data-route="history" class="${route === "history" ? "active" : ""}">${icon("History")}<span>Vēsture</span></button><button data-route="analytics" class="${route === "analytics" ? "active" : ""}">${icon("ChartNoAxesCombined")}<span>Analīze</span></button><button data-route="settings" class="${route === "settings" ? "active" : ""}">${icon("Settings")}<span>Iestatījumi</span></button></nav></div>`;
  const advisoryMethod = app.querySelector('#carbonation-advisory-form [name="co2MeasurementMethod"]');
  if (advisoryMethod) {
    const field = advisoryMethod.closest(".field");
    field.innerHTML = "<label>CO₂ mērījuma metode</label><p class=\"field-hint\">Metodi ieraksti pie jaunākā CO₂ mērījuma, nevis šeit.</p>";
  }
  enhanceAccessibleUi(app);
  applyUiPreferences();
}

function dashboard() {
  const batches = activeBatches();
  const readyCount = FERMENTERS.filter((tank) => tank.type === "fermenter" && !vesselIsOccupied(tank.number) && vesselIsReady(tank.number)).length;
  const taskCount = dailyTaskItems().length;
  const groups = { active: [], ready: [], dirty: [], brite: [] };
  for (const tank of FERMENTERS) {
    const group = tank.type === "brite" ? "brite" : vesselIsOccupied(tank.number) ? "active" : vesselIsReady(tank.number) ? "ready" : "dirty";
    groups[group].push(tank);
  }
  groups.active = orderActiveTanks(groups.active, batches, state.workItems?.length ? state.workItems : dailyTaskItems());
  tankRoundScope = `${brewery?.id || "local"}:${state.activeOperatorId || "operator"}`;
  tankRound = readTankRound(localStorage, tankRoundScope);
  const roundCurrent = tankRound?.tanks[tankRound.index];
  const roundPanel = tankRound?.completedAt
    ? `<section class="panel full tank-round-summary" aria-live="polite"><div><p class="eyebrow">Apgaita pabeigta</p><h2>${tankRound.visited.length} apmeklētas · ${tankRound.skipped.length} izlaistas no ${tankRound.tanks.length}</h2><p>Tvertnes: ${tankRound.tanks.join(", ")}</p></div><button class="secondary" data-round-clear>Aizvērt kopsavilkumu</button></section>`
    : tankRound
      ? `<section class="panel full tank-round-panel" aria-live="polite"><div><p class="eyebrow">Apgaita · saglabājas pēc pārlādes</p><h2>${Math.min(tankRound.index + 1, tankRound.tanks.length)} / ${tankRound.tanks.length} · ${roundCurrent == null ? "Pabeigta" : `Tvertne ${roundCurrent}`}</h2><p>Apmeklētas: ${tankRound.visited.join(", ") || "—"} · Izlaistas: ${tankRound.skipped.join(", ") || "—"}</p></div>${roundCurrent == null ? `<button class="secondary" data-round-finish>Pabeigt un skatīt kopsavilkumu</button>` : `<button class="primary" data-round-open="${roundCurrent}">Atvērt tvertni ${roundCurrent}</button><button class="secondary" data-round-next>Pabeigt tvertni · nākamā</button><button class="secondary" data-round-skip>Izlaist tvertni</button>`}<button class="text-button" data-round-finish>Beigt apgaitu</button></section>`
      : `<section class="panel full tank-round-start"><div><p class="eyebrow">Ātrā apgaita</p><h2>Izvēlies aktīvās tvertnes</h2><p>Atzīmētās tvertnes tiks ietvertas šajā apgaitā.</p></div><fieldset class="tank-round-options">${groups.active.map((tank) => { const batch = batches.find((item) => item.fermenterNumber === tank.number); const beer = state.beerTypes.find((item) => item.id === batch?.beerTypeId); return `<label><input type="checkbox" data-round-select="${tank.number}" checked><span>Tvertne ${tank.number} · ${escapeHtml(beer?.name || "Alus")} · #${escapeHtml(batch?.batchNumber || "—")}</span></label>`; }).join("") || `<p>Pašlaik nav aktīvu tvertņu apgaitai.</p>`}</fieldset><button class="primary" data-round-start ${groups.active.length ? "" : "disabled"}>Sākt apgaitu</button></section>`;
  const labels = { all: "Visas", active: "Aktīvās", ready: "Gatavās", dirty: "Mazgājamās", brite: "Dzidra" };
  const sections = Object.entries(groups).filter(([key]) => tankFilter === "all" || tankFilter === key).map(([key, tanks]) => tanks.length ? `<section class="tank-section ${key}"><h2>${labels[key]} <span>${tanks.length}</span></h2><div class="tank-grid ${tankView === "list" ? "tank-list" : ""}">${tanks.map((tank) => tankCard(tank.number)).join("")}</div></section>` : "").join("");
  shell(`<main>${roundPanel}<section class="page-heading"><div><p class="eyebrow">Fermentācijas pārskats · ${formatDate(today())}</p><h1>Kas jādara šodien?</h1></div><button class="primary" data-action="new-batch" aria-label="Sākt jaunu partiju">${icon("Plus")} Jauna partija</button></section><section class="summary"><article><strong>${batches.length}</strong><span>aktīvas partijas</span></article><article><strong>${readyCount}</strong><span>gatavas fermentācijas tvertnes</span></article><article><strong>${groups.dirty.length}</strong><span>mazgājamas fermentācijas tvertnes</span></article></section><button class="dashboard-work secondary" data-show-daily-tasks>${icon("ListTodo")} ${taskCount ? `${taskCount} šodienas un kavētie darbi — atvērt` : "Šodien nav neizpildītu darbu"}</button><div class="tank-toolbar"><div class="tank-filters" role="group" aria-label="Tvertņu filtrs">${Object.entries(labels).map(([key, label]) => `<button class="secondary" data-tank-filter="${key}" aria-pressed="${tankFilter === key}">${label} ${key === "all" ? FERMENTERS.length : groups[key].length}</button>`).join("")}</div><div class="tank-view" role="group" aria-label="Tvertņu attēlojums"><button class="secondary" data-tank-view="cards" aria-pressed="${tankView === "cards"}" aria-label="Kartītes">${icon("LayoutGrid")}</button><button class="secondary" data-tank-view="list" aria-pressed="${tankView === "list"}" aria-label="Saraksts">${icon("List")}</button></div></div>${sections || '<p class="empty-state">Šajā grupā tvertņu nav.</p>'}</main>`, "BrewTracker Pro");
}

function tankCard(number) {
  const vessel = getFermenter(number);
  if (vessel.type === "brite") {
    const activeRun = activePackagingRun();
    const beer = activeRun && state.beerTypes.find((item) => item.id === activeRun.batch.beerTypeId);
    const record = vesselRecord(number);
    const status = record?.cleanlinessStatus || "legacy_ready";
    const chemicals = (record?.lastCleaningChemicals || []).join(" ");
    return activeRun
      ? `<article class="tank-card brite occupied" data-vessel-card="${number}" data-open-batch="${activeRun.batch.id}"><div class="tank-number">D</div><div class="tank-main"><div class="card-top"><span class="batch-no">DZIDRA · ${activeRun.volumeTons} t</span><span class="days">Cikls ${activeRun.runNumber}</span></div><h2>${escapeHtml(beer?.name || "Alus")}</h2><p>Izfiltrēts, gaida pildīšanu</p><div class="recommendation urgent">${icon("PackageCheck", 18)} Sapildīt no Dzidras</div></div><button class="secondary vessel-qr" data-vessel-qr="${number}" aria-label="Tvertnes ${number} QR saite">QR</button>${icon("ChevronRight")}</article>`
      : `<article class="tank-card brite empty ${vesselIsReady(number) ? "clean" : "dirty"}" data-vessel-card="${number}"><div class="tank-number">D</div><div class="tank-main"><h2>Dzidra</h2><span class="vessel-state-badge ${vesselIsReady(number) ? "ready" : "dirty"}">${status === "legacy_ready" ? "Brīva · gatava (pārnests statuss)" : vesselIsReady(number) ? "Brīva · tīra" : "Brīva · netīra"}</span><p>4 t Brite Tank</p>${chemicals ? `<div class="chemical-badges">${chemicals.split(" ").map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}${record?.consecutiveAcidSkips >= 2 ? `<small class="acid-warning">Nākamajā mazgāšanā obligāti A</small>` : ""}</div><button class="secondary vessel-qr" data-vessel-qr="${number}" aria-label="Tvertnes ${number} QR saite">QR</button><button class="vessel-toggle" data-vessel-cleaning="${number}" aria-label="${vesselIsReady(number) ? "Atzīmēt Dzidru kā netīru" : "Reģistrēt Dzidras mazgāšanu"}">${icon(vesselIsReady(number) ? "ToggleRight" : "Waves")}<span>${vesselIsReady(number) ? "Atzīmēt netīru" : "Mazgāt"}</span></button></article>`;
  }
  const batch = activeBatches().find((item) => item.fermenterNumber === number && !item.fermenterReleasedAt);
  if (!batch) {
    const record = vesselRecord(number);
    const status = record?.cleanlinessStatus || "legacy_ready";
    const ready = vesselIsReady(number);
    const chemicals = record?.lastCleaningChemicals || [];
    const heading = status === "legacy_ready" ? "Brīva · gatava" : `Brīva · ${ready ? "tīra" : "netīra"}`;
    return `<article class="tank-card empty ${ready ? "clean" : "dirty"}" data-vessel-card="${number}"><div class="tank-number">${number}</div><div class="tank-main"><h2><span class="vessel-state-badge ${ready ? "ready" : "dirty"}">${heading}</span></h2><p>Kapacitāte ${vessel.capacityTons} t${status === "legacy_ready" ? " · pārnests statuss" : ""}</p>${chemicals.length ? `<div class="chemical-badges">${chemicals.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}${record?.consecutiveAcidSkips >= 2 ? `<small class="acid-warning">Nākamajā mazgāšanā obligāti S A D</small>` : ""}</div>${ready ? `<button data-action="new-batch" data-tank="${number}" title="Jauna partija">${icon("Plus")}</button>` : ""}<button class="secondary vessel-qr" data-vessel-qr="${number}" aria-label="Tvertnes ${number} QR saite">QR</button><button class="vessel-toggle" data-vessel-cleaning="${number}" aria-label="${ready ? `Atzīmēt tvertni ${number} kā netīru` : `Reģistrēt tvertnes ${number} mazgāšanu`}">${icon(ready ? "ToggleRight" : "Waves")}<span>${ready ? "Atzīmēt netīru" : "Mazgāt"}</span></button></article>`;
  }
  const beer = state.beerTypes.find((item) => item.id === batch.beerTypeId);
  const latest = sortMeasurements(batch.measurements).at(-1);
  const recommendation = getRecommendedAction(batch);
  const remaining = remainingInFermenter(batch);
  const latestTime = latest ? new Date(latest.measuredAt).toLocaleString("lv-LV", { timeZone: "Europe/Riga", hourCycle: "h23", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const value = (reading, unit = "") => reading == null || reading === "" ? "—" : `${escapeHtml(reading)}${unit}`;
  return `<article class="tank-card occupied" data-vessel-card="${number}" data-open-batch="${batch.id}"><div class="tank-number">${number}</div><div class="tank-main"><div class="card-top"><span class="batch-no">#${escapeHtml(batch.batchNumber)}</span><span class="days">${Math.max(0, Math.floor((Date.now() - new Date(batch.brewDate)) / 86400000))}. diena</span></div><h2>${escapeHtml(beer?.name || "Nezināms alus")} <small>${remaining} t${remaining !== Number(batch.volumeTons) ? ` palikušas no ${batch.volumeTons} t` : ""}</small></h2><div class="batch-status-line"><span class="batch-stage ${escapeHtml(batch.status)}">${escapeHtml(batchStageLabel(batch))}</span><small>${latest ? `Mērīts ${escapeHtml(latestTime)}` : "Mērījumu vēl nav"}</small></div><div class="tank-readings" aria-label="Pēdējie mērījumi"><span>Blīvums <b>${value(latest?.gravity)}</b></span><span>pH <b>${value(latest?.ph)}</b></span><span>Temperatūra <b>${value(latest?.temperature, " °C")}</b></span><span>Spiediens <b>${value(latest?.pressure, " bar")}</b></span></div><div class="recommendation ${recommendation.tone}">${icon(recommendation.tone === "urgent" ? "TriangleAlert" : "CircleCheck", 18)} ${recommendation.label}</div></div><button class="secondary vessel-qr" data-vessel-qr="${number}" aria-label="Tvertnes ${number} QR saite">QR</button>${icon("ChevronRight")}</article>`;
}

async function showVesselQr(number) {
  const href = new URL(location.pathname, location.origin);
  href.searchParams.set("tank", String(number));
  const dialog = document.createElement("dialog");
  dialog.className = "dialog-shell vessel-qr-dialog";
  dialog.innerHTML = `<form method="dialog" class="dialog-card"><button class="dialog-close" aria-label="Aizvērt">${icon("X")}</button><p class="eyebrow">Tvertne ${number}</p><h2>QR saite uz tvertnes skatu</h2><p>Pēc QR atvēršanas aplikācija prasīs ierasto pieslēgšanos un operatora PIN.</p><div class="qr-code" aria-live="polite">Veido QR kodu…</div><label class="field"><span>Saite</span><input readonly value="${escapeHtml(href.href)}"></label><button type="button" class="secondary" data-copy-vessel-link>Kopēt saiti</button></form>`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", async (event) => {
    if (event.target === dialog) dialog.close();
    if (!event.target.closest("[data-copy-vessel-link]")) return;
    try { await navigator.clipboard.writeText(href.href); event.target.textContent = "Saite nokopēta"; }
    catch { dialog.querySelector(".qr-code").insertAdjacentHTML("beforeend", "<p role=\"status\">Kopēšana nav pieejama; saiti vari iezīmēt laukā.</p>"); }
  });
  dialog.showModal();
  try {
    const QRCode = await import("qrcode");
    const dataUrl = await QRCode.toDataURL(href.href, { width: 240, margin: 2, errorCorrectionLevel: "M" });
    if (dialog.isConnected) dialog.querySelector(".qr-code").innerHTML = `<img src="${dataUrl}" alt="QR kods tvertnes ${number} saitei" width="240" height="240">`;
  } catch (error) {
    if (dialog.isConnected) dialog.querySelector(".qr-code").textContent = `QR kodu neizdevās izveidot: ${friendlySyncError(error)}`;
  }
}

function newBatchForm(tank = "") {
  const date = today();
  const nextSequence = nextBatchSequence(state.batches, batchYearForDate(date, date));
  const beerOptions = state.beerTypes.map((beer) => `<option value="${escapeHtml(beer.name)}">`).join("");
  shell(`<main class="narrow"><button class="text-button" data-route="dashboard">${icon("ArrowLeft")} Atpakaļ</button><section class="page-heading"><div><p class="eyebrow">Jauna fermentācija</p><h1>Izveidot partiju</h1></div></section><form id="batch-form" class="form-card"><div class="field full"><label>Alus nosaukums</label><input name="beerName" list="beer-types" required autocomplete="off"><datalist id="beer-types">${beerOptions}</datalist><small>Esošam nosaukumam tiks izmantoti saglabātie sliekšņi.</small></div><div class="field"><label>Tilpums, tonnas</label><input name="volumeTons" type="number" min="0.1" step="0.1" required></div><div class="field"><label>Vārīšanas datums</label><input name="brewDate" type="date" value="${date}" min="2000-01-01" max="${date}" required><small>Norādi faktisko vārīšanas datumu, arī ievadot vēlāk.</small></div><div class="field"><label>Kārtas numurs gadā</label><input name="sequence" type="number" min="1" max="999" value="${nextSequence}" required><button type="button" class="text-button sequence-reset" id="reset-batch-sequence">Atiestatīt kārtas numuru</button><small id="batch-number-preview" aria-live="polite"></small></div><div class="field"><label>Fermentācijas tvertne</label><select name="fermenterNumber" required><option value="">Izvēlies tīru tvertni</option>${FERMENTERS.filter((item) => item.type === "fermenter").map((item) => { const occupied=vesselIsOccupied(item.number); const ready=vesselIsReady(item.number); return `<option value="${item.number}" ${String(item.number) === String(tank) ? "selected" : ""} ${occupied || !ready ? "disabled" : ""}>${item.name} · max ${item.capacityTons} t${occupied ? " — aizņemta" : !ready ? " — netīra" : " — tīra"}</option>`; }).join("")}</select></div><hr><h2 class="full">Procesa sliekšņi</h2><div class="field"><label>Sākotnējais blīvums (OG)</label><input name="ogTarget" inputmode="numeric" placeholder="1056" required></div><div class="field"><label>Gala blīvums (FG)</label><input name="fgTarget" inputmode="numeric" placeholder="1012" required></div><div class="field"><label>Vārstu aizgriezt pie</label><input name="spundGravity" inputmode="numeric" placeholder="1026" required></div><div class="field"><label>Dzesēt uz 0 °C pie</label><input name="coolingGravity" inputmode="numeric" placeholder="1018" required></div><label class="check full"><input name="hasDryHop" type="checkbox"><span>Šim alum ir Dry Hop</span></label><div class="field" id="dry-hop-field" hidden><label>Dry Hop 1 pie blīvuma</label><input name="dryHopGravity" inputmode="numeric" placeholder="1022"></div><label class="check full"><input name="hasDryHop2" type="checkbox"><span>Šim alum ir otrs Dry Hop</span></label><div class="field" id="dry-hop-2-field" hidden><label>Dry Hop 2 pie blīvuma</label><input name="dryHop2Gravity" inputmode="numeric" placeholder="1018"></div><div class="field"><label>Pildīšanas dienas CO₂ mērķis, vol</label><input name="co2Target" type="number" min="1" max="4" step="0.1" value="2.4" required><small>Receptes mērķis, piem., 2.1–2.6 vol. Tiks saglabāts šai partijai un alus profilam.</small></div><div class="form-error full" id="form-error"></div><button class="primary full" type="submit">Izveidot partiju</button></form></main>`, "Jauna partija");
  const checkbox = document.querySelector('[name="hasDryHop"]');
  const secondDryHopCheckbox = document.querySelector('[name="hasDryHop2"]');
  const beerInput = document.querySelector('[name="beerName"]');
  const batchForm = document.getElementById("batch-form");
  const brewDateInput = batchForm.elements.namedItem("brewDate");
  const sequenceInput = batchForm.elements.namedItem("sequence");
  const vesselInput = batchForm.elements.namedItem("fermenterNumber");
  const sequenceReset = document.getElementById("reset-batch-sequence");
  const preview = document.getElementById("batch-number-preview");
  let sequenceEdited = false;
  function showBatchNumber() {
    sequenceReset.disabled = !brewDateInput.value || !brewDateInput.validity.valid;
    const valid = !sequenceReset.disabled && sequenceInput.value && sequenceInput.validity.valid && vesselInput.value;
    preview.textContent = valid
      ? `Partijas numurs: ${brewDateInput.value.slice(2, 4)} · ${sequenceInput.value.padStart(2, "0")} · ${vesselInput.value}`
      : "Izvēlētajā gadā tiek piedāvāts nākamais brīvais kārtas numurs.";
  }
  function resetBatchSequence() {
    if (!brewDateInput.value || !brewDateInput.validity.valid) return;
    sequenceEdited = false;
    sequenceInput.value = nextBatchSequence(state.batches, batchYearForDate(brewDateInput.value, date));
    showBatchNumber();
  }
  sequenceInput.addEventListener("input", () => {
    sequenceEdited = sequenceInput.value !== "";
    showBatchNumber();
  });
  brewDateInput.addEventListener("change", () => {
    if (!sequenceEdited) resetBatchSequence();
    showBatchNumber();
  });
  vesselInput.addEventListener("change", showBatchNumber);
  sequenceReset.addEventListener("click", resetBatchSequence);
  showBatchNumber();
  checkbox.addEventListener("change", () => {
    document.querySelector("#dry-hop-field").hidden = !checkbox.checked;
    if (!checkbox.checked) { secondDryHopCheckbox.checked = false; }
    document.querySelector("#dry-hop-2-field").hidden = !checkbox.checked || !secondDryHopCheckbox.checked;
  });
  secondDryHopCheckbox.addEventListener("change", () => {
    if (secondDryHopCheckbox.checked) checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
  });
  beerInput.addEventListener("change", () => {
    const beer = state.beerTypes.find((item) => item.name.toLocaleLowerCase("lv") === beerInput.value.trim().toLocaleLowerCase("lv"));
    if (!beer) return;
    ["ogTarget", "fgTarget", "spundGravity", "coolingGravity", "dryHopGravity", "dryHop2Gravity", "co2Target"].forEach((name) => { document.querySelector(`[name="${name}"]`).value = beer[name] ?? ""; });
    checkbox.checked = beer.hasDryHop; secondDryHopCheckbox.checked = beer.dryHop2Gravity != null; checkbox.dispatchEvent(new Event("change"));
  });
}

async function submitBatch(form) {
  try {
    if (isSupabaseConfigured && !navigator.onLine) throw new Error("Jaunu partiju var sākt tikai tiešsaistē, lai pārbaudītu tvertnes tīrību.");
    const data = Object.fromEntries(new FormData(form));
    const year = batchYearForDate(data.brewDate, today());
    const sequence = Number(data.sequence);
    const fermenterNumber = Number(data.fermenterNumber);
    const vessel = getFermenter(fermenterNumber);
    if (!vessel || vessel.type !== "fermenter") throw new Error("Izvēlies fermentācijas tvertni no 1 līdz 12.");
    if (Number(data.volumeTons) > vessel.capacityTons) throw new Error(`${vessel.name} maksimālā ietilpība ir ${vessel.capacityTons} t.`);
    const batchNumber = formatBatchNumber(year, sequence, fermenterNumber);
    if (state.batches.some((batch) => Number(batch.year) === year && Number(batch.sequence) === sequence)) throw new Error(`Kārtas numurs ${sequence} jau ir izmantots ${year}. gadā.`);
    if (state.batches.some((batch) => batch.batchNumber === batchNumber)) throw new Error(`Partija ${batchNumber} jau eksistē.`);
    if (vesselIsOccupied(fermenterNumber)) throw new Error(`Tvertne ${fermenterNumber} jau ir aizņemta.`);
    if (!vesselIsReady(fermenterNumber)) throw new Error(`Tvertne ${fermenterNumber} nav tīra un gatava jaunam alum.`);
    let beer = state.beerTypes.find((item) => item.name.toLocaleLowerCase("lv") === data.beerName.trim().toLocaleLowerCase("lv"));
    const targets = { ogTarget: validateGravity(data.ogTarget), fgTarget: validateGravity(data.fgTarget), spundGravity: validateGravity(data.spundGravity), coolingGravity: validateGravity(data.coolingGravity), hasDryHop: data.hasDryHop === "on", dryHopGravity: data.hasDryHop === "on" ? validateGravity(data.dryHopGravity) : null, dryHop2Gravity: data.hasDryHop2 === "on" ? validateGravity(data.dryHop2Gravity) : null, co2Target: Number(data.co2Target) };
    if (!beer) { beer = { id: crypto.randomUUID(), name: data.beerName.trim(), ...targets }; state.beerTypes.push(beer); }
    else Object.assign(beer, targets);
    const batch = { id: crypto.randomUUID(), version: 0, batchNumber, year, sequence, fermenterNumber, beerTypeId: beer.id, volumeTons: Number(data.volumeTons), brewDate: data.brewDate, status: BATCH_STATUS.ACTIVE, ...targets, measurements: [], actions: [], packagingRuns: [], createdAt: new Date().toISOString(), createdBy: currentOperator().id };
    state.batches.push(batch);
    if (!await saveAndSync({ entity: "batch", operation: "create", entityId: batch.id })) return;
    selectedBatchId = batch.id; route = "batch"; render();
  } catch (error) { document.querySelector("#form-error").textContent = error.message; }
}

function batchDetail() {
  const batch = state.batches.find((item) => item.id === selectedBatchId);
  if (!batch) { route = "dashboard"; return dashboard(); }
  const rawBeer = state.beerTypes.find((item) => item.id === batch.beerTypeId);
  const beer = { ...rawBeer, name: escapeHtml(rawBeer?.name || "Nezināms alus") };
  const recommendation = getRecommendedAction(batch);
  const stats = calculateHistoryStats(state.batches, batch.beerTypeId);
  shell(`<main class="narrow batch-detail-page"><button class="text-button" data-route="dashboard">${icon("ArrowLeft")} Visas tvertnes</button><section class="batch-hero"><div><span class="batch-no">#${escapeHtml(batch.batchNumber)} · Tvertne ${escapeHtml(batch.fermenterNumber)}</span><h1>${escapeHtml(beer.name)} <small>${remainingInFermenter(batch)} t tvertnē no ${batch.volumeTons} t</small></h1><p>Sākts ${formatDate(batch.brewDate)}</p></div><div class="hero-actions"><span class="status">${batch.status === BATCH_STATUS.FINISHED ? "Pabeigts" : "Aktīvs"}</span><button class="secondary" data-export-batch-pdf="${batch.id}">${icon("FileDown", 17)} PDF atskaite</button><button class="secondary" data-export-batch-csv="${batch.id}">${icon("Files", 17)} CSV dati</button><button class="danger-button" data-delete-batch="${batch.id}">${icon("Trash2", 17)} Dzēst partiju</button></div></section><section class="action-banner ${recommendation.tone}"><div>${icon("Sparkles", 24)}<span><small>Ieteicamā darbība</small><strong>${recommendation.label}</strong></span></div></section>${predictionPanel(batch, stats)}${packagingPanel(batch)}<section class="detail-grid"><article class="panel"><div class="panel-title"><h2>Jauns mērījums</h2><span>Var saglabāt bez interneta</span></div><form id="measurement-form" class="measurement-form"><div class="field full"><label>Mērījuma datums un laiks</label><input name="measuredAt" type="datetime-local" value="${localDateTimeValue()}" required><small>Rīgas laiks. Katrai darbībai vari norādīt savu laiku.</small></div><div class="field"><label>Blīvums</label><input name="gravity" inputmode="numeric" placeholder="1054" required></div><div class="field"><label>pH</label><input name="ph" type="number" min="0" step="0.01" placeholder="4.20" required></div><div class="field"><label>Temperatūra °C</label><input name="temperature" type="number" min="-5" max="50" step="0.1" placeholder="19.5" required></div><div class="field"><label>Spiediens bar</label><input name="pressure" type="number" min="0" max="2" step="0.01" placeholder="0.80"></div><div class="field"><label>CO₂, vol <small>(neobligāts)</small></label><input name="co2Vol" type="number" min="0" max="5" step="0.1" placeholder="—"></div><div class="field"><label>CO₂ mērīšanas metode</label><input value="Taprite 2701-BCT" readonly><input type="hidden" name="co2MeasurementMethod" value="Taprite 2701-BCT"></div><fieldset class="field full action-checks"><legend>Veiktās darbības <small>(neobligāti)</small></legend><small>Atzīmē visas darbības, kas veiktas pēc šī mērījuma.</small><label><input type="checkbox" name="actionTypes" value="spund"> Aizgriezts vārsts</label>${batch.hasDryHop ? `<label><input type="checkbox" name="actionTypes" value="dry_hop"> Pievienots Dry Hop 1</label>` : ""}${batch.dryHop2Gravity != null ? `<label><input type="checkbox" name="actionTypes" value="dry_hop_2"> Pievienots Dry Hop 2</label>` : ""}<label><input type="checkbox" name="actionTypes" value="cool"> Iestatīta dzesēšana uz 0 °C</label></fieldset><div class="field full"><label>Piezīme</label><input name="note" placeholder="Neobligāta piezīme"></div><div class="form-error full" id="measurement-error"></div><button class="primary full">${icon("Save")} Saglabāt mērījumu</button></form></article><article class="panel"><div class="panel-title"><h2>Fermentācijas darbības</h2></div><div class="action-list">${[ACTION_TYPES.SPUND, ...(batch.hasDryHop ? [ACTION_TYPES.DRY_HOP] : []), ...(batch.dryHop2Gravity != null ? [ACTION_TYPES.DRY_HOP_2] : []), ACTION_TYPES.COOL].map((type) => actionButton(batch, type)).join("")}</div></article></section>${lossLedgerPanel(batch)}<section class="panel"><div class="panel-title"><h2>Mērījumu vēsture</h2><span>${batch.measurements.length} ieraksti</span></div>${measurementTable(batch)}</section></main>`, beer.name);
  const batchHero = app.querySelector(".batch-hero > div");
  if (batchHero) {
    const started = batchHero.querySelector("p");
    if (started) started.innerHTML = `Sākts ${formatDate(batch.brewDate)} · Pildīšanas CO₂ mērķis: <strong>${Number(batch.co2Target).toFixed(1)} vol</strong>`;
  }
  const heroActions = app.querySelector(".hero-actions");
  if (heroActions) heroActions.insertAdjacentHTML("afterbegin", `<button class="secondary" data-open-carbonation-advisor="${batch.id}">${icon("Gauge", 17)} CO₂ padomdevējs</button>`);
  const measurementForm = app.querySelector("#measurement-form");
  const fields = measurementForm?.elements;
  if (measurementForm) {
    fields.measuredAt.value = rigaMinute();
    fields.measuredAt.defaultValue = fields.measuredAt.value;
    for (const name of ["gravity","ph","temperature","pressure","co2Vol"]) {
      fields[name].type="text";
      fields[name].inputMode="decimal";
    }
    const shortcuts=document.createElement("div");
    shortcuts.innerHTML='<button type="button" class="text-button">Tagad</button> <button type="button" class="text-button">Vakar</button> <output></output>';
    fields.measuredAt.after(shortcuts);
    const feedback=document.createElement("small");
    fields.gravity.after(feedback);
    const fix=document.createElement("button");
    fix.type="button";
    fix.className="text-button";
    fields.ph.after(fix);
    const help=()=>{
      shortcuts.querySelector("output").textContent=fields.measuredAt.value.replace("T"," ");
      const raw=fields.gravity.value.replace(",",".");
      feedback.textContent=/^[01]\.\d{3}$/.test(raw)?"Blīvums · "+Math.round(Number(raw)*1000):"";
      const ph=Number(fields.ph.value.replace(",","."));
      fix.hidden=!(ph>14 && ph<=140);
      fix.textContent="Izmantot pH "+(ph/10).toFixed(2).replace(".",",")+"?";
      fields.co2MeasurementMethod.value="Taprite 2701-BCT";
    };
    fix.onclick=()=>{
      fields.ph.value=String(Number(fields.ph.value.replace(",","."))/10);
      fields.ph.dispatchEvent(new Event("input",{bubbles:true}));
    };
    shortcuts.querySelectorAll("button").forEach((button,index)=>button.onclick=()=>{
      const now=rigaMinute();
      const day=new Date(now.slice(0,10)+"T12:00Z");
      day.setUTCDate(day.getUTCDate()-index);
      fields.measuredAt.value=rigaDateKey(day)+now.slice(10);
      fields.measuredAt.dispatchEvent(new Event("input",{bubbles:true}));
    });
    measurementForm.addEventListener("input",help);
    measurementForm.addEventListener("draft-loaded",help);
    measurementForm.addEventListener("reset",()=>queueMicrotask(help));
    help();
    for (const box of measurementForm.querySelectorAll('[name="actionTypes"]')) {
      if (batch.actions.some(a=>a.type===box.value)) {
        box.disabled=true;
        box.closest("label").append(" · jau izpildīts");
        continue;
      }
      const label=document.createElement("label");
      label.className="action-moment";
      label.textContent="Darbības laiks · tukšs = mērījuma laiks";
      const field=document.createElement("input");
      field.type="datetime-local";
      field.name="at_"+box.value;
      label.append(field);
      box.closest("label").after(label);
    }
    mountMeasurementDraft(measurementForm, { breweryId: brewery?.id, dataVersion: state.breweryDataVersion, operatorId: state.activeOperatorId, batchId: batch.id });
    showRejected(measurementForm, (a,id)=>actionDialog(a.type,id,a.performedAt))
      .catch(()=>alert("Atkopšanas žurnālu neizdevās nolasīt."));
    if (lastMeasurementNotice) {
      const notice = document.createElement("p");
      notice.className = "save-notice";
      notice.setAttribute("role", "status");
      notice.textContent = lastMeasurementNotice;
      measurementForm.before(notice);
      lastMeasurementNotice = "";
    }
  }
  if (measurementForm) {
    const contextPanel = document.createElement("aside");
    contextPanel.className = "previous-measurement";
    contextPanel.setAttribute("aria-label", "Iepriekšējais mērījums izvēlētajā laikā");
    measurementForm.before(contextPanel);
    const refreshContext = () => {
      const { previous, elapsedMs } = measurementContext(batch, fields.measuredAt.value);
      if (!previous) {
        contextPanel.innerHTML = "<strong>Šajā laikā iepriekšēju mērījumu nav</strong><p>Salīdzinājumam pieejamie dati netiks aizvietoti ar pieņēmumiem.</p>";
        return;
      }
      const measured = new Date(previous.measuredAt).toLocaleString("lv-LV", { timeZone: "Europe/Riga", hourCycle: "h23", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const values = [["Blīvums", previous.gravity, ""], ["pH", previous.ph, ""], ["Temperatūra", previous.temperature, " °C"], ["Spiediens", previous.pressure, " bar"]];
      const gap = formatMeasurementGap(elapsedMs);
      contextPanel.innerHTML = `<strong>Iepriekšējais mērījums · ${escapeHtml(measured)}</strong><small>Laika starpība: ${escapeHtml(gap || "nav aprēķināma")}</small><dl>${values.map(([label, value, unit]) => `<div><dt>${label}</dt><dd>${value == null ? "Nav mērīts" : `${escapeHtml(value)}${unit}`}</dd></div>`).join("")}</dl><small>Tikai atsauce — jaunā mērījuma lauki netiek aizpildīti. Atpakaļdatētam ierakstam rādīts mērījums, kas veikts pirms izvēlētā laika.</small>`;
    };
    fields.measuredAt.addEventListener("input", refreshContext);
    refreshContext();
  }
}

function exportBatchCsv(batchId) {
  const batch = state.batches.find((item) => item.id === batchId);
  if (!batch) return;
  const beer = state.beerTypes.find((item) => item.id === batch.beerTypeId);
  const rows = [
    ...(Array.isArray(batch.measurements) ? batch.measurements : []).map((item) => ({
      ieraksta_tips: "mērījums", veikšanas_laiks: item.measuredAt || "", ieraksta_laiks: item.createdAt || "",
      darbība: item.actionType ? ACTION_LABELS[item.actionType] || item.actionType : "",
      blīvums: item.gravity ?? "", pH: item.ph ?? "", temperatūra_C: item.temperature ?? "", spiediens_bar: item.pressure ?? "",
      CO2_vol_izmērīts: item.co2Vol ?? "", CO2_metode: item.co2MeasurementMethod ?? "", piezīme: item.note ?? "",
      operators: state.operators.find((operator) => operator.id === item.operatorId)?.name || "",
    })),
    ...(Array.isArray(batch.actions) ? batch.actions : []).map((item) => ({
      ieraksta_tips: "procesa darbība", veikšanas_laiks: item.performedAt || "", ieraksta_laiks: item.createdAt || "",
      darbība: ACTION_LABELS[item.type] || item.type || "", blīvums: item.gravity ?? "", pH: item.ph ?? "",
      temperatūra_C: item.temperature ?? "", spiediens_bar: item.pressure ?? "", piezīme: item.note ?? "",
      operators: state.operators.find((operator) => operator.id === item.operatorId)?.name || "",
    })),
  ].sort((a, b) => String(a.veikšanas_laiks).localeCompare(String(b.veikšanas_laiks)));
  downloadText(`brewtracker-${batch.batchNumber}-vesture.csv`, toCsv(rows), "text/csv");
  alert(`Sagatavots ${escapeHtml(beer?.name || "alus")} partijas #${escapeHtml(batch.batchNumber)} mērījumu un procesa darbību CSV.`);
}

function deleteBatchDialog(batchId) {
  const batch = state.batches.find((item) => item.id === batchId);
  const beer = state.beerTypes.find((item) => item.id === batch?.beerTypeId);
  if (!batch) return;
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog" class="dialog-card delete-dialog"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow danger-text">Atgriezeniska dzēšana</p><h2>Pārvietot partiju #${escapeHtml(batch.batchNumber)} uz miskasti?</h2><p>Partija “${escapeHtml(beer?.name || "Nezināms alus")}” pazudīs no darba skatiem un statistikas, bet to varēs atjaunot vēstures sadaļā.</p><div class="field"><label>Dzēšanas iemesls</label><input name="reason" required placeholder="Piemēram, testa partija vai kļūdaina ievade"></div><div class="dialog-actions"><button class="secondary" value="cancel">Atcelt</button><button class="danger-button solid" value="delete">${icon("Trash2", 17)} Pārvietot uz miskasti</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close", async () => { if (dialog.returnValue === "delete") { const reason = new FormData(dialog.querySelector("form")).get("reason")?.trim(); if (reason) await deleteBatch(batchId, reason); } dialog.remove(); });
}

async function deleteBatch(batchId, reason) {
  const batch = state.batches.find((item) => item.id === batchId);
  if (!batch) return;
  const expectedVersion = batch.version || 0;
  const accepted = await saveAndSync({ entity: "batch", operation: "delete", entityId: batchId, expectedVersion, reason });
  if (!accepted) return;
  state.deletedBatches ||= [];
  state.deletedBatches.unshift({ id: batch.id, batchNumber: batch.batchNumber, brewDate: batch.brewDate, beerName: state.beerTypes.find((beer) => beer.id === batch.beerTypeId)?.name || "Nezināms alus", version: expectedVersion + 1, deletedAt: new Date().toISOString(), deleteReason: reason, deletedByName: currentOperator()?.name });
  state.batches = state.batches.filter((item) => item.id !== batchId);
  state = await saveState(state);
  selectedBatchId = null; route = "dashboard"; render();
}

function packagingPanel(batch) {
  const runs = batch.packagingRuns || [];
  const required = requiredPackagingRuns(batch.volumeTons);
  const packaged = completedPackagingVolume(batch);
  const coolingDone = batch.actions.some((action) => action.type === ACTION_TYPES.COOL);
  const briteBusy = activePackagingRun();
  const canFilter = coolingDone && runs.length < required && !briteBusy && batch.status !== BATCH_STATUS.FINISHED;
  return `<section class="panel packaging-panel"><div class="panel-title"><div><h2>Filtrēšana un pildīšana</h2><p>${packaged} no ${batch.volumeTons} t sapildītas · tvertnē palikušas ${remainingInFermenter(batch)} t</p></div>${canFilter ? `<button class="primary" data-filter-to-brite>${icon("ArrowRightLeft")} Filtrēt uz Dzidru</button>` : ""}</div><div class="packaging-runs">${runs.length ? runs.map((run) => `<article class="packaging-run ${run.status}"><div><span>Cikls ${run.runNumber} no ${required}</span><strong>${run.volumeTons} t · ${run.status === "filtered" ? "Dzidrā" : "Sapildīts"}</strong><small>${formatDate(run.filteredAt)}${run.packagedAt ? ` → ${formatDate(run.packagedAt)}` : ""}</small><small class="volume-run-meta">${run.sourceDrawnLiters != null ? `Uz centrifūgu ${run.sourceDrawnLiters} l` : "Uz centrifūgu —"} · ${run.briteReceivedLiters != null ? `Dzidrā ${run.briteReceivedLiters} l` : "Dzidrā —"} · ${run.centrifugeLiters != null ? `centrifūga bruto ${run.centrifugeLiters} l` : "centrifūga —"}${run.packagedLiters != null ? ` · sapildīts ${run.packagedLiters} l` : ""}</small></div>${run.status === "filtered" ? `<button class="primary" data-finish-packaging="${run.id}">${icon("PackageCheck")} Sapildīts</button>` : icon("CircleCheckBig", 28)}</article>`).join("") : `<div class="empty-state compact"><p>${coolingDone ? (briteBusy ? "Dzidra pašlaik ir aizņemta ar citu partiju." : "Alus gatavs filtrēšanai uz Dzidru.") : "Pirms filtrēšanas pabeidz dzesēšanu uz 0 °C."}</p></div>`}</div></section>`;
}

function liters(value) { return value == null ? "—" : `${Math.round(value)} l`; }
function lossLedgerPanel(batch) {
  const ledger = calculateLossLedger(batch);
  return `<section class="panel loss-ledger"><div class="panel-title"><div><p class="eyebrow">Procesa uzskaite</p><h2>Apjomu žurnāls</h2></div><span>Tikai faktiskās robežas</span></div><p class="ledger-note">CF ir centrifūgas skaitītājs un ietver arī discharge/tīrīšanas šķidrumu. Dzidra ir faktiskā saņemtā alus apjoma robeža.</p><div class="ledger-grid ledger-grid-simple"><article><small>Partijas nominālais apjoms</small><strong>${liters(ledger.nominalLiters)}</strong><em>ievadīts</em></article><article><small>Vārkatla atlikums</small><strong>${liters(ledger.kettleResidueEstimateLiters)}</strong><em>aprēķins: 150 l pēc katriem 2 t</em></article><article><small>Tvertne → CF → Dzidra apjoms</small><strong>${liters(ledger.sourceLiters)} → ${liters(ledger.centrifugeGrossLiters)} → ${liters(ledger.briteLiters)}</strong><em>Tvertne · CF · Dzidra</em></article></div></section>`;
}

function predictionPanel(batch, stats) {
  const items = [ACTION_TYPES.SPUND, ...(batch.hasDryHop ? [ACTION_TYPES.DRY_HOP] : []), ...(batch.dryHop2Gravity != null ? [ACTION_TYPES.DRY_HOP_2] : []), ACTION_TYPES.COOL, ACTION_TYPES.FINISH];
  return `<section class="predictions">${items.map((type) => {
    const stat = stats[type];
    const completed = batch.actions.find((action) => action.type === type);
    const plannedDay = plannedActionDay(batch, type, stat);
    const detail = completed ? "Izpildīts" : plannedDay == null && stat ? "Vēstures datumi nav pietiekami uzticami prognozei" : stat ? `Vidēji ${stat.averageDays.toFixed(1)} dienās · ${stat.count} partijas` : "Prognoze parādīsies pēc pabeigtas partijas";
    return `<article><span>${ACTION_LABELS[type]}</span><strong>${completed ? formatDate(completed.performedAt) : plannedDay != null ? `ap ${formatDate(addDays(batch.brewDate, plannedDay))}` : "Vēl nav datu"}</strong><small>${detail}</small></article>`;
  }).join("")}</section>`;
}

function actionButton(batch, type) {
  const actions = batch.actions.filter((item) => item.type === type).sort((a,b)=>new Date(a.performedAt)-new Date(b.performedAt));
  const action = actions[0];
  const hint = action ? `${formatDate(action.performedAt)} · ${action.gravity ?? "—"}` : "Atzīmēt kā izpildītu";
  return `<button data-batch-action="${type}" class="process-action ${action ? "done" : ""}" ${action || batch.status === BATCH_STATUS.FINISHED ? "disabled" : ""}><span>${icon(action ? "CircleCheckBig" : "Circle", 22)}<span><strong>${ACTION_LABELS[type]}</strong><small>${hint}</small></span></span>${icon("ChevronRight")}</button>`;
}

function measurementActionLabels(batch,item) {
  const links = (state.workItems || []).filter(w=>w.linkedMeasurementId===item.id && w.linkedActionId);
  const actions=batch.actions.filter(a=>a.id===item.processActionId || links.some(w=>w.linkedActionId===a.id));
  return actions.map(a=>`<span class="action-tag">${ACTION_LABELS[a.type]} · ${rigaMinute(a.performedAt).replace("T"," ")}</span>`).join(" ") || ACTION_LABELS[item.actionType] || "—";
}

function rigaMinute(value=new Date()) {
  return rigaDateKey(value)+"T"+new Date(value).toLocaleTimeString("en-GB",{timeZone:"Europe/Riga",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
}
function parseMinute(value) {
  const iso=rigaLocalDateTimeToIso(value.slice(0,10),Number(value.slice(11,13)),Number(value.slice(14,16)));
  if (rigaMinute(iso)!==value) throw new Error("Pārbaudi Rīgas laiku.");
  return iso;
}

function measurementTable(batch) {
  if (!batch.measurements.length) return `<div class="empty-state">${icon("Gauge", 34)}<p>Vēl nav neviena mērījuma.</p></div>`;
  const rows=[...batch.measurements].reverse().map((item) => {
    const canEdit=batch.status!==BATCH_STATUS.FINISHED;
    const op=escapeHtml(state.operators.find(x=>x.id===item.operatorId)?.name||"—");
    const time=new Date(item.measuredAt).toLocaleString("lv-LV",{timeZone:"Europe/Riga",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const actions=canEdit?`<span class="measurement-row-actions"><button class="secondary icon-action" data-edit-measurement="${item.id}" aria-label="Labot mērījumu ${time}" title="Labot">${icon("Pencil",15)}</button><button class="delete-measurement icon-action" data-delete-measurement="${item.id}" aria-label="Dzēst mērījumu ${time}" title="Dzēst">${icon("X",15)}</button></span>`:"";
    return `<tr><td class="measurement-time"><strong>${time}</strong><small>${op}</small></td><td>${measurementActionLabels(batch,item)}</td><td><strong>${item.gravity??"—"}</strong></td><td>${item.ph??"—"}</td><td>${item.temperature==null?"—":`${item.temperature} °C`}</td><td>${item.pressure==null?"—":`${item.pressure} bar`}</td><td>${item.co2Vol==null?"—":`${item.co2Vol} vol`}</td><td>${anomalyDetails(item)}</td><td>${actions}</td></tr>`;
  }).join("");
  return `<div class="table-wrap measurement-history-table" role="region" aria-label="Mērījumu vēsture; tabulu var ritināt horizontāli"><table><thead><tr><th>Laiks · operators</th><th>Darbība</th><th>Blīvums</th><th>pH</th><th>Temperatūra</th><th>Spiediens</th><th>CO₂</th><th>Kvalitāte</th><th aria-label="Darbības"></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

const ANOMALY_LABELS = { gravity_increase: "Blīvums pieaudzis", ph_unusual: "Neparasts pH", temperature_jump: "Strauja temperatūras maiņa", pressure_high: "Spiediens tuvu 2 bar", duplicate: "Iespējams dublikāts", timestamp_old: "Atpakaļdatēts mērījums", timestamp_future: "Laiks ir nākotnē" };

function anomalyDetails(item) {
  if (!item.warningCodes?.length) return "—";
  const details = item.warningCodes.map((code) => `<li>${escapeHtml(ANOMALY_LABELS[code] || code)}</li>`).join("");
  const reason = item.anomalyReason ? `<p><strong>Pamatojums:</strong> ${escapeHtml(item.anomalyReason)}</p>` : "";
  const summary = anomalySummary(item);
  const confirmed = item.anomalyConfirmedAt ? `<p class="anomaly-confirmed">Saglabāšanu pēc brīdinājuma apstiprināja operators.</p>` : "";
  return `<details class="warning-details"><summary class="warning-badge ${summary?.tone || "warning"}" aria-label="${escapeHtml(summary?.label || "Brīdinājums")}: atvērt ${item.warningCodes.length} mērījuma detaļas">${icon("TriangleAlert", 14)} ${escapeHtml(summary?.label || "Brīdinājums")} · ${item.warningCodes.length}</summary><ul>${details}</ul>${confirmed}${reason}</details>`;
}

function validatedMeasurementDraft(data, measuredAt, actionType = null) {
  if (Number(data.ph) > 14 && Number(data.ph) <= 140) throw new Error(`pH ${data.ph} nav derīgs. Vai domāji ${(Number(data.ph) / 10).toFixed(1)}? Izlabo vērtību pirms saglabāšanas.`);
  return {
    measuredAt,
    gravity: validateGravity(data.gravity),
    ph: validatePh(data.ph),
    temperature: validateTemperature(data.temperature),
    pressure: validatePressure(data.pressure),
    co2Vol: validateCo2(data.co2Vol),
    co2MeasurementMethod: data.co2MeasurementMethod?.trim() || null,
    actionType,
  };
}

function confirmMeasurementWarnings(warnings, previous) {
  if (!warnings.length) return Promise.resolve({ confirmed: false, reason: null, confirmedAt: null });
  return new Promise((resolve) => {
    const critical = warnings.some((item) => item.severity === "critical");
    const dialog = document.createElement("dialog");
    dialog.innerHTML = `<form method="dialog" class="dialog-card anomaly-dialog"><button class="dialog-close" value="fix" formnovalidate>${icon("X")}</button><p class="eyebrow danger-text">Pārbaudi mērījumu</p><h2>Vērtības atšķiras no iepriekšējā ieraksta</h2>${previous ? `<p>Iepriekšējais mērījums: ${previous.gravity} · pH ${previous.ph} · ${previous.temperature} °C · ${previous.pressure ?? "—"} bar</p>` : ""}<ul class="anomaly-list">${warnings.map((item) => `<li class="${item.severity}">${icon(item.severity === "critical" ? "TriangleAlert" : "Info", 19)}<span>${escapeHtml(item.message)}</span></li>`).join("")}</ul>${critical ? `<div class="field"><label>Iemesls, kāpēc tomēr saglabāt</label><textarea name="reason" minlength="3" required placeholder="Piemēram, atkārtoti pārbaudīts ar otru mērierīci"></textarea></div>` : `<div class="field"><label>Piezīme par novirzi (neobligāta)</label><textarea name="reason" placeholder="Kas izskaidro atšķirību?"></textarea></div>`}<div class="dialog-actions"><button class="secondary" value="fix" formnovalidate>Labot</button><button class="primary" value="save">Tomēr saglabāt</button></div></form>`;
    document.body.append(dialog); dialog.showModal();
    dialog.addEventListener("close", () => {
      const reason = dialog.querySelector('[name="reason"]').value.trim();
      const save = dialog.returnValue === "save" && (!critical || reason.length >= 3);
      if (dialog.returnValue === "save" && critical && !save) alert("Kritiskai novirzei ieraksti īsu iemeslu.");
      dialog.remove();
      resolve(save ? { confirmed: true, reason: reason || null, confirmedAt: new Date().toISOString() } : null);
    });
  });
}

function confirmWork(group) {
  const labels=group.payload.actions.filter(a=>a.accept).map(a=>ACTION_LABELS[a.type]);
  return !labels.length || confirm("Pieņemt un atzīmēt kā izpildītus šos darbus kopā ar ierakstu?\n"+labels.join("\n"));
}

async function submitMeasurement(form) {
  if (measurementSubmitting) return;
  measurementSubmitting = true;
  form.inert = true;
  const submitButton = form.querySelector('button.primary');
  if (submitButton) submitButton.disabled = true;
  try {
    const operator=state.activeOperatorId;
    const batchId=selectedBatchId;
    const submitted=await flushMeasurementDraft(form);
    const formData = new FormData(form);
    const data = Object.fromEntries(formData);
    const actionTypes = [...new Set(formData.getAll("actionTypes"))]
      .filter((type) => [ACTION_TYPES.SPUND, ACTION_TYPES.DRY_HOP, ACTION_TYPES.DRY_HOP_2, ACTION_TYPES.COOL].includes(type));
    const batch = state.batches.find((item) => item.id === selectedBatchId);
    normalizeReading(data);
    const measuredAt = parseMinute(data.measuredAt);
    if (batch?.id!==batchId || operator!==state.activeOperatorId) return;
    const { previous, latest } = measurementContext(batch, measuredAt);
    const primaryType = actionTypes.at(-1) || null;
    const draft = validatedMeasurementDraft(data, measuredAt, primaryType);
    const warnings = detectMeasurementWarnings(draft, previous, batch.measurements, { latest });
    const override = await confirmMeasurementWarnings(warnings, previous);
    if (warnings.length && !override) return;
    if (operator!==state.activeOperatorId || selectedBatchId!==batchId || batch.id!==batchId || !form.isConnected)
      throw new Error("Partija vai operators mainījies. Atver ievadi vēlreiz.");
    const measurement = { id: crypto.randomUUID(), ...draft, createdAt: new Date().toISOString(), note: data.note.trim(), operatorId: operator,
      warningCodes: warnings.map(item=>item.code), warningDetails:warnings, anomalyConfirmedAt:override?.confirmedAt || null,
      anomalyReason:override?.reason || null, anomalyBaselineId:previous?.id || null };
    const entries=actionTypes.map(type=>({type,performedAt:data["at_"+type]?parseMinute(data["at_"+type]):measuredAt}));
    const group=prepareGroup(state,batch,measurement,entries);
    if (!confirmWork(group)) return;
    if (!await saveAndSync({...group,draftKey:form.dataset.draftKey,draft:submitted})) return;
    lastMeasurementNotice = state.pendingSync.some((event) => event.entityId === measurement.id || event.measurementId === measurement.id)
      ? "Mērījums saglabāts ierīcē, gaida nosūtīšanu. Neievadi to atkārtoti."
      : "Mērījums saglabāts serverī.";
    try { await clearSubmittedDraft(form.dataset.draftKey,submitted); }
    catch { lastMeasurementNotice += " Veco melnrakstu neizdevās notīrīt — neiesniedz to vēlreiz."; }
    render();
  } catch (error) {
    const errorNode = document.querySelector("#measurement-error");
    if (errorNode) errorNode.textContent = error.message;
  } finally {
    measurementSubmitting = false;
    form.inert = false;
    if (submitButton?.isConnected) submitButton.disabled = false;
  }
}

async function deleteMeasurementRecord(measurementId) {
  const batch = state.batches.find((item) => item.id === selectedBatchId);
  const measurement = batch?.measurements.find((item) => item.id === measurementId);
  if (!batch || !measurement) return;
  if (batch.status === BATCH_STATUS.FINISHED) { alert("Pabeigtas partijas mērījumu nevar dzēst no šīs sadaļas."); return; }
  if (!navigator.onLine) { alert("Mērījuma dzēšanai nepieciešams interneta savienojums."); return; }
  const linked=measurement.processActionId || state.workItems.some(w=>w.linkedMeasurementId===measurement.id && w.linkedActionId);
  if (!confirm(linked ? "Dzēst mērījumu no analīzes? Visas saistītās procesa darbības paliks vēsturē." : "Dzēst šo mērījumu? Tas vairs netiks izmantots analīzē.")) return;
  try {
    await deleteMeasurement(operatorSessionToken(), measurement.id, measurement.version, "Operators izdzēsa kļūdaini ievadītu mērījumu.");
    await refreshRemoteState();
    render();
  } catch (error) {
    alert(`Mērījumu neizdevās dzēst: ${friendlySyncError(error)}`);
  }
}

async function editMeasurementDialog(id) {
  const batch=state.batches.find(b=>b.id===selectedBatchId), item=batch?.measurements.find(m=>m.id===id);
  if(!batch||!item||batch.status===BATCH_STATUS.FINISHED||!navigator.onLine)return;
  const d=document.createElement('dialog');
  d.className='measurement-edit-dialog';
  d.innerHTML=`<form class="dialog-card measurement-edit-card"><button type="button" class="dialog-close" data-close-edit aria-label="Aizvērt labošanu">${icon("X")}</button><p class="eyebrow">Mērījuma korekcija</p><h2>Labot mērījumu</h2><p class="edit-dialog-hint">Mērījuma ID, darbību saites un sākotnējā operatora ieraksts paliks piesaistīti.</p><div class="measurement-edit-grid"><label class="field full">Mērījuma laiks Rīgā<input name="at" type="datetime-local" required value="${rigaMinute(item.measuredAt)}"></label><label class="field">Blīvums<input name="gravity" required value="${item.gravity??''}"></label><label class="field">pH<input name="ph" required value="${item.ph??''}"></label><label class="field">Temperatūra °C<input name="temperature" required value="${item.temperature??''}"></label><label class="field">Spiediens bar<input name="pressure" value="${item.pressure??''}"></label><label class="field">CO₂, vol<input name="co2" value="${item.co2Vol??''}"></label><label class="field">CO₂ mērīšanas metode<input name="method" value="Taprite 2701-BCT" readonly></label><label class="field full">Piezīme<input name="note" value="${escapeHtml(item.note||'')}"></label><label class="field full">Labojuma iemesls<input name="reason" required minlength="3" placeholder="Kas tika izlabots?"></label></div><p class="form-error" role="alert" aria-live="polite"></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-edit>Atcelt</button><button class="primary">Saglabāt labojumu</button></div></form>`;
  const f=d.querySelector('form');
  const close=()=>d.close();
  d.querySelectorAll('[data-close-edit],[data-cancel-edit]').forEach(button=>button.addEventListener('click',close));
  d.addEventListener('click',event=>{if(event.target===d)close();});
  d.addEventListener('cancel',event=>{event.preventDefault();close();});
  f.onsubmit=async e=>{e.preventDefault();const x=Object.fromEntries(new FormData(f));try{const updated={...item,measuredAt:parseMinute(x.at),gravity:validateGravity(x.gravity),ph:validatePh(x.ph),temperature:validateTemperature(x.temperature),pressure:validatePressure(x.pressure),co2Vol:validateCo2(x.co2),co2MeasurementMethod:x.method.trim()||null,note:x.note.trim()};if(updated.co2Vol!=null&&!updated.co2MeasurementMethod)throw Error('CO₂ mērījumam vajag metodi.');await editMeasurement(operatorSessionToken(),id,item.version,x.reason,updated);await refreshRemoteState();d.close();render()}catch(err){f.querySelector('[role="alert"]').textContent=friendlySyncError(err)}};
  document.body.append(d);d.showModal();d.onclose=()=>d.remove();
}
function actionDialog(type, proofId="", at=new Date()) {
  const batchId=selectedBatchId;
  const operator=state.activeOperatorId;
  const batch=state.batches.find(b=>b.id===batchId);
  const source=app.querySelector("#measurement-form");
  const dialog=document.createElement("dialog");
  const notice=type===ACTION_TYPES.COOL ? coolingActionNotice(carbonationCoolingPlan(batch,automaticCarbonationConfig(batch))) : "";
  dialog.innerHTML=`<form class="dialog-card"><p class="eyebrow">Procesa darbība</p><h2>${ACTION_LABELS[type]}</h2>${notice}
    <label class="field">Esošais mērījums<select name="proof" required>
    <option value="">Izvēlies mērījumu</option>
    ${sortMeasurements(batch.measurements).reverse().map(m=>`<option value="${m.id}">${rigaMinute(m.measuredAt).replace("T"," ")} · ${m.gravity} · pH ${m.ph} · ${m.temperature} °C</option>`).join("")}</select></label>
    <label class="field">Darbības laiks Rīgā<input type="datetime-local" name="moment" required value="${rigaMinute(at)}"></label>
    <p>Izvēlētais mērījums saglabās sākotnējo laiku. Jauns mērījums netiks pievienots.</p>
    <p role="alert"></p><button class="primary" ${batch.measurements.length?"":"disabled"}>Piesaistīt darbību</button>
    <button type="button" class="secondary">Ar jaunu mērījumu</button>
    <button type="button" class="text-button">Atcelt</button></form>`;
  const form=dialog.querySelector("form");
  form.elements.proof.value=proofId || sortMeasurements(batch.measurements).at(-1)?.id || "";
  dialog.querySelector(".text-button").onclick=()=>dialog.close();
  dialog.querySelector(".secondary").onclick=()=>{
    const check=[...source.querySelectorAll('[name="actionTypes"]')].find(el=>el.value===type);
    if (!check || check.disabled) return;
    dialog.close();
    check.checked=true;
    source.elements["at_"+type].value=form.elements.moment.value;
    check.dispatchEvent(new Event("change",{bubbles:true}));
    source.elements.gravity.focus();
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if (measurementSubmitting) return;
    measurementSubmitting=true;
    form.inert=true;
    try {
      if(operator!==state.activeOperatorId || batchId!==selectedBatchId || !source.isConnected) throw new Error("Atver partiju vēlreiz.");
      const live=state.batches.find(b=>b.id===batchId);
      const proof=live.measurements.find(m=>m.id===form.elements.proof.value);
      if(!proof) throw new Error("Izvēlies esošu mērījumu.");
      const performedAt=parseMinute(form.elements.moment.value);
      const group=prepareGroup(state,live,proof,[{type,performedAt}],true);
      if (!confirmWork(group)) return;
      if(await saveAndSync({...group,draftKey:source.dataset.draftKey})) {
        lastMeasurementNotice=state.pendingSync.some(e=>e.payload?.actions?.[0]?.id===group.payload.actions[0].id)
          ?"Darbība saglabāta ierīcē un gaida nosūtīšanu.":"Darbība piesaistīta esošajam mērījumam.";
        render();
      }
      dialog.close();
    } catch(error) {form.querySelector('[role="alert"]').textContent=error.message;}
    finally {measurementSubmitting=false;form.inert=false;}
  };
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

function filterToBriteDialog() {
  const batch = state.batches.find((item) => item.id === selectedBatchId);
  const latest = batch.measurements.at(-1);
  const remaining = remainingInFermenter(batch);
  const volume = Math.min(4, remaining);
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog" id="filter-form" class="dialog-card"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">Dzidra · Brite Tank</p><h2>Filtrēt uz Dzidru</h2><p>Bruto centrifūgas skaitītājs nav alus daudzums Dzidrā: tajā ieskaitās arī discharge un tīrīšanas šķidrums.</p><div class="measurement-form"><div class="field full"><label>Filtrēšanas datums un laiks</label><input name="filteredAt" type="datetime-local" value="${localDateTimeValue()}" required></div><div class="field"><label>Plānotā daļa no tvertnes, t</label><input name="volumeTons" type="number" min="0.1" max="4" step="0.1" value="${volume}" required></div><div class="field"><label>Uz centrifūgu aizlaists, l <small>(mērīts, neobligāts)</small></label><input name="sourceDrawnLiters" type="number" min="0" step="1" placeholder="Piem., ${Math.round(volume * 1000)}"></div><div class="field full"><small>Plānotā daļa ir ${Math.round(volume * 1000)} l; tā netiek saglabāta kā mērījums.</small></div><div class="field"><label>Dzidrā saņemts, l <small>(mērīts, neobligāts)</small></label><input name="briteReceivedLiters" type="number" min="0" step="1" placeholder="Piem., 3650"></div><div class="field"><label>Centrifūgas bruto skaitītājs, l <small>(nevis produkta apjoms)</small></label><input name="centrifugeLiters" type="number" min="0" step="1" placeholder="Neobligāts"></div><div class="field full"><label>Labojuma pamatojums <small>(vajadzīgs, ja daudzums pārsniedz pieejamo)</small></label><input name="volumeOverrideReason" placeholder="Piem., skaitītāja korekcija pēc pārbaudes"></div><div class="field"><label>Blīvums</label><input name="gravity" value="${latest?.gravity ?? ""}" required></div><div class="field"><label>pH</label><input name="ph" type="number" step="0.01" value="${latest?.ph ?? ""}" required></div><div class="field"><label>Temperatūra °C</label><input name="temperature" type="number" step="0.1" value="${latest?.temperature ?? ""}" required></div><div class="field"><label>Spiediens bar</label><input name="pressure" type="number" step="0.01" value="${latest?.pressure ?? ""}"></div><div class="form-error full" id="filter-error"></div><button class="primary full" value="default">Apstiprināt filtrēšanu</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close", async () => { if (dialog.returnValue === "default") await createPackagingRun(dialog.querySelector("form")); dialog.remove(); });
}

async function createPackagingRun(form) {
  try {
    const data = Object.fromEntries(new FormData(form));
    const batch = state.batches.find((item) => item.id === selectedBatchId);
    if (activePackagingRun()) throw new Error("Dzidra pašlaik ir aizņemta.");
    if (!vesselIsReady(13)) throw new Error("Dzidra ir netīra. Pirms filtrēšanas reģistrē S/A/D mazgāšanu.");
    const remaining = remainingInFermenter(batch);
    const volumeTons = Number(data.volumeTons);
    if (volumeTons <= 0 || volumeTons > 4 || volumeTons > remaining) throw new Error(`Atļauts filtrēt ne vairāk kā ${Math.min(4, remaining)} t.`);
    const sourceDrawnLiters = data.sourceDrawnLiters === "" ? null : Number(data.sourceDrawnLiters);
    const briteReceivedLiters = data.briteReceivedLiters === "" ? null : Number(data.briteReceivedLiters);
    if (sourceDrawnLiters != null && (!Number.isFinite(sourceDrawnLiters) || sourceDrawnLiters < 0)) throw new Error("Norādi korektu izmērīto daudzumu, kas aizlaists uz centrifūgu.");
    if (briteReceivedLiters != null && briteReceivedLiters < 0) throw new Error("Dzidrā saņemtajam daudzumam jābūt nullei vai lielākam.");
    const run = { id: crypto.randomUUID(), version: 0, clientId: crypto.randomUUID(), runNumber: (batch.packagingRuns || []).length + 1, volumeTons, sourceDrawnLiters, centrifugeLiters: data.centrifugeLiters === "" ? null : Number(data.centrifugeLiters), briteReceivedLiters, packagedLiters: null, volumeOverrideReason: data.volumeOverrideReason.trim() || null, status: "filtered", filteredAt: new Date(data.filteredAt).toISOString(), packagedAt: null, gravity: validateGravity(data.gravity), ph: validatePh(data.ph), temperature: validateTemperature(data.temperature), pressure: validatePressure(data.pressure), co2Vol: null, operatorId: currentOperator().id };
    batch.packagingRuns ||= []; batch.packagingRuns.push(run);
    if (!await saveAndSync({ entity: "packagingRun", operation: "create", entityId: run.id })) return;
    if (navigator.onLine && isSupabaseConfigured) await reloadRemotePreservingQueue(operatorSessionToken());
    render();
  } catch (error) { alert(error.message); }
}

function finishPackagingDialog(runId) {
  const batch = state.batches.find((item) => item.id === selectedBatchId);
  const run = batch.packagingRuns.find((item) => item.id === runId);
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog" class="dialog-card"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">Pildīšana · cikls ${run.runNumber}</p><h2>Apstiprināt pildīšanu</h2><p>Pēc apstiprināšanas Dzidra būs netīra un jāizmazgā pirms nākamās filtrēšanas.</p><div class="measurement-form"><div class="field full"><label>Pildīšanas datums un laiks</label><input name="packagedAt" type="datetime-local" value="${localDateTimeValue()}" required></div><div class="field"><label>Reāli sapildīts, l <small>(neobligāts)</small></label><input name="packagedLiters" type="number" min="0" step="1" placeholder="Piem., 3550"></div><div class="field"><label>Labojuma pamatojums <small>(ja apjoms pārsniedz Dzidru)</small></label><input name="volumeOverrideReason" value="${escapeHtml(run.volumeOverrideReason || "")}" placeholder="Neobligāts"></div><div class="field"><label>Gala blīvums</label><input name="gravity" value="${run.gravity}" required></div><div class="field"><label>pH</label><input name="ph" type="number" step="0.01" value="${run.ph}" required></div><div class="field"><label>Temperatūra °C</label><input name="temperature" type="number" step="0.1" value="${run.temperature}" required></div><div class="field"><label>CO₂, vol</label><input name="co2Vol" type="number" min="0" max="5" step="0.1" value="${batch.co2Target}" required></div><button class="primary full" value="default">Sapildīts</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close", async () => { if (dialog.returnValue === "default") await finishPackagingRun(runId, dialog.querySelector("form")); dialog.remove(); });
}

async function finishPackagingRun(runId, form) {
  try {
    const data = Object.fromEntries(new FormData(form));
    const batch = state.batches.find((item) => item.id === selectedBatchId);
    const run = batch.packagingRuns.find((item) => item.id === runId);
    const packagedLiters = data.packagedLiters === "" ? null : Number(data.packagedLiters);
    if (packagedLiters != null && (!Number.isFinite(packagedLiters) || packagedLiters < 0)) throw new Error("Sapildītajam daudzumam jābūt nullei vai lielākam.");
    Object.assign(run, { status: "packaged", packagedAt: new Date(data.packagedAt).toISOString(), packagedLiters, volumeOverrideReason: data.volumeOverrideReason.trim() || run.volumeOverrideReason || null, gravity: validateGravity(data.gravity), ph: validatePh(data.ph), temperature: validateTemperature(data.temperature), pressure: null, co2Vol: Number(data.co2Vol), operatorId: currentOperator().id });
    if (packagingCyclesComplete(batch)) {
      batch.status = BATCH_STATUS.FINISHED;
      batch.finishedAt = run.packagedAt;
      batch.actions = batch.actions.filter((item) => item.type !== ACTION_TYPES.FINISH);
      batch.actions.push({ id: crypto.randomUUID(), version: 0, type: ACTION_TYPES.FINISH, performedAt: run.packagedAt, gravity: run.gravity, ph: run.ph, temperature: run.temperature, pressure: run.pressure, operatorId: run.operatorId });
    }
    if (batch.status === BATCH_STATUS.FINISHED) {
      const finishAction = batch.actions.find((item) => item.type === ACTION_TYPES.FINISH);
      const workItem=acceptedWorkItem(batch.id,"package");
      if (!await saveAndSync({ entity: "packagingCompletion", operation: "apply", batchId: batch.id, packagingRunId: run.id, actionId: finishAction.id, workItemId:workItem.id, workItemVersion:workItem.version })) return;
    } else {
      const workItem=acceptedWorkItem(batch.id,"package");
      if (!await saveAndSync({ entity: "packagingRun", operation: "update", entityId: run.id, workItemId:workItem.id, workItemVersion:workItem.version })) return;
    }
    if (navigator.onLine && isSupabaseConfigured) await reloadRemotePreservingQueue(operatorSessionToken());
    render();
  } catch (error) { alert(error.message); }
}

function vesselCleaningDialog(number) {
  const vessel = vesselRecord(number);
  if (!vessel) { alert("Tvertnes dati nav ielādēti."); return; }
  if (vesselIsOccupied(number)) { alert("Aizņemtai tvertnei tīrības statusu mainīt nevar."); return; }
  if (!navigator.onLine || !isSupabaseConfigured) { alert("Tvertnes tīrības maiņai vajadzīgs interneta savienojums."); return; }
  if (vesselIsReady(number)) {
    const dialog = document.createElement("dialog");
    dialog.innerHTML = `<form method="dialog" class="dialog-card"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">Tvertne ${number === 13 ? "Dzidra" : number}</p><h2>Atzīmēt kā netīru?</h2><p>Jaunu alu šajā tvertnē nevarēs ievadīt, līdz būs reģistrēta mazgāšana.</p><div class="field"><label>Piezīme <small>(neobligāta)</small></label><input name="note" placeholder="Kāpēc statuss mainīts"></div><div class="form-error"></div><div class="dialog-actions"><button class="secondary" value="cancel">Atcelt</button><button class="danger-button solid" type="button" data-mark-dirty>Brīva · netīra</button></div></form>`;
    document.body.append(dialog); dialog.showModal();
    dialog.querySelector("[data-mark-dirty]").addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      const saved = await markVesselDirty(number, dialog.querySelector("[name=note]").value, dialog.querySelector(".form-error"));
      event.currentTarget.disabled = false;
      if (saved) dialog.close("saved");
    });
    dialog.addEventListener("close", () => dialog.remove());
    return;
  }
  const acidRequired = Number(vessel.consecutiveAcidSkips || 0) >= 2;
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog" class="dialog-card cleaning-dialog"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">Tvertne ${number === 13 ? "Dzidra" : number}</p><h2>Reģistrēt mazgāšanu</h2><p>${acidRequired ? "Divas mazgāšanas bijušas bez akmensskābes — šoreiz obligāti S, A un D." : "Gatavībai obligāti vajag sārmu un dezinfekciju."}</p><div class="chemical-options"><label><input type="checkbox" name="alkali" checked> <strong>S</strong> Sārms</label><label><input type="checkbox" name="acid" ${acidRequired ? "checked disabled" : ""}> <strong>A</strong> Akmensskābe</label><label><input type="checkbox" name="disinfectant" checked> <strong>D</strong> Dezinfekcija</label></div>${acidRequired ? `<input type="hidden" name="acid" value="on">` : ""}<div class="field"><label>Mazgāšanas programma <small>(neobligāta)</small></label><input name="program" placeholder="Piem., pilnā CIP"></div><div class="field"><label>Piezīme / problēmas <small>(neobligāta)</small></label><textarea name="note" rows="3"></textarea></div><div class="form-error" id="cleaning-error"></div><div class="dialog-actions"><button class="secondary" value="cancel">Atcelt</button><button class="primary" type="button" data-save-cleaning>Saglabāt · brīva tīra</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.querySelector("[data-save-cleaning]").addEventListener("click", async (event) => {
    const form = dialog.querySelector("form"); const data = new FormData(form); const errorNode = dialog.querySelector("#cleaning-error");
    if (data.get("alkali") !== "on" || data.get("disinfectant") !== "on" || (acidRequired && data.get("acid") !== "on")) {
      errorNode.textContent = acidRequired ? "Šajā mazgāšanā obligāti atzīmē S, A un D." : "Gatavībai obligāti atzīmē S un D.";
      return;
    }
    event.currentTarget.disabled = true;
    const saved = await completeVesselCleaning(number, form, errorNode);
    event.currentTarget.disabled = false;
    if (saved) dialog.close("saved");
  });
  dialog.addEventListener("close", () => dialog.remove());
}

async function completeVesselCleaning(number, form, errorNode) {
  try {
    const vessel = vesselRecord(number); const data = new FormData(form);
    const { error } = await supabase.rpc("complete_vessel_cleaning", {
      session_token: operatorSessionToken(), target_fermenter_id: vessel.id, expected_version: vessel.cleaningVersion,
      used_alkali: data.get("alkali") === "on", used_acid: data.get("acid") === "on",
      used_disinfectant: data.get("disinfectant") === "on", cleaning_program: data.get("program") || null,
      cleaning_note: data.get("note") || null,
    });
    if (error) throw error;
    await reloadRemotePreservingQueue(operatorSessionToken()); render();
    return true;
  } catch (error) {
    errorNode.textContent = `Mazgāšanu nevarēja saglabāt: ${friendlySyncError(error)}`;
    return false;
  }
}

async function markVesselDirty(number, note, errorNode) {
  try {
    const vessel = vesselRecord(number);
    const { error } = await supabase.rpc("mark_vessel_dirty", { session_token: operatorSessionToken(), target_fermenter_id: vessel.id, expected_version: vessel.cleaningVersion, dirty_note: note || null });
    if (error) throw error;
    await reloadRemotePreservingQueue(operatorSessionToken()); render();
    return true;
  } catch (error) {
    errorNode.textContent = `Tvertnes statusu nevarēja mainīt: ${friendlySyncError(error)}`;
    return false;
  }
}

function tasksPage() {
  const timeline = (state.workItems || []).filter((item) => item.type !== "filter" && !["completed", "skipped"].includes(item.status)).map((item) => ({
    ...item, date: rigaDateKey(item.dueAt), tone: workUrgency(item), batch:state.batches.find((batch)=>batch.id===item.batchId), beerName:state.beerTypes.find((beer)=>beer.id===state.batches.find((batch)=>batch.id===item.batchId)?.beerTypeId)?.name||"Alus",
  })).sort((a,b) => a.dueAt.localeCompare(b.dueAt));
  const horizon = addDays(today(), 3);
  const upcoming = timeline.filter((task) => task.date <= horizon);
  const later = timeline.filter((task) => task.date > horizon);
  const completedToday=(state.workItems||[]).filter((item)=>item.status==="completed" && item.completedAt && rigaDateKey(item.completedAt)===today());
  shell(`<main><section class="page-heading"><div><p class="eyebrow">Procesa kalendārs</p><h1>Darbu plāns</h1><p>Steidzamība rāda termiņu; statusa atzīme rāda, vai darbs ir pieņemts.</p></div></section><section class="planning-summary"><article class="summary-overdue"><strong>${timeline.filter((task) => task.tone === "overdue").length}</strong><span>kavēti</span></article><article class="summary-today"><strong>${timeline.filter((task) => task.date === today()).length}</strong><span>šodien</span></article><article><strong>${upcoming.filter((task) => task.date > today()).length}</strong><span>nākamajās 3 dienās</span></article><article class="summary-accepted"><strong>${timeline.filter((task) => task.status === "accepted").length}</strong><span>pieņemti, jāizpilda</span></article></section><section class="timeline-panel"><div class="panel-title"><div><h2>Šodiena un nākamās trīs dienas</h2><p>Piektdien pārbaudi šo sarakstu pirms došanās prom.</p></div></div>${renderTimeline(upcoming, "Tuvākajās dienās darbu nav.")}</section><section class="timeline-panel later-timeline"><div class="panel-title"><div><h2>Vēlākie darbi</h2><p>Hronoloģiska prognoze visām aktīvajām partijām.</p></div></div>${renderTimeline(later, "Vēlāku darbu prognozei vēl nepietiek vēsturisko datu.")}</section>${completedToday.length?`<section class="timeline-panel completed-work"><div class="panel-title"><h2>Šodien izpildīts</h2><span>${completedToday.length}</span></div>${completedToday.map((item)=>{const accepted=state.operators.find((operator)=>operator.id===item.acceptedBy)?.name||"—";const completed=state.operators.find((operator)=>operator.id===item.completedBy)?.name||"—";return `<div class="completed-work-row">${icon("CircleCheckBig",20)}<span><strong>${escapeHtml(item.label)}</strong><small>Pieņēma: ${escapeHtml(accepted)} ${item.acceptedAt?new Date(item.acceptedAt).toLocaleTimeString("lv-LV",{hour:"2-digit",minute:"2-digit"}):""} · Izpildīja: ${escapeHtml(completed)} ${new Date(item.completedAt).toLocaleTimeString("lv-LV",{hour:"2-digit",minute:"2-digit"})}</small></span></div>`;}).join("")}</section>`:""}</main>`, "Darbu plāns");
}

function workUrgency(item) {
  const date = rigaDateKey(item.dueAt);
  if (date < today()) return "overdue";
  if (date === today()) return "today";
  return date <= addDays(today(),3) ? "info" : "planned";
}

function renderTimeline(items, emptyMessage) {
  if (!items.length) return `<div class="empty-state compact">${icon("CalendarCheck", 32)}<p>${emptyMessage}</p></div>`;
  const groups = items.reduce((result, item) => {
    (result[item.date] ||= []).push(item);
    return result;
  }, {});
  return `<div class="work-timeline">${Object.entries(groups).map(([date, tasks]) => `<section class="timeline-day"><div class="timeline-date"><strong>${date === today() ? "Šodien" : new Intl.DateTimeFormat("lv-LV", { weekday: "long", day: "2-digit", month: "2-digit" }).format(new Date(`${date}T12:00:00`))}</strong><small>${formatDate(date)}</small></div><div class="timeline-items">${tasks.map((task) => timelineTask(task)).join("")}</div></section>`).join("")}</div>`;
}

function timelineTask(task) {
  const batch = state.batches.find((item) => item.id === task.batchId);
  const beer = batch && state.beerTypes.find((item) => item.id === batch.beerTypeId);
  const operatorName = state.operators.find((operator) => operator.id === task.acceptedBy)?.name || "";
  const status = workItemState(task, operatorName);
  const backup=task.type === "backup";
  return `<button class="timeline-task ${task.tone}" data-open-work-item="${task.id}"><span class="tank-number">${backup ? icon("Download",18) : batch?.fermenterNumber || "?"}</span><span class="timeline-task-content"><strong>${escapeHtml(task.label)}</strong><small>${backup ? "Datu drošība" : `${escapeHtml(beer?.name || "Nezināms alus")} · #${escapeHtml(batch?.batchNumber || "—")}`}</small><span class="work-state-badge ${status.tone}">${escapeHtml(status.label)}</span></span><span class="urgency-badge ${task.tone}">${task.tone === "overdue" ? "Kavēts" : task.tone === "today" ? "Šodien" : task.tone === "info" ? "Drīzumā" : "Plānots"}</span>${icon("ChevronRight")}</button>`;
}

function workItemDialog(workItemId) {
  const item = (state.workItems || []).find((candidate) => candidate.id === workItemId);
  if (!item) return;
  const batch = state.batches.find((candidate) => candidate.id === item.batchId);
  const beer = state.beerTypes.find((candidate) => candidate.id === batch?.beerTypeId);
  const acceptedName = state.operators.find((operator) => operator.id === item.acceptedBy)?.name;
  const status = workItemState(item, acceptedName || "");
  const events = (state.workItemEvents || []).filter((entry) => entry.workItemId === item.id).slice(-6).reverse();
  const dialog = document.createElement("dialog");
  const isBackup=item.type === "backup";
  dialog.innerHTML = `<div class="dialog-card work-dialog"><button class="dialog-close" data-close-work>${icon("X")}</button><p class="eyebrow">${workUrgency(item) === "overdue" ? "Kavēts darbs" : isBackup ? "Datu drošība" : "Procesa darbs"}</p><h2>${escapeHtml(item.label)}</h2><p>${isBackup ? "Lejupielādē pilno JSON kopiju un glabā to drošā vietā." : `${escapeHtml(beer?.name || "Alus")} · ${batch ? `Tvertne ${batch.fermenterNumber} · #${escapeHtml(batch.batchNumber)}` : ""}`}</p><div class="work-meta"><span>Termiņš <strong>${formatDate(item.dueAt)}</strong></span><span>Statuss <strong>${escapeHtml(status.label)}</strong></span></div><div class="dialog-actions work-actions">${item.status !== "accepted" ? `<button class="primary" data-work-transition="accept">${icon("CheckCheck",17)} Pieņemt</button>` : isBackup ? `<button class="primary" data-work-export-backup="${escapeHtml(item.id)}">${icon("Download",17)} Lejupielādēt un pabeigt</button>` : `<button class="primary" data-work-open-batch>${icon("CircleCheck",17)} Izpildīt un apstiprināt</button>`}<button class="secondary" data-work-transition="postpone">Atlikt</button><button class="text-button" data-work-transition="skip">Izlaist</button><button class="danger-button" data-work-dismiss>${icon("Trash2",16)} Dzēst paziņojumu</button></div>${events.length ? `<div class="work-event-list"><h3>Vēsture</h3>${events.map((entry) => `<small>${formatDate(entry.createdAt)} · ${escapeHtml(workEventLabel(entry.type))}${entry.reason ? ` · ${escapeHtml(entry.reason)}` : ""}</small>`).join("")}</div>` : ""}</div>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close",()=>dialog.remove());
  dialog.addEventListener("click",async(event)=>{
    if(event.target===dialog || event.target.closest("[data-close-work]")){dialog.close();return;}
    if(event.target.closest("[data-work-export-backup]")){ await createAndDownloadBackup("json",item); dialog.close(); return; }
    if(event.target.closest("[data-work-open-batch]")){selectedBatchId=item.batchId;route="batch";dialog.close();render();return;}
    if(event.target.closest("[data-work-dismiss]")){
      if(!confirm("Dzēst šo paziņojumu no darbu saraksta? Darbs paliks auditā kā izlaists.")) return;
      try { await transitionWorkItem(item,"skip",{reason:"Operators manuāli izdzēsa paziņojumu."}); dialog.close(); render(); }
      catch(error){alert(`Paziņojumu neizdevās dzēst: ${friendlySyncError(error)}`);}
      return;
    }
    const button=event.target.closest("[data-work-transition]");
    if(!button)return;
    const transition=button.dataset.workTransition;
    let reason=null,newDueAt=null;
    if(["postpone","skip"].includes(transition)){
      const result=await workReasonDialog(transition);
      if(!result)return;
      ({reason,newDueAt}=result);
    }
    try { await transitionWorkItem(item,transition,{reason,newDueAt}); dialog.close(); render(); }
    catch(error){alert(`Darbu neizdevās mainīt: ${friendlySyncError(error)}`);}
  });
}

function workEventLabel(type) {
  return ({created:"Izveidots",accepted:"Pieņemts",completed:"Izpildīts",postponed:"Atlikts",skipped:"Izlaists",reopened:"Atvērts no jauna"})[type] || type;
}

function workReasonDialog(transition) {
  return new Promise((resolve) => {
    const postpone=transition==="postpone";
    const dialog=document.createElement("dialog");
    dialog.innerHTML=`<form method="dialog" class="dialog-card work-reason-dialog"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">${postpone?"Atlikt darbu":"Izlaist darbu"}</p><h2>${postpone?"Norādi jauno termiņu":"Paskaidro iemeslu"}</h2><div class="measurement-form"><div class="field full"><label>Iemesls</label><textarea name="reason" rows="3" required></textarea></div>${postpone?`<div class="field full"><label>Jaunais datums un laiks</label><input name="dueAt" type="datetime-local" value="${addDays(today(),1)}T07:00" required></div>`:""}<div class="form-error full" data-work-reason-error></div><button class="primary full" value="default">${postpone?"Atlikt":"Izlaist"}</button></div></form>`;
    document.body.append(dialog);dialog.showModal();
    dialog.addEventListener("close",()=>{
      if(dialog.returnValue!=="default"){dialog.remove();resolve(null);return;}
      const data=Object.fromEntries(new FormData(dialog.querySelector("form")));
      const reason=data.reason?.trim();
      if(!reason){dialog.querySelector("[data-work-reason-error]").textContent="Iemesls ir obligāts.";dialog.showModal();return;}
      const newDueAt=postpone?rigaLocalDateTimeToIso(data.dueAt.slice(0,10),Number(data.dueAt.slice(11,13)),Number(data.dueAt.slice(14,16))):null;
      dialog.remove();resolve({reason,newDueAt});
    });
  });
}

async function transitionWorkItem(item, transition, { reason=null, newDueAt=null, measurementId=null, actionId=null }={}) {
  if(!navigator.onLine) throw new Error("Darba pieņemšanai vai statusa maiņai nepieciešams internets, lai divi operatori to nepaņemtu reizē.");
  const change=async (candidate)=>supabase.rpc("transition_work_item",{session_token:operatorSessionToken(),target_work_item_id:candidate.id,transition,expected_version:candidate.version,reason,new_due_at:newDueAt,measurement_id:measurementId,action_id:actionId});
  let { error }=await change(item);
  if(error?.message?.includes("VERSION_CONFLICT")) {
    // Work items may be regenerated in another browser between opening this
    // dialog and pressing Accept. Refresh once and retry only if the current
    // server state still permits the requested transition.
    await refreshRemoteState();
    const fresh=(state.workItems || []).find((candidate)=>candidate.id===item.id);
    if(fresh && ((transition === "accept" && ["todo","postponed"].includes(fresh.status)) || (transition !== "accept" && fresh.status === "accepted"))) {
      ({ error }=await change(fresh));
    } else if (fresh?.status === "accepted" && fresh.acceptedBy === state.activeOperatorId) {
      error = null;
    } else if (fresh?.status === "accepted") {
      throw new Error("Šo darbu jau pieņēma cits operators.");
    } else if (fresh?.status === "completed" || fresh?.status === "skipped") {
      throw new Error("Šis darbs jau ir noslēgts.");
    }
  }
  if(error)throw error;
  await refreshRemoteState();
}

function acceptedWorkItem(batchId,type){
  const item=(state.workItems || []).find((candidate)=>candidate.batchId===batchId && candidate.type===type && candidate.status==="accepted");
  if(!item)throw new Error("Darbs vispirms jāpieņem.");
  return item;
}

async function ensureAcceptedWork(batchId, type) {
  const open=(state.workItems || []).find((candidate)=>candidate.batchId===batchId && candidate.type===type && !["completed","skipped"].includes(candidate.status));
  if(!open){alert("Šim procesam nav izveidots darba ieraksts. Atjauno Darbu sadaļu un mēģini vēlreiz.");return false;}
  if(open.status==="accepted")return true;
  if(!navigator.onLine){alert("Pirms izpildes darbs ir jāpieņem tiešsaistē.");return false;}
  if(!confirm(`Pirms izpildes pieņemt darbu “${open.label}”?`))return false;
  try{await transitionWorkItem(open,"accept");return true;}
  catch(error){alert(`Darbu neizdevās pieņemt: ${friendlySyncError(error)}`);return false;}
}

function chartSvg(seriesList, average, metric, { batch = null, history = [], references = [] } = {}) {
  const all = [...seriesList.flatMap((series) => series.points), ...average].filter((point) => point?.value != null);
  if (!all.length) return `<div class="analysis-no-data">Nav ${escapeHtml(ANALYSIS_METRICS[metric].label)} mērījumu.</div>`;
  const band = average.filter((point) => point.count >= 5 && point.lower != null);
  const validReferences = references.filter((reference) => Number.isFinite(reference.value));
  const min = Math.min(...all.map((point) => point.value), ...band.map((point) => point.lower), ...validReferences.map((reference) => reference.value));
  const max = Math.max(...all.map((point) => point.value), ...band.map((point) => point.upper), ...validReferences.map((reference) => reference.value));
  const showPhases = ["gravity", "ph"].includes(metric);
  const phases = showPhases ? [
    ...recordedPhaseMarkers(batch).filter((phase) => ["spund", "dry_hop", "dry_hop_2", "cool"].includes(phase.type)),
    ...averageRecordedPhaseMarkers(history, ["spund", "dry_hop", "dry_hop_2", "cool"], 2),
  ] : [];
  const chartDay = (point) => Number.isFinite(point?.chartDay) ? point.chartDay : point.day;
  const maxDay = Math.max(1, ...all.map(chartDay), ...phases.map(chartDay));
  const y = (value) => 100 - ((value - min) / Math.max(0.0001, max - min)) * 88 - 6;
  const line = (points) => points.map((point, index) => `${index ? "L" : "M"}${(chartDay(point) / maxDay) * 100} ${y(point.value)}`).join(" ");
  const bandPath = band.length > 1 ? `${line(band.map((point) => ({ ...point, value: point.upper })))} ${[...band].reverse().map((point) => `L${(chartDay(point) / maxDay) * 100} ${y(point.lower)}`).join(" ")} Z` : "";
  const precision = metric === "gravity" ? 0 : 2;
  const currentSeries = seriesList.find((series) => series.isCurrent) || seriesList.at(-1);
  const currentPoint = currentSeries?.points.at(-1);
  const averageDay = showPhases ? averageLatestMeasurementDay(history, metric, 2) : null;
  const dayMarkers = [
    ...(currentPoint ? [{ chartDay: chartDay(currentPoint), label: `${Math.floor(chartDay(currentPoint))}. d.`, className: "current-day" }] : []),
    ...(averageDay ? [{ chartDay: averageDay.chartDay, label: `Vid. ${Math.floor(averageDay.chartDay)}. d.`, className: "average-day" }] : []),
  ];
  const observedPoints = seriesList.map((series) => series.points.map((point) => {
    const baseline = average.find((item) => item.day === point.day)?.value;
    const delta = baseline == null ? null : point.value - baseline;
    const comparison = delta == null ? "" : ` · vidējais ${baseline.toFixed(precision)} · starpība ${delta > 0 ? "+" : ""}${delta.toFixed(precision)}`;
    const label = `${formatChartPointLabel(series.batchNumber, point, ANALYSIS_METRICS[metric], precision)}${comparison}`;
    const target = validReferences.find((reference) => reference.className === "target")?.value;
    const overTarget = metric === "co2Vol" && target != null && point.value > target;
    return `<button type="button" class="chart-point current${overTarget ? " over-target" : ""}" style="left:${(chartDay(point) / maxDay) * 100}%;top:${y(point.value)}%" data-chart-day="${point.day}" data-chart-point="${escapeHtml(label)}" aria-label="${escapeHtml(`${label}${overTarget ? " · virs CO₂ mērķa" : ""}`)}"></button>`;
  }).join("")).join("");
  const phasesMarkup = phases.map((phase) => `<span class="chart-phase-marker ${phase.isAverage ? "average" : "recorded"}" style="left:${(chartDay(phase) / maxDay) * 100}%" title="${escapeHtml(`${phase.label} · ${phase.day}. fermentācijas dienā${phase.count ? ` · ${phase.count} pabeigtas partijas` : ""}`)}"></span>`).join("");
  const dayMarkersMarkup = dayMarkers.map((marker) => `<span class="chart-day-marker ${marker.className}" style="left:${(marker.chartDay / maxDay) * 100}%"><b>${escapeHtml(marker.label)}</b></span>`).join("");
  const referencesMarkup = validReferences.map((reference) => `<path class="chart-reference-line ${escapeHtml(reference.className || "target")}" d="M0 ${y(reference.value)}H100"><title>${escapeHtml(reference.label)}</title></path>`).join("");
  const referenceLegend = validReferences.length ? `<div class="chart-reference-legend">${validReferences.map((reference) => `<span class="${escapeHtml(reference.className || "target")}">${escapeHtml(reference.label)}</span>`).join("")}</div>` : "";
  const ticks = chartDayTicks(maxDay).map((day,index,items) => `<span class="chart-x-tick ${index===0?"first":index===items.length-1?"last":""}" style="left:${(day/maxDay)*100}%">${day}</span>`).join("");
  const middle = (min + max) / 2;
  const yFormat = (value) => value.toFixed(metric === "gravity" ? 0 : 1);
  const phaseSummary = phases.length ? `<p class="chart-phase-summary">Procesa atzīmes: ${phases.map((phase) => `<span class="${phase.isAverage ? "average" : "recorded"}">${escapeHtml(phase.label)} · ${phase.day}. d.</span>`).join("")}</p>` : "";
  return `<div class="analysis-chart" role="group" aria-label="${escapeHtml(ANALYSIS_METRICS[metric].label)} pēc fermentācijas dienas"><div class="chart-y-axis" aria-hidden="true"><span>${yFormat(max)}</span><span>${yFormat(middle)}</span><span>${yFormat(min)}</span></div><div class="chart-plot" data-chart-max-day="${maxDay}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="chart-grid-lines" d="M0 6H100 M0 50H100 M0 94H100"/>${bandPath ? `<path class="control-band" d="${bandPath}"/>` : ""}${referencesMarkup}${seriesList.map((series) => splitSeriesAtGaps(series.points).map((segment) => `<path class="batch-line current" d="${line(segment)}"/>`).join("")).join("")}${splitSeriesAtGaps(average).filter((segment) => segment.length > 1).map((segment) => `<path class="average-line" d="${line(segment)}"/>`).join("")}</svg>${dayMarkersMarkup}${phasesMarkup}${observedPoints}</div><div class="chart-axis" aria-label="Fermentācijas dienas">${ticks}</div></div><p class="chart-axis-title">Fermentācijas diena</p>${referenceLegend}${phaseSummary}<p class="chart-readout" aria-live="polite">Pieskaries punktam vai fokusē to, lai redzētu partiju, datumu un mērījumu.</p>`;
}

function metricCard(metric, visibleBatches, historyBatches) {
  const latest = visibleBatches.at(-1);
  const lines = visibleBatches.map((batch) => ({ batchId:batch.id, batchNumber: batch.batchNumber, batch, isCurrent:batch.id === latest?.id, points: seriesForBatch(batch, metric) }));
  const average = averageCurve(historyBatches, metric);
  const sampleCount = historyBatches.filter((batch) => seriesForBatch(batch, metric).length > 0).length;
  const enoughBand = average.some((point) => point.count >= 5 && point.sd != null);
  const current = seriesForBatch(latest, metric).at(-1);
  const physicalNote = metric === "pressure" ? " Spiediens un temperatūra ir faktiskie fizikālie mērījumi, nevis vadības komandas; 2 bar ir lietotnes ekspluatācijas griesti, un zemāks iekārtas/PRV limits vienmēr dominē." : metric === "temperature" ? " Temperatūra ir faktiskais fizikālais mērījums, nevis vadības komanda." : "";
  const references = [];
  if (metric === "co2Vol" && latest?.co2Target != null && latest.co2Target !== "" && Number.isFinite(Number(latest.co2Target)) && Number(latest.co2Target) > 0) references.push({ value: Number(latest.co2Target), className: "target", label: `Mērķis ${formatCarbonationNumber(Number(latest.co2Target), 1)} vol` });
  if (metric === "pressure" && latest) {
    const warmTemperature = highestRecordedTemperature(latest);
    const warmPressure = warmTemperature == null ? null : pureCo2EquilibriumGaugeBar(warmTemperature, 2.26, 15);
    const coldPressure = pureCo2EquilibriumGaugeBar(0.5, 2.4, 15);
    references.push({ value: 2, className: "limit", label: "2 bar lietotnes ekspluatācijas griesti; zemāks iekārtas/PRV limits dominē" });
    if (warmPressure != null) references.push({ value: warmPressure, className: "target", label: `Atsauce: 2,26 vol pie ${formatCarbonationNumber(warmTemperature, 1)} °C = ${formatCarbonationNumber(warmPressure, 2)} bar(g); aukstā 2,4 vol atsauce ${formatCarbonationNumber(coldPressure, 2)} bar(g) pie 0,5 °C` });
  }
  const precision = metric === "gravity" ? 0 : 1;
  const summary = current ? `Jaunākā vērtība: ${current.value.toFixed(precision)} ${ANALYSIS_METRICS[metric].unit}, ${current.day}. fermentācijas dienā; ${seriesForBatch(latest, metric).length} datu punkti.` : "Jaunākajā partijā šim rādītājam datu nav.";
  return `<article class="analysis-metric-card"><div class="panel-title"><h3>${escapeHtml(ANALYSIS_METRICS[metric].label)} ${ANALYSIS_METRICS[metric].unit}</h3><span>${enoughBand ? "Vēsturiskā izkliede: ±1 SD" : `Diapazonam vajag vēl ${Math.max(0, 5 - sampleCount)} partijas ar šo mērījumu`}</span></div>${chartSvg(lines, average, metric, { batch: latest, history: historyBatches, references })}<p class="chart-summary">${summary}</p><p class="chart-note">Dzeltenā līkne savieno tikai šīs partijas mērījumus; baltā pārtrauktā līkne ir pabeigto partiju vidējais. Atstarpes starp dienām paliek redzamas; tukši vēsturiskie lauki netiek aizvietoti.${physicalNote}</p>${latest ? `<small>Jaunākā: #${escapeHtml(latest.batchNumber)}</small>` : ""}</article>`;
}

function analysisSummary(batch, baseline) {
  const stats = fermentationMetrics(batch, baseline);
  const day = stats.predictedFgDay == null ? "Nav pietiekamu datu" : `${Math.ceil(stats.predictedFgDay)}. fermentācijas diena`;
  return `<section class="analysis-summary-grid"><article><small>Blīvuma ātrums</small><strong>${stats.gravityRate == null ? "—" : `${stats.gravityRate.toFixed(1)} punkti/dienā`}</strong></article><article><small>pH ātrums</small><strong>${stats.phRate == null ? "—" : `${stats.phRate.toFixed(2)} pH/dienā`}</strong></article><article><small>Šķietamais norūgums</small><strong>${stats.apparentAttenuation == null ? "—" : `${stats.apparentAttenuation.toFixed(1)} %`}</strong></article><article><small>Prognozēts FG</small><strong>${day}</strong></article><article><small>Novirze no vidējā</small><strong>${stats.deviationPercent == null ? "Nepietiek datu" : `${stats.deviationPercent.toFixed(0)} %`}</strong></article><article><small>Pirmā būtiskā atšķirība</small><strong>${stats.firstDifference == null ? "Nav noteikta" : `${stats.firstDifference}. dienā`}</strong></article></section>`;
}

function automaticCarbonationConfig(batch) {
  const vessel = getFermenter(batch.fermenterNumber);
  const capacityTons = vessel?.capacityTons || batch.volumeTons;
  const beerLiters = Math.max(0, Number(remainingInFermenter(batch)) * 925);
  return {
    confirmedTerminalGravity: batch.fgTarget,
    beerVolumeLiters: beerLiters,
    headspaceLiters: Math.max(0, (capacityTons * (925 + 168.75)) - beerLiters),
    hardwareMaxBar: 2,
    prvLimitBar: 2,
    deviceLimitBar: 2,
    pressureBasis: "gauge",
    altitudeMeters: 15,
    hopCreepAcknowledged: true,
  };
}

function carbonationAdvisor(batch) {
  const config = automaticCarbonationConfig(batch);
  const adjustment = carbonationAdjustment(batch, config);
  const coolingPlan = carbonationCoolingPlan(batch, config);
  const target = Number(batch.co2Target);
  const hasTarget = batch.co2Target != null && Number.isFinite(target) && target > 0;
  const latest = coolingPlan.latest;
  const equilibriumEstimate = estimatedCo2VolumesFromGaugeBar(latest?.temperature, latest?.pressure, config.altitudeMeters);
  const history = carbonationEstimateHistory(state.batches, config);
  const learnedEstimate = equilibriumEstimate != null && history.sampleCount >= 5
    ? equilibriumEstimate + history.meanDifference : null;
  const pressureCeiling = coolingPlan.preCoolGaugeBar;
  const isDryHopPressureRisk = batch.hasDryHop && Number(latest?.pressure) >= 1.8;
  let instruction = "Ievadi temperatūru un manometra rādījumu, lai redzētu līdzsvara novērtējumu.";
  if (isDryHopPressureRisk) instruction = `Dry Hop/hop-creep risks: ${formatCarbonationNumber(latest.pressure, 2)} bar ir tuvu tvertnes 2 bar robežai. Neatstāj tvertni pilnībā aizgrieztu; pēc brūža apstiprinātas procedūras pārej uz regulējamu spundi un atkārtoti nomēri CO₂.`;
  else if (adjustment?.difference > 0.1) instruction = `Taprite 2701-BCT mērījums ir par ${formatCarbonationNumber(adjustment.difference, 2)} vol virs mērķa. Pirms dzesēšanas nepievieno CO₂; korekciju veic tikai ar kontrolētu brūža procedūru un atkārtotu Taprite mērījumu.`;
  else if (coolingPlan.ready && pressureCeiling != null) instruction = `Ja FG ir sasniegts un nav gaidāms Dry Hop/hop-creep, pie ${formatCarbonationNumber(latest.temperature, 1)} °C šīs tvertnes slēgtas dzesēšanas plāna siltās fāzes atskaites punkts ir ${formatCarbonationNumber(coolingPlan.preCoolEquilibriumVolumes, 2)} vol un ${formatCarbonationNumber(pressureCeiling, 2)} bar(g). Tas ir maksimālais līdzsvara salīdzinājums, nevis automātiska vārsta komanda.`;
  return `<section class="panel carbonation-advisor">
    <div class="panel-title"><div><p class="eyebrow">Karbonizācijas palīgs</p><h2>Karbonizācijas padomdevējs</h2></div></div>
    ${hasTarget ? `<div class="carbonation-target-summary"><strong>Pildīšanas CO₂ mērķis: ${formatCarbonationNumber(target, 1)} vol</strong></div>` : ""}
    <div class="carbonation-equilibrium"><strong>${instruction}</strong></div>
    <div class="carbonation-summary-grid">
      <div><small>Manometrs + temperatūra</small><strong>${equilibriumEstimate == null ? "—" : `${formatCarbonationNumber(equilibriumEstimate, 2)} vol`}</strong><span>Līdzsvara aprēķins, nevis izšķīdušā CO₂ mērījums</span></div>
      <div><small>Izmērītais CO₂</small><strong>${adjustment ? `${formatCarbonationNumber(adjustment.actual, 2)} vol` : "—"}</strong><span>${adjustment?.hasMethod ? escapeHtml(adjustment.measured.co2MeasurementMethod) : "Taprite 2701-BCT"}</span></div>
      <div><small>Atšķirība</small><strong>${adjustment && equilibriumEstimate != null ? `${formatCarbonationNumber(adjustment.actual - equilibriumEstimate, 2)} vol` : "—"}</strong><span>${history.sampleCount ? `${history.sampleCount} salīdzināmi mērījumi` : "Vēl nav salīdzināmu mērījumu"}</span></div>
    </div>
    ${learnedEstimate == null ? "" : `<p class="carbonation-learning">Vēsturiskā korekcija (${history.sampleCount} salīdzināmi Taprite mērījumi): prognoze pēc līdzšinējās novirzes ${formatCarbonationNumber(learnedEstimate, 2)} vol. Tā ir atsauce, nevis faktiskā mērījuma aizvietotājs.</p>`}
    ${coolingPlanCard(coolingPlan)}
    <details class="carbonation-assumptions"><summary>Aprēķina dati un pieņēmumi</summary><p>Aptuvenais alus tilpums: ${Math.round(config.beerVolumeLiters)} l; galvas telpa: ${Math.round(config.headspaceLiters)} l; augstums: 15 m. Aukstā atsauce ir stabilas tvertnes līdzsvars, nevis pasīvas spundes iestatījums. Pasīva spunde tikai nolaiž pārspiedienu; tā CO₂ nepievada.</p></details>
  </section>`;
}

function formatCarbonationNumber(value, decimals) {
  return Number(value).toLocaleString("lv-LV", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function coolingActionNotice(plan) {
  if (!plan.ready) return `<div class="carbonation-equilibrium co2-cooling"><strong>Pirms dzesēšanas nav pilnas CO₂ prognozes</strong><span>Vienā aktuālā mērījumā vajag CO₂ (ar metodi), temperatūru un galvas telpas spiedienu. Bez tiem lietotne nerādīs šķietami precīzu spiediena komandu.</span></div>`;
  return `<div class="carbonation-equilibrium co2-cooling"><strong>Pirms dzesēšanas: aukstā mērķa atsauce ir ${formatCarbonationNumber(plan.coldTargetPressure, 2)} bar(g) pie ${formatCarbonationNumber(plan.targetTemperatureC, 1)} °C</strong><span>Neuzstādi šo auksto skaitli kā spundi siltai tvertnei. Pasīva spunde tikai nolaiž pārspiedienu, tā neuztur ${formatCarbonationNumber(plan.coldTargetPressure, 2)} bar(g) dzesēšanas laikā. Ja aukstumā stabils rādījums ir 0 bar(g), tas nav ${formatCarbonationNumber(plan.target, 1)} vol līdzsvars. Dzesēšana pati CO₂ nepievieno; aprēķins ir nosacīts uz slēgtu tvertni bez ārēja CO₂, rūgšanas vai hop-creep. Pilns skaidrojums ir Analīzē → Karbonizācijas padomdevējs.</span></div>`;
}

function coolingPlanCard(plan) {
  if (!plan.ready) return `<div class="carbonation-equilibrium co2-cooling"><strong>Dzesēšanas plānam trūkst datu</strong><span>${escapeHtml(plan.reason)}.</span></div>`;
  const number = formatCarbonationNumber;
  const prediction = plan.predictedColdVolumes == null ? null : `${number(plan.predictedColdVolumes, 2)} vol`;
  const direction = prediction == null ? "Lai prognozētu, pirms dzesēšanas izmēri CO₂ ar Taprite 2701-BCT, temperatūru un manometru vienā brīdī." : plan.predictedColdVolumes > plan.target + 0.1 ? "Prognoze ir virs mērķa: nepievieno CO₂; pēc stabilizācijas aukstumā atkārto Taprite mērījumu." : plan.predictedColdVolumes < plan.target - 0.1 ? "Prognoze ir zem mērķa: dzesēšana pati deficītu neizlabos; aukstumā atkārto Taprite mērījumu." : "Prognoze ir tuvu mērķim, ja dzesēšanas laikā nerodas papildu CO₂ un nav ārējas gāzes pievades.";
  return `<div class="carbonation-equilibrium co2-cooling">
    <strong>Dzesēšanas plāns uz ${number(plan.targetTemperatureC, 1)} °C</strong>
    <p>Aukstā mērķa atsauce: <b>${number(plan.coldTargetPressure, 2)} bar(g)</b> pie ${number(plan.targetTemperatureC, 1)} °C.</p>
    <p>${prediction ? `No pašreizējā Taprite 2701-BCT mērījuma prognoze aukstumā: <b>${prediction}</b>. ` : ""}${direction}</p>
    <span>Pieņēmums: slēgta tvertne bez ārēja CO₂, vēdināšanas, rūgšanas vai hop-creep dzesēšanas laikā. Pasīva spunde nav CO₂ regulators.</span>
  </div>`;
}

function overcarbonationCard(batch, data, coolingPlan = null) {
  const { actual, target, difference, temperature, pressure, reference, hasMethod, outOfDate, measured, pressureRelation } = data;
  const number = formatCarbonationNumber;
  const formattedPressure = pressure == null ? "nav reģistrēts" : `${number(pressure, 2)} bar(g)`;
  const completed = batch.status === BATCH_STATUS.FINISHED;
  const currentVessel = !completed && !batch.fermenterReleasedAt;
  let next;
  if (!currentVessel) next = "Šis ir vēsturisks vai no fermentācijas tvertnes pārvietotas partijas mērījums. Pirms jebkādas korekcijas pārbaudi mērījumus tajā tvertnē, kur alus atrodas tagad.";
  else if (!hasMethod || outOfDate) next = "Pirms regulēšanas atkārtoti izmēri izšķīdušo CO₂, alus temperatūru un galvas telpas spiedienu vienlaikus. Norādi arī CO₂ mērīšanas metodi.";
  else if (reference != null && reference >= 2) next = "Aprēķinātā atsauce sasniedz vai pārsniedz lietotnes robežu. Neizmanto to kā darba spiedienu; pārbaudi aprīkojuma dokumentāciju un brūža procedūru.";
  else if (reference == null || pressure == null) next = "No šiem datiem nevar izvērtēt regulēšanu. Pārbaudi alus temperatūru un nolasi galvas telpas manometru; neizmanto zemāk novietota šķidruma manometra rādījumu.";
  else if (pressureRelation === "above") next = coolingPlan?.coolingStarted ? "Dzesēšana jau ir sākta. Neuzstādi siltas fāzes spiedienu uz aukstās fāzes atsauci. Stabilizē temperatūru, vienlaikus atkārtoti izmēri izšķīdušo CO₂, temperatūru un galvas telpas spiedienu; tikai pēc brūža apstiprinātas procedūras koriģē CO₂." : "Pirms dzesēšanas pārbaudi dzesēšanas masas bilanci zemāk. Ja nepieciešama gāzes novadīšana, izmanto tikai brūža apstiprinātu kontrolētu procedūru un pēc stabilizācijas atkārtoti mēri CO₂; neizmanto avārijas drošības vārstu regulēšanai.";
  else next = "Nolasītais spiediens jau ir pie mērķa atsauces vai zem tās. Šī mērījuma dēļ vien spiedienu vēl vairāk nesamazini. Saglabā stabilu temperatūru un atkārtoti izmēri izšķīdušo CO₂.";
  const stamp = new Intl.DateTimeFormat("lv-LV", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Riga" }).format(new Date(measured.measuredAt));
  return `<div class="carbonation-equilibrium co2-excess">
    <strong>${outOfDate || !hasMethod || !currentVessel ? "Iepriekšējais vai neapstiprināts CO₂ pārsniegums" : "Pārgāzēts alus"}: +${number(difference, 1)} vol</strong>
    <p>${number(actual, 1)} vol izmērīts · ${number(target, 1)} vol mērķis${temperature == null ? "" : ` · ${number(temperature, 1)} °C`}</p>
    <span>${escapeHtml(stamp)} · ${hasMethod ? escapeHtml(measured.co2MeasurementMethod) : "mērīšanas metode nav norādīta"} · reģistrētais spiediens: ${formattedPressure}</span>
    ${reference == null ? "" : `<p><b>Mērķa līdzsvara atsauce: ${number(reference, 2)} bar(g).</b> Pie šīs temperatūras un tīra CO₂ galvas telpā. Tā nav nolasītā vērtība vai automātiska vārsta komanda.</p>`}
    <p><b>Nākamais solis:</b> ${next}</p>
    <p><b>Kad beigt:</b> kad atkārtots izšķīdušā CO₂ mērījums ir pie mērķa un rādījums stabils. Spiediens vien to nepierāda. No viena mērījuma nevar aprēķināt, cik ilgi alus atgāzēsies.</p>
    <span>Manometrs tikai rāda spiedienu. Ja nepieciešama CO₂ novadīšana, ievēro brūža procedūru, tvertnes darba robežas un drošu CO₂ novadīšanu.</span>
  </div>`;
}

function analyticsPage() {
  const eligible = state.beerTypes.map((beer) => {
    const completed = comparableBatches(state.batches, beer.id);
    const active = state.batches.filter((batch) => batch.beerTypeId === beer.id && batch.status !== BATCH_STATUS.FINISHED && (batch.measurements || []).length)
      .sort((a, b) => new Date(a.brewDate) - new Date(b.brewDate)).at(-1) || null;
    return { beer, completed, active };
  }).filter((entry) => entry.completed.length || entry.active);
  if (!selectedAnalysisBeerId || !eligible.some((entry) => entry.beer.id === selectedAnalysisBeerId)) selectedAnalysisBeerId = eligible[0]?.beer.id || null;
  const selected = eligible.find((entry) => entry.beer.id === selectedAnalysisBeerId);
  if (!selected) { shell(`<main><section class="empty-state analysis-empty">${icon("ChartNoAxesCombined",44)}<h1>Analīzei vēl nav pabeigtu partiju ar mērījumiem</h1><p>Vēsturiskos importus ar nepilniem laukiem rādīsim kā nepilnas līknes — dati netiks izdomāti.</p></section></main>`, "Alus analīze"); return; }
  const baseCompleted = selected.completed;
  const latest = selected.active || baseCompleted.at(-1);
  // A brewery's useful baseline is every completed batch of this beer, not
  // only batches whose targets happen to be identical. Older BeerSmith data
  // often has missing or revised target values, while its actual readings are
  // still valuable for comparing fermentation behaviour.
  const history = baseCompleted.filter((batch) => batch.id !== latest?.id);
  const visible = latest ? [latest] : [];
  shell(`<main><section class="page-heading"><div><p class="eyebrow">Vēsturisko datu salīdzinājums</p><h1>${escapeHtml(selected.beer.name)} analīze</h1><p>${selected.active ? `Dzeltenā līkne savieno tvertnē esošās partijas #${escapeHtml(selected.active.batchNumber)} mērījumus; baltā pārtrauktā līkne rāda ${history.length} iepriekšējo pabeigto partiju vidējo.` : `Dzeltenā līkne rāda pēdējo pabeigto partiju; baltā pārtrauktā līkne rāda ${history.length} iepriekšējo pabeigto partiju vidējo.`}</p></div><select class="analysis-select" data-analysis-beer>${eligible.map((entry) => `<option value="${escapeHtml(entry.beer.id)}" ${entry.beer.id === selected.beer.id ? "selected" : ""}>${escapeHtml(entry.beer.name)} · ${entry.completed.length} pabeigtas</option>`).join("")}</select></section>${carbonationAdvisor(latest)}${analysisSummary(latest, history)}<section class="analysis-metric-grid">${Object.keys(ANALYSIS_METRICS).map((metric) => metricCard(metric, visible, history)).join("")}</section><section class="panel analysis-method"><h2>Kā lasīt analīzi</h2><p>Dzeltenā līkne savieno tikai attēlotās partijas faktiskos mērījumus; baltā pārtrauktā līkne rāda iepriekšējo pabeigto partiju vidējo. Sarkanās līnijas ir mērķa atsauces, nevis vadības komandas. Procesa vertikāles balstās reģistrētās vārsta, Dry Hop un dzesēšanas darbībās; trūkstoši dati paliek tukši.</p></section></main>`, "Alus analīze");
}

function historyPage() {
  const allFinished = state.batches.filter((batch) => batch.status === BATCH_STATUS.FINISHED).reverse();
  const finished = filterHistoryBatches(allFinished, state.beerTypes, { query: historyQuery, beerTypeId: historyBeerTypeId, from: historyFrom, to: historyTo });
  const deleted = state.deletedBatches || [];
  shell(`<main><section class="page-heading"><div><p class="eyebrow">Pabeigtās partijas</p><h1>Vēsture</h1></div></section><section class="panel history-filters" aria-label="Vēstures filtri"><div class="field"><label for="history-query">Meklēt alus nosaukumu, partiju vai tvertni</label><input id="history-query" data-history-query value="${escapeHtml(historyQuery)}" autocomplete="off"></div><div class="field"><label for="history-beer">Alus</label><select id="history-beer" data-history-beer><option value="all">Visi ali</option>${state.beerTypes.map((beer) => `<option value="${escapeHtml(beer.id)}" ${beer.id === historyBeerTypeId ? "selected" : ""}>${escapeHtml(beer.name)}</option>`).join("")}</select></div><div class="field"><label for="history-from">No datuma</label><input id="history-from" data-history-from type="date" value="${escapeHtml(historyFrom)}"></div><div class="field"><label for="history-to">Līdz datumam</label><input id="history-to" data-history-to type="date" value="${escapeHtml(historyTo)}"></div><button class="secondary" data-history-reset>Notīrīt filtrus</button><p class="history-filter-count" aria-live="polite">Rādītas ${finished.length} no ${allFinished.length} pabeigtām partijām.</p></section><section class="history-list">${finished.length ? finished.map((batch) => { const beer = state.beerTypes.find((item) => item.id === batch.beerTypeId); const ledger=calculateLossLedger(batch); return `<button class="history-row" data-open-batch="${batch.id}"><span class="tank-number">${batch.fermenterNumber}</span><span><strong>${escapeHtml(beer?.name || "Nezināms alus")} · ${batch.volumeTons} t</strong><small>#${escapeHtml(batch.batchNumber)} · ${batch.brewDate ? formatDate(batch.brewDate) : "Vārīšanas datums nav reģistrēts"} · ${batch.measurements.length} mērījumi${ledger.packagedLiters != null ? ` · sapildīts ${Math.round(ledger.packagedLiters)} l` : ""}</small></span>${icon("ChevronRight")}</button>`; }).join("") : `<div class="empty-state">${icon("History", 38)}<h2>${allFinished.length ? "Filtram atbilstošu partiju nav" : "Vēsture vēl ir tukša"}</h2><p>${allFinished.length ? "Notīri filtrus vai paplašini datumu diapazonu." : "Pabeigtās partijas būs redzamas šeit."}</p></div>`}</section><section class="panel trash-panel"><div class="panel-title"><div><p class="eyebrow">Atjaunošana</p><h2>Miskaste</h2></div><span>${deleted.length} partijas</span></div>${deleted.length ? `<div class="history-list">${deleted.map((batch) => `<div class="history-row trash-row"><span class="tank-number">${icon("Trash2",18)}</span><span><strong>${escapeHtml(batch.beerName)} · #${escapeHtml(batch.batchNumber)}</strong><small>${formatDate(batch.brewDate)} · ${escapeHtml(batch.deleteReason || "Iemesls nav norādīts")} · ${escapeHtml(batch.deletedByName || "Operators")}</small></span><button class="secondary" data-restore-batch="${batch.id}">${icon("Undo2",16)} Atjaunot</button></div>`).join("")}</div>` : `<div class="empty-state compact"><p>Dzēstu partiju nav.</p></div>`}</section></main>`, "Vēsture");
}

async function restoreBatch(batchId) {
  if (!navigator.onLine) { alert("Partiju var atjaunot, kad ir interneta savienojums."); return; }
  const deleted = (state.deletedBatches || []).find((item) => item.id === batchId);
  if (!deleted) return;
  const event = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), entity: "batch", operation: "restore", entityId: batchId, expectedVersion: deleted.version, reason: "Partija atjaunota no miskastes", operatorId: state.activeOperatorId };
  try {
    await syncEvent(state, event, brewery.id, operatorSessionToken());
    await refreshRemoteState();
    render();
  } catch (error) {
    if (/VERSION_CONFLICT/i.test(error.message || "")) {
      await reloadRemotePreservingQueue(operatorSessionToken());
      render();
    }
    alert(`Partiju neizdevās atjaunot: ${friendlySyncError(error)}`);
  }
}

function backupFileStamp() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone:"Europe/Riga", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit" }).format(new Date()).replace(/[ :]/g,"-");
}

async function readBackupEntities() {
  if (!isSupabaseConfigured || !navigator.onLine || !brewery) throw new Error("Pilnai rezerves kopijai nepieciešams internets un Supabase savienojums.");
  const selects = {
    beer_types:"*", fermenters:"*", operators:"id,brewery_id,name,is_active,created_at",
    batches:"*", measurements:"*", process_actions:"*", packaging_runs:"*", work_items:"*", work_item_events:"*",
    vessel_cleaning_cycles:"*", vessel_cleaning_events:"*", volume_events:"*", batch_carbonation_advisories:"*", audit_log:"*",
  };
  const entries=await Promise.all(Object.entries(selects).map(async([table, columns]) => {
    const {data,error}=await supabase.from(table).select(columns);
    if(error) throw error;
    return [table,data || []];
  }));
  return Object.fromEntries(entries);
}

async function createAndDownloadBackup(format="json", workItem=null) {
  try {
    const entities=await readBackupEntities();
    const archive=await createBackupArchive({ brewery, entities });
    const stamp=backupFileStamp();
    if(format === "csv") {
      for(const table of EXPORT_TABLES) downloadText(`brewtracker-${stamp}-${table}.csv`,toCsv(archive.entities[table]),"text/csv");
    } else {
      downloadText(`brewtracker-${stamp}-pilna-rezerves-kopija.json`,JSON.stringify(archive,null,2));
    }
    const {data:record,error}=await supabase.rpc("record_backup_export",{session_token:operatorSessionToken(),archive_schema_version:BACKUP_SCHEMA_VERSION,checksum:archive.manifest.payloadChecksum,counts:archive.manifest.rowCounts});
    if(error) throw error;
    state.backupMetadata={ exportedAt:record.exported_at, checksum:record.payload_checksum };
    state.backupExports=[{id:record.id,operatorId:record.operator_id,checksum:record.payload_checksum,schemaVersion:record.schema_version,rowCounts:record.row_counts,exportedAt:record.exported_at},...(state.backupExports||[])];
    state=await saveState(state);
    if(workItem) await transitionWorkItem(workItem,"complete");
    alert(format === "csv" ? "CSV faili ir sagatavoti lejupielādei. Pārlūkā atļauj vairākas lejupielādes." : "Pilnā JSON rezerves kopija ir lejupielādēta un tās SHA-256 pārbaudes summa ir saglabāta.");
    render();
  } catch(error) { alert(`Rezerves kopiju neizdevās sagatavot: ${friendlySyncError(error)}`); }
}

function restoreBackupDialog() {
  const input=document.createElement("input");
  input.type="file"; input.accept="application/json,.json";
  input.addEventListener("change",async()=>{
    const file=input.files?.[0]; if(!file)return;
    try {
      const archive=JSON.parse(await file.text());
      const validation=await validateBackupArchive(archive,brewery?.id);
      backupPreviewDialog(archive,validation);
    } catch(error) { alert(`Rezerves kopijas failu nevar nolasīt: ${error.message}`); }
  });
  input.click();
}

function backupPreviewDialog(archive, validation) {
  const counts=Object.entries(validation.rowCounts).filter(([,count])=>count).map(([table,count])=>`<li>${escapeHtml(table)}: <strong>${count}</strong></li>`).join("") || "<li>Nav datu rindu.</li>";
  const dialog=document.createElement("dialog");
  const warnings=[...validation.problems];
  const canRestoreToTest=validation.valid && validation.foreignBrewery;
  if(validation.foreignBrewery) warnings.push("Fails ir no citas darītavas. Importēšana ir atļauta tikai tukšā testa darītavā — nekad šajā ražošanas darītavā.");
  const validationMessage=warnings.length
    ? `<div class="backup-warning"><strong>Pārbaudes rezultāts</strong><ul>${warnings.map((item)=>`<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`
    : '<div class="backup-ok">SHA-256 pārbaude ir izdevusies. Dati ir gatavi testa projekta atjaunošanas procedūrai.</div>';
  dialog.innerHTML=`<form method="dialog" class="dialog-card backup-dialog"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow">Atjaunošanas pārbaude</p><h2>${validation.valid ? "Fails ir pārbaudīts" : "Fails nav derīgs"}</h2><p>Pārbaude neko nepārraksta. Faktisku importu drīkst veikt <strong>tikai tukšā, serverī īpaši atzīmētā testa Supabase projektā</strong>; ja tajā jau ir alus dati vai tā nav testa vide, serveris importu noraidīs.</p>${validationMessage}<h3>Priekšskatījums</h3><ul class="backup-counts">${counts}</ul><div class="field"><label>Lai reģistrētu pārbaudi, ieraksti <strong>PĀRBAUDĪT</strong></label><input name="confirmation" autocomplete="off" ${validation.valid?"required":"disabled"}></div>${canRestoreToTest?`<div class="backup-warning"><strong>Testa projekta imports</strong><p>Atver šo pašu aplikāciju, kas pieslēgta tukšam, serverī atzīmētam testa Supabase projektam, augšupielādē failu vēlreiz un ieraksti <strong>ATJAUNOT TESTĀ</strong>. Esoši dati netiks apvienoti vai pārrakstīti.</p><div class="field"><label>Apstiprinājumam ieraksti <strong>ATJAUNOT TESTĀ</strong></label><input name="restoreConfirmation" autocomplete="off"></div></div>`:""}<div class="dialog-actions"><button class="secondary" value="cancel">Aizvērt</button><button class="primary" value="dry-run" ${validation.valid?"":"disabled"}>Reģistrēt pārbaudi</button>${canRestoreToTest?`<button class="danger-button" value="restore-test">Atjaunot tukšā testā</button>`:""}</div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close",async()=>{
    if(dialog.returnValue==="restore-test") {
      const confirmation=new FormData(dialog.querySelector("form")).get("restoreConfirmation");
      if(confirmation!=="ATJAUNOT TESTĀ"){ dialog.remove(); alert("Imports netika sākts: apstiprinājuma teksts nebija pareizs."); return; }
      try {
        const {data,error}=await supabase.rpc("restore_backup_to_empty_test_brewery",{
          session_token:operatorSessionToken(),confirmation,canonical_payload:canonicalJson(archivePayload(archive)),expected_checksum:validation.checksum,
        });
        if(error) throw error;
        dialog.remove();
        alert(`Testa darītavas atjaunošana pabeigta. Atjaunotas ${data?.row_counts?.batches || 0} partijas. Pārlādē aplikāciju, lai redzētu importētos datus.`);
        await reloadRemotePreservingQueue(operatorSessionToken()); render();
      } catch(error) { dialog.remove(); alert(`Testa atjaunošana neizdevās: ${friendlySyncError(error)}`); }
      return;
    }
    if(dialog.returnValue!=="dry-run"){dialog.remove();return;}
    const confirmation=new FormData(dialog.querySelector("form")).get("confirmation");
    if(confirmation!=="PĀRBAUDĪT"){dialog.remove();alert("Pārbaude netika reģistrēta: apstiprinājuma teksts nebija pareizs.");return;}
    const {data,error}=await supabase.rpc("record_backup_restore_dry_run",{session_token:operatorSessionToken(),archive_schema_version:archive.schemaVersion,checksum:validation.checksum,source_brewery:archive.brewery?.id || null,counts:validation.rowCounts,is_valid:validation.valid,drill_details:{foreign_brewery:validation.foreignBrewery,mode:"validation_only_no_write"}});
    dialog.remove();
    if(error){alert(`Pārbaudi neizdevās reģistrēt: ${friendlySyncError(error)}`);return;}
    state.backupRestoreDrills=[{id:data.id,operatorId:data.operator_id,checksum:data.payload_checksum,sourceBreweryId:data.source_brewery_id,schemaVersion:data.schema_version,rowCounts:data.row_counts,status:data.status,details:data.details,createdAt:data.created_at},...(state.backupRestoreDrills||[])];
    state=await saveState(state); render(); alert("Atjaunošanas pārbaude ir reģistrēta. Produkcijas dati nav mainīti.");
  });
}

function settingsPage() {
  const latestBackup=(state.backupExports || [])[0];
  const latestDrill=(state.backupRestoreDrills || [])[0];
  const calibrationLogs=(Array.isArray(state.carbonationCalibrationLogs)?state.carbonationCalibrationLogs:[]).slice(0,20);
  const uiPrefs=readUiPreferences();
  const backupStatus=latestBackup ? `Pēdējais eksports: ${new Date(latestBackup.exportedAt).toLocaleString("lv-LV")} · SHA-256 ${escapeHtml(latestBackup.checksum.slice(0,12))}…` : "Vēl nav reģistrēta lejupielādēta rezerves kopija.";
  const calibrationPanel=`<section class="panel calibration-log"><div class="panel-title"><div><p class="eyebrow">CO₂ aprīkojums</p><h2>Kalibrācijas žurnāls</h2></div><span>Audits · ${calibrationLogs.length}</span></div><p>Reģistrē ierīci un faktisko kalibrācijas laiku. Šis ieraksts neizmaina CO₂ mērījumus vai līdzsvara aprēķinus.</p><form id="calibration-log-form" class="calibration-form"><label class="field">Ierīce<input name="deviceName" maxlength="120" required placeholder="Taprite 2701-BCT"></label><label class="field">Kalibrēts (Rīgas laiks)<input name="calibratedAt" type="datetime-local" value="${localDateTimeValue()}" required></label><label class="field full">Piezīme<textarea name="note" maxlength="1000" rows="2" placeholder="Neobligāta piezīme"></textarea></label><div class="form-error full" role="status"></div><button class="secondary full">Reģistrēt kalibrāciju</button></form><div class="calibration-entries">${calibrationLogs.length?calibrationLogs.map((entry)=>`<article><strong>${escapeHtml(entry.deviceName||"Ierīce nav norādīta")}</strong><span>Kalibrēts ${entry.calibratedAt?new Date(entry.calibratedAt).toLocaleString("lv-LV",{timeZone:"Europe/Riga",hourCycle:"h23"}):"laiks nav reģistrēts"}</span><small>${escapeHtml(entry.note||"Bez piezīmes")} · reģistrēja ${escapeHtml(state.operators.find((operator)=>operator.id===entry.operatorId)?.name||"operators")}</small></article>`).join(""):`<p class="empty-state compact">Kalibrācijas ierakstu vēl nav.</p>`}</div></section>`;
  const accessibilityPanel=`<section class="panel"><div class="panel-title"><h2>Lasāmība un sesijas bloķēšana</h2><span>Ierīces iestatījums</span></div><form id="ui-preferences-form" class="ui-preferences"><label><input name="highContrast" type="checkbox" ${uiPrefs.highContrast?"checked":""}> Paaugstināts kontrasts</label><label>Teksta izmērs<select name="textScale"><option value="normal" ${uiPrefs.textScale==="normal"?"selected":""}>Standarta</option><option value="large" ${uiPrefs.textScale==="large"?"selected":""}>Lielāks</option></select></label><label>Bloķēt pēc neaktivitātes<select name="idleLockMinutes"><option value="0" ${uiPrefs.idleLockMinutes===0?"selected":""}>Izslēgts</option><option value="5" ${uiPrefs.idleLockMinutes===5?"selected":""}>5 min</option><option value="15" ${uiPrefs.idleLockMinutes===15?"selected":""}>15 min</option><option value="30" ${uiPrefs.idleLockMinutes===30?"selected":""}>30 min</option></select></label></form><small>Bloķēšana vispirms saglabā mērījuma melnrakstu un pēc tam prasa operatora PIN.</small></section>`;
  shell(`<main class="narrow"><section class="page-heading"><div><p class="eyebrow">Konfigurācija</p><h1>Iestatījumi</h1></div></section>${accessibilityPanel}${calibrationPanel}<section class="panel"><div class="panel-title"><h2>Operatori</h2><span>Katram operatoram ir savs PIN</span></div><div class="operator-list">${state.operators.map((operator) => `<div class="operator-row"><span class="avatar">${escapeHtml(operator.name.slice(0, 1).toUpperCase())}</span><strong>${escapeHtml(operator.name)}</strong>${operator.id === state.activeOperatorId ? `<span class="current-label">Aktīvs</span>` : ""}</div>`).join("")}<form id="operator-form" class="inline-form"><input name="name" placeholder="Jauna operatora vārds" required><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" placeholder="PIN (4–8 cipari)" required><button class="secondary">${icon("UserPlus")} Pievienot</button></form></div></section><section class="panel pin-panel"><div class="panel-title"><div><h2>Mainīt savu PIN</h2><p>Aktīvais operators: ${escapeHtml(currentOperator()?.name || "—")}</p></div><span>PIN netiek glabāts atklātā tekstā</span></div><form id="change-pin-form" class="pin-form"><div class="field"><label>Pašreizējais PIN</label><input name="currentPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required></div><div class="field"><label>Jaunais PIN</label><input name="newPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required></div><div class="field"><label>Atkārto jauno PIN</label><input name="newPinConfirm" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required></div><div class="auth-message full" id="pin-message"></div><button class="secondary full">${icon("KeyRound")} Nomainīt PIN</button></form></section><section class="panel notification-panel"><div><h2>${icon("BellRing")} Darbu paziņojumi</h2><p>Atverot aplikāciju un ieejot operatora profilā, parādīsies šodienas obligātie mērījumi un procesa darbības.</p></div><button class="secondary" data-enable-notifications>${"Notification" in window && Notification.permission === "granted" ? `${icon("CircleCheck")} Sistēmas paziņojumi ieslēgti` : `${icon("Bell")} Ieslēgt sistēmas paziņojumus`}</button></section><section class="panel backup-panel"><div class="panel-title"><div><p class="eyebrow">Pirmdienas drošības kopija</p><h2>Vēstures eksports un pārbaude</h2></div><span>${latestBackup ? "Pārbaudīts" : "Nepieciešams"}</span></div><p>JSON ir pilna atjaunošanai paredzēta kopija. CSV faili ir pārskatīšanai. PIN, operatoru sesijas un Push abonementi netiek eksportēti.</p><p class="backup-status">${backupStatus}</p><div class="backup-actions"><button class="primary" data-export-backup="json">${icon("Download",17)} Lejupielādēt pilnu JSON</button><button class="secondary" data-export-backup="csv">${icon("Files",17)} Lejupielādēt CSV failus</button><button class="secondary" data-restore-backup>${icon("ShieldCheck",17)} Pārbaudīt rezerves kopiju</button></div><small>Atjaunošana šajā produkcijas vidē ir tikai drošības pārbaude. Faktisku atjaunošanu vispirms veic atsevišķā testa Supabase projektā.</small>${latestDrill?`<p class="backup-status">Pēdējā pārbaude: ${new Date(latestDrill.createdAt).toLocaleString("lv-LV")} · ${latestDrill.status === "validated" ? "derīga" : "bloķēta"}</p>`:""}</section><section class="panel history-import-panel"><div class="panel-title"><div><p class="eyebrow">BeerSmith vēsture</p><h2>Importēt vēsturiskas partijas</h2></div><span>JSON / XML</span></div><p>Vari augšupielādēt sagatavotu JSON vai BeerSmith XML/.bsmx eksporta failu. Imports saglabā tikai avotā atrastos mērījumus; tukši lauki netiek izdomāti. Partijas ar jau esošu partijas numuru tiek automātiski ignorētas. Importētās partijas ir pabeigta vēsture — tās neaizņem tvertnes un neveido šodienas darbus.</p><input id="history-import-file" type="file" accept="application/json,text/xml,application/xml,.json,.xml,.bsmx" hidden><button class="secondary" data-import-history>${icon("Upload",17)} Atlasīt BeerSmith importa failu</button></section><section class="panel notice"><h2>${icon(isSupabaseConfigured ? "CloudCog" : "CloudOff")} ${isSupabaseConfigured ? "Supabase sinhronizācija aktīva" : "Lokālais režīms"}</h2><p>${isSupabaseConfigured ? "Tiešsaistē izmaiņas tiek nosūtītas uz kopīgo datubāzi. Bezsaistē tās paliek šajā ierīcē un tiks nosūtītas pēc interneta atjaunošanās." : "Dati droši glabājas šajā ierīcē un tiks nosūtīti pēc interneta atjaunošanās."}</p><strong>${state.pendingSync.length} ieraksti gaida sinhronizāciju</strong></section><section class="panel reset-panel"><div><p class="eyebrow danger-text">Bīstamā zona</p><h2>Dzēst visus alus datus</h2><p>Neatgriezeniski dzēsīs visas partijas, mērījumus, darbības, filtrēšanas un pildīšanas vēsturi un alus tipus. Operatori, konts un tvertnes paliks.</p></div><button class="danger-button solid" data-reset-brewing-data>${icon("Trash2", 17)} Dzēst visu alus vēsturi</button></section></main>`, "Iestatījumi");
}

function resetBrewingDataDialog() {
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog" class="dialog-card delete-dialog" id="reset-data-form"><button class="dialog-close" value="cancel">${icon("X")}</button><p class="eyebrow danger-text">Neatgriezeniska darbība</p><h2>Dzēst visu alus vēsturi?</h2><p>Tiks neatgriezeniski dzēstas visas partijas un ar tām saistītā statistika visās ierīcēs. Operatori un tvertnes paliks.</p><div class="field"><label>Lai apstiprinātu, ieraksti <strong>DZĒST VISU</strong></label><input name="confirmation" autocomplete="off" required></div><div class="auth-message error" id="reset-message"></div><div class="dialog-actions"><button class="secondary" value="cancel">Atcelt</button><button class="danger-button solid" value="reset">${icon("Trash2", 17)} Dzēst visu</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close", async () => {
    if (dialog.returnValue === "reset") {
      const confirmation = new FormData(dialog.querySelector("form")).get("confirmation");
      if (confirmation !== "DZĒST VISU") {
        dialog.remove();
        alert("Dzēšana atcelta: apstiprinājuma teksts nebija pareizs.");
        return;
      }
      await resetAllBrewingData();
    }
    dialog.remove();
  });
}

async function importBeerSmithHistoryFile(file) {
  if (!file) return;
  if (!navigator.onLine || !isSupabaseConfigured) {
    alert("Vēsturisko datu imports ir iespējams tikai tiešsaistē ar Supabase savienojumu.");
    return;
  }
  try {
    const { parseBeerSmithUpload } = await import("./beersmith-import.js");
    const payload = await parseBeerSmithUpload(file);
    if (payload?.schema !== "brewtracker-beersmith-history-v1" || !Array.isArray(payload?.batches)) {
      throw new Error("Fails nav atpazīstams BeerSmith imports.");
    }
    if (!payload.batches.length) throw new Error("BeerSmith failā neatradu importējamas partijas.");
    const rejected = Array.isArray(payload.rejected) ? payload.rejected : [];
    const approved = window.confirm(
      `Importēt ${payload.batches.length} BeerSmith vēsturiskās partijas?\n\n`
      + `Tās tiks saglabātas kā pabeigta vēsture: neaizņems tvertnes un neveidos darbus. `
      + `Tukšie vēsturiskie lauki paliks tukši.${rejected.length ? `\n\n${rejected.length} ieraksts netiks importēts, jo tam trūkst obligātā vārīšanas datuma.` : ""}`,
    );
    if (!approved) return;
    const result = await importBeerSmithHistory(operatorSessionToken(), payload);
    await refreshRemoteState();
    route = "history";
    render();
    alert(`Vēsture importēta: ${result.imported} jaunas partijas${result.skipped ? `, ${result.skipped} jau bija datubāzē` : ""}.`);
  } catch (error) {
    alert(`BeerSmith vēsturi neizdevās importēt: ${friendlySyncError(error)}`);
  }
}

async function resetAllBrewingData() {
  const { data: newVersion, error } = await supabase.rpc("reset_brewing_data_with_session", {
    session_token: operatorSessionToken(), confirmation_text: "DZĒST VISU",
  });
  if (error) { alert(`Neizdevās dzēst datus: ${error.message}`); return; }
  state.beerTypes = [];
  state.batches = [];
  state.pendingSync = [];
  state.breweryDataVersion = newVersion;
  state = await saveState(state);
  route = "dashboard";
  render();
  alert("Visa alus vēsture ir izdzēsta. Var sākt datu ievadi no jauna.");
}

async function changeOperatorPin(form) {
  const data = Object.fromEntries(new FormData(form));
  const message = form.querySelector("#pin-message");
  if (data.newPin !== data.newPinConfirm) {
    message.className = "auth-message error full";
    message.textContent = "Jaunie PIN kodi nesakrīt.";
    return;
  }
  const button = form.querySelector("button");
  button.disabled = true; button.textContent = "Maina PIN…";
  const { data: changed, error } = await supabase.rpc("change_operator_pin_with_session", {
    session_token: operatorSessionToken(),
    current_pin: data.currentPin,
    new_pin: data.newPin,
  });
  button.disabled = false; button.innerHTML = `${icon("KeyRound")} Nomainīt PIN`;
  if (error || !changed) {
    message.className = "auth-message error full";
    message.textContent = error ? error.message : "Pašreizējais PIN nav pareizs.";
    return;
  }
  form.reset();
  await revokeCurrentOperatorSession();
  operatorUnlockPage("PIN veiksmīgi nomainīts. Drošības dēļ ienāc vēlreiz ar jauno PIN.");
}

async function operatorDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "operator-session-modal";
  dialog.innerHTML = operatorSwitchMarkup(currentOperator()?.name);
  const message = dialog.querySelector("[data-operator-session-message]");
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", async (event) => {
    if (event.target === dialog || event.target.closest("[data-operator-session-close]")) { dialog.close(); return; }
    const action = event.target.closest("[data-operator-session-action]")?.dataset.operatorSessionAction;
    if (!action) return;
    const buttons = dialog.querySelectorAll("[data-operator-session-action]");
    buttons.forEach((button) => { button.disabled = true; });
    message.className = "auth-message session-hint";
    message.textContent = "Droši beidz pašreizējo operatora sesiju…";
    try {
      await revokeCurrentOperatorSession();
      dialog.close();
      operatorUnlockPage();
      if (action === "logout") {
        const { error } = await supabase.auth.signOut();
        if (error) operatorUnlockPage(`Operatora sesija ir slēgta, bet kopīgo kontu neizdevās aizvērt: ${friendlySyncError(error)}`);
      }
    } catch (error) {
      buttons.forEach((button) => { button.disabled = false; });
      message.className = "auth-message error";
      message.setAttribute("role", "alert");
      message.textContent = `Sesija netika pārslēgta: ${friendlySyncError(error)}`;
    }
  });
  document.body.append(dialog);
  dialog.showModal();
}

function render() {
  if (route === "dashboard") dashboard();
  else if (route === "new-batch") newBatchForm();
  else if (route === "batch") batchDetail();
  else if (route === "tasks") tasksPage();
  else if (route === "history") historyPage();
  else if (route === "analytics") analyticsPage();
  else settingsPage();
  resetIdleLockTimer();
}

for (const activity of ["pointerdown", "keydown", "input", "focusin"]) {
  document.addEventListener(activity, resetIdleLockTimer, { passive:true });
}

document.addEventListener("click", async (event) => {
  const roundStartButton = event.target.closest('[data-round-start]');
  if (roundStartButton) {
    const selected = [...app.querySelectorAll('[data-round-select]:checked')].map((input) => Number(input.dataset.roundSelect));
    const activeTanks = FERMENTERS.filter((tank) => tank.type === "fermenter" && vesselIsOccupied(tank.number));
    const ordered = orderActiveTanks(activeTanks, activeBatches(), state.workItems?.length ? state.workItems : dailyTaskItems()).map((tank) => tank.number).filter((number) => selected.includes(number));
    if (!ordered.length) { alert('Izvēlies vismaz vienu aktīvu tvertni.'); return; }
    tankRound = createTankRound(localStorage, tankRoundScope, ordered);
    render();
    return;
  }
  if (event.target.closest('[data-round-clear]')) { clearTankRound(localStorage, tankRoundScope); tankRound = null; render(); return; }
  if (event.target.closest('[data-round-finish]')) { tankRound = finishTankRound(localStorage, tankRoundScope, tankRound); render(); return; }
  if (event.target.closest('[data-round-skip]')) { tankRound = advanceTankRound(localStorage, tankRoundScope, tankRound, 'skipped'); render(); return; }
  if (event.target.closest('[data-round-next]')) { tankRound = advanceTankRound(localStorage, tankRoundScope, tankRound, 'visited'); render(); return; }
  const roundOpenButton = event.target.closest('[data-round-open]');
  if (roundOpenButton) { const batch = activeBatches().find((item) => item.fermenterNumber === Number(roundOpenButton.dataset.roundOpen)); if (batch) { selectedBatchId = batch.id; route = 'batch'; render(); } return; }
  const vesselQrButton = event.target.closest("[data-vessel-qr]");
  if (vesselQrButton) { event.stopPropagation(); await showVesselQr(Number(vesselQrButton.dataset.vesselQr)); return; }
  const filterButton = event.target.closest("[data-tank-filter]");
  if (filterButton) { tankFilter = filterButton.dataset.tankFilter; render(); app.querySelector(`[data-tank-filter="${tankFilter}"]`)?.focus(); return; }
  const viewButton = event.target.closest("[data-tank-view]");
  if (viewButton) { tankView = viewButton.dataset.tankView; render(); app.querySelector(`[data-tank-view="${tankView}"]`)?.focus(); return; }
  if (event.target.closest("[data-auth-logout]")) {
    try {
      await revokeCurrentOperatorSession();
      await supabase.auth.signOut();
    } catch (error) {
      alert(`Sesiju neizdevās droši beigt: ${error.message}`);
    }
    return;
  }
  const authModeButton = event.target.closest("[data-auth-mode]");
  if (authModeButton) { authMode = authModeButton.dataset.authMode; authPage(); return; }
  const routeButton = event.target.closest("[data-route]");
  if (routeButton) { route = routeButton.dataset.route; render(); return; }
  const newButton = event.target.closest('[data-action="new-batch"]');
  if (newButton) { route = "new-batch"; newBatchForm(newButton.dataset.tank || ""); return; }
  const vesselCleaningButton = event.target.closest("[data-vessel-cleaning]");
  if (vesselCleaningButton) { vesselCleaningDialog(Number(vesselCleaningButton.dataset.vesselCleaning)); return; }
  const batchButton = event.target.closest("[data-open-batch]");
  if (batchButton) { selectedBatchId = batchButton.dataset.openBatch; route = "batch"; render(); return; }
  const batchCsvButton = event.target.closest("[data-export-batch-csv]");
  if (batchCsvButton) { exportBatchCsv(batchCsvButton.dataset.exportBatchCsv); return; }
  const carbonationAdvisorButton = event.target.closest("[data-open-carbonation-advisor]");
  if (carbonationAdvisorButton) {
    const batch = state.batches.find((item) => item.id === carbonationAdvisorButton.dataset.openCarbonationAdvisor);
    if (!batch) return;
    selectedAnalysisBeerId = batch.beerTypeId;
    route = "analytics";
    render();
    return;
  }
  const workItemButton = event.target.closest("[data-open-work-item]");
  if (workItemButton) { workItemDialog(workItemButton.dataset.openWorkItem); return; }
  const actionButton = event.target.closest("[data-batch-action]");
  if (actionButton) {
    actionDialog(actionButton.dataset.batchAction);
    return;
  }
  if (event.target.closest("[data-filter-to-brite]")) { filterToBriteDialog(); return; }
  const finishPackagingButton = event.target.closest("[data-finish-packaging]");
  if (finishPackagingButton) { if(await ensureAcceptedWork(selectedBatchId,"package"))finishPackagingDialog(finishPackagingButton.dataset.finishPackaging); return; }
  const deleteBatchButton = event.target.closest("[data-delete-batch]");
  if (deleteBatchButton) { deleteBatchDialog(deleteBatchButton.dataset.deleteBatch); return; }
  const deleteMeasurementButton = event.target.closest("[data-delete-measurement]");
  if (deleteMeasurementButton) { await deleteMeasurementRecord(deleteMeasurementButton.dataset.deleteMeasurement); return; }
  const editMeasurementButton = event.target.closest("[data-edit-measurement]");
  if (editMeasurementButton) { await editMeasurementDialog(editMeasurementButton.dataset.editMeasurement); return; }
  const batchPdfButton = event.target.closest("[data-export-batch-pdf]");
  if (batchPdfButton) {
    const batch = state.batches.find((item) => item.id === batchPdfButton.dataset.exportBatchPdf);
    const beer = state.beerTypes.find((item) => item.id === batch?.beerTypeId);
    if (!batch || !beer) { alert("Partijas dati PDF atskaitei nav pieejami."); return; }
    const historical = comparableBatches(state.batches, beer.id);
    try { const { openBatchPdfReport } = await import("./batch-report.js"); openBatchPdfReport({ batch, beer, historicalBatches: historical, operators: state.operators }); }
    catch (error) { alert(error.message); }
    return;
  }
  const restoreBatchButton = event.target.closest("[data-restore-batch]");
  if (restoreBatchButton) { await restoreBatch(restoreBatchButton.dataset.restoreBatch); return; }
  const exportBackupButton=event.target.closest("[data-export-backup]");
  if(exportBackupButton){ await createAndDownloadBackup(exportBackupButton.dataset.exportBackup); return; }
  if(event.target.closest("[data-restore-backup]")){ restoreBackupDialog(); return; }
  if(event.target.closest("[data-import-history]")){ document.querySelector("#history-import-file")?.click(); return; }
  if (event.target.closest("[data-reset-brewing-data]")) { resetBrewingDataDialog(); return; }
  if (event.target.closest("[data-show-daily-tasks]")) { showDailyTasks(); return; }
  if (event.target.closest("[data-history-reset]")) { historyQuery = ""; historyBeerTypeId = "all"; historyFrom = ""; historyTo = ""; render(); return; }
  if (event.target.closest("[data-enable-notifications]")) { enableNotifications(); return; }
  if (event.target.closest('[data-action="operators"]')) await operatorDialog();
});

document.addEventListener("change", (event) => {
  if (event.target.closest("#ui-preferences-form")) {
    const form = event.target.form;
    const prefs = { highContrast:form.elements.highContrast.checked, textScale:form.elements.textScale.value, idleLockMinutes:Number(form.elements.idleLockMinutes.value) };
    localStorage.setItem(UI_PREFERENCES_KEY, JSON.stringify(prefs));
    applyUiPreferences();
    resetIdleLockTimer();
  }
  if (event.target.matches("[data-history-query]")) { historyQuery = event.target.value; historyPage(); }
  if (event.target.matches("[data-history-beer]")) { historyBeerTypeId = event.target.value; historyPage(); }
  if (event.target.matches("[data-history-from]")) { historyFrom = event.target.value; historyPage(); }
  if (event.target.matches("[data-history-to]")) { historyTo = event.target.value; historyPage(); }
  if (event.target.matches("[data-analysis-beer]")) {
    selectedAnalysisBeerId = event.target.value;
    render();
  }
  if (event.target.matches("#history-import-file")) {
    importBeerSmithHistoryFile(event.target.files?.[0]);
    event.target.value = "";
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.method === "dialog") return;
  event.preventDefault();
  if (event.target.id === "auth-form") { await submitAuth(event.target); return; }
  if (event.target.id === "onboarding-form") { await submitOnboarding(event.target); return; }
  if (event.target.id === "operator-unlock-form") { await submitOperatorUnlock(event.target); return; }
  if (event.target.id === "batch-form") await submitBatch(event.target);
  if (event.target.id === "measurement-form") await submitMeasurement(event.target);
  if (event.target.id === "calibration-log-form") { await saveCalibrationLog(event.target); return; }
  if (event.target.id === "operator-form") {
    const data = Object.fromEntries(new FormData(event.target));
    const { data: operator, error } = await supabase.rpc("create_operator_with_session", {
      session_token: operatorSessionToken(), operator_name: data.name.trim(), operator_pin: data.pin,
    });
    if (error) { alert(error.message); return; }
    state.operators.push(operator); state = await saveState(state); render();
  }
  if (event.target.id === "change-pin-form") { await changeOperatorPin(event.target); }
  if (event.target.id === "carbonation-advisory-form") { await saveCarbonationAdvisory(event.target); }
});

async function saveCalibrationLog(form) {
  const errorNode = form.querySelector(".form-error");
  if (!isSupabaseConfigured || !navigator.onLine || !operatorSessionToken()) {
    errorNode.textContent = "Kalibrācijas žurnālam vajadzīgs pārbaudīts operatora savienojums.";
    return;
  }
  const data = Object.fromEntries(new FormData(form));
  const calibratedAt = rigaLocalDateTimeToIso(data.calibratedAt.slice(0, 10), Number(data.calibratedAt.slice(11, 13)), Number(data.calibratedAt.slice(14, 16)));
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const { error } = await supabase.rpc("record_co2_calibration_log", {
      session_token: operatorSessionToken(), expected_operator_id: state.activeOperatorId,
      device_name: data.deviceName.trim(), calibrated_at: calibratedAt, calibration_note: data.note.trim(),
    });
    if (error) throw error;
    await refreshRemoteState();
    render();
  } catch (error) {
    errorNode.textContent = `Kalibrāciju neizdevās reģistrēt: ${friendlySyncError(error)}`;
    button.disabled = false;
  }
}

async function saveCarbonationAdvisory(form) {
  if (!navigator.onLine) { alert("Karbonizācijas drošības datus var saglabāt tikai tiešsaistē."); return; }
  const data = Object.fromEntries(new FormData(form));
  const numberOrNull = (value) => value === "" || value == null ? null : Number(value);
  const { data: row, error } = await supabase.rpc("upsert_batch_carbonation_advisory", {
    session_token: operatorSessionToken(), target_batch_id: form.dataset.batchId,
    terminal_gravity: numberOrNull(data.confirmedTerminalGravity), beer_liters: numberOrNull(data.beerVolumeLiters),
    headspace: numberOrNull(data.headspaceLiters), hardware_limit: numberOrNull(data.hardwareMaxBar),
    prv_limit: numberOrNull(data.prvLimitBar), device_limit: numberOrNull(data.deviceLimitBar), co2_method: data.co2MeasurementMethod?.trim() || null,
    basis: data.pressureBasis || null, altitude: numberOrNull(data.altitudeMeters),
    acknowledge_hop_creep: data.hopCreepAcknowledged === "on",
  });
  if (error) { alert(`Datus neizdevās saglabāt: ${friendlySyncError(error)}`); return; }
  state.carbonationAdvisories ||= {};
  state.carbonationAdvisories[form.dataset.batchId] = {
    confirmedTerminalGravity: row.confirmed_terminal_gravity,
    beerVolumeLiters: row.beer_volume_liters == null ? null : Number(row.beer_volume_liters),
    headspaceLiters: row.headspace_liters == null ? null : Number(row.headspace_liters),
    hardwareMaxBar: row.hardware_max_bar == null ? null : Number(row.hardware_max_bar),
    prvLimitBar: row.prv_limit_bar == null ? null : Number(row.prv_limit_bar),
    deviceLimitBar: row.device_limit_bar == null ? null : Number(row.device_limit_bar),
    co2MeasurementMethod: row.co2_measurement_method || null,
    pressureBasis: row.pressure_basis, altitudeMeters: row.altitude_meters == null ? null : Number(row.altitude_meters),
    hopCreepAcknowledged: row.hop_creep_acknowledged,
  };
  state = await saveState(state);
  render();
}

window.addEventListener("online", async () => { await refreshRemoteState(); render(); });
window.addEventListener("offline", render);
window.addEventListener("focus", revalidateOpenOperatorSession);
setInterval(revalidateOpenOperatorSession, 60_000);

async function initializeApp() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch((error) => console.error("Service worker registration failed", error));
  if (!isSupabaseConfigured) { render(); return; }
  const { data, error } = await supabase.auth.getSession();
  if (error) { authPage("Neizdevās pārbaudīt sesiju. Pārbaudi interneta savienojumu.", true); return; }
  authSession = data.session;
  if (authSession) await loadWorkspace(); else authPage();
  supabase.auth.onAuthStateChange((_event, session) => {
    authSession = session;
    if (!session) { clearOperatorSession(); authPage(); }
  });
}

initializeApp();
