import { readMeasurementDraft, writeMeasurementDraft } from './store.js';

const pending = new Map();
const snapshots = new Map();

export function measurementDraftKey({ breweryId, dataVersion, operatorId, batchId }) {
  if (!operatorId || !batchId) throw new Error('Melnrakstam nav operatora vai partijas.');
  return `measurement-draft:${JSON.stringify([breweryId || 'local', dataVersion ?? null, operatorId, batchId])}`;
}

export function saveMeasurementDraft(key, value) {
  // Serialize writes and deletion: an earlier slow write must not resurrect
  // a draft after a successful measurement save.
  snapshots.set(key, value);
  const next = (pending.get(key) || Promise.resolve()).catch(() => {}).then(() => writeMeasurementDraft(key, value));
  pending.set(key, next);
  next.finally(() => {
    if (pending.get(key) === next) pending.delete(key);
    if (snapshots.get(key) === value) snapshots.delete(key);
  }).catch(() => {});
  return next;
}

export function snapshotMeasurementForm(form) {
  const values = {};
  for (const [key, value] of new FormData(form)) {
    if (key === 'actionTypes') (values.actionTypes ||= []).push(value);
    else values[key] = value;
  }
  return { values, updatedAt: new Date().toISOString() };
}

export function clearMeasurementDraft(key) { return saveMeasurementDraft(key, null); }

export async function flushMeasurementDraft(form) {
  if (!form.dataset.draftKey) return;
  await saveMeasurementDraft(form.dataset.draftKey, snapshotMeasurementForm(form));
}

export function mountMeasurementDraft(form, scope) {
  const key = measurementDraftKey(scope);
  form.dataset.draftKey = key;
  const status = document.createElement('div');
  status.className = 'draft-status full';
  status.setAttribute('role', 'status');
  status.innerHTML = '<span>Melnraksts saglabājas šajā ierīcē.</span><button type="button" class="text-button" hidden>Notīrīt melnrakstu</button>';
  form.prepend(status);
  const message = status.querySelector('span');
  const discard = status.querySelector('button');
  let edited = false;
  let revision = 0;
  const changed = () => {
    edited = true;
    const currentRevision = ++revision;
    discard.hidden = false;
    message.textContent = 'Saglabā melnrakstu…';
    saveMeasurementDraft(key, snapshotMeasurementForm(form)).then(() => {
      if (currentRevision === revision) message.textContent = 'Melnraksts saglabāts šajā ierīcē — mērījums vēl nav iesniegts.';
    }).catch(() => {
      if (currentRevision === revision) message.textContent = 'Melnrakstu neizdevās saglabāt. Neaizver formu, kamēr nav saglabāts mērījums.';
    });
  };
  form.addEventListener('input', changed);
  form.addEventListener('change', changed);
  discard.addEventListener('click', async () => {
    if (!confirm('Notīrīt tikai šī operatora neiesniegto mērījuma melnrakstu? Saglabātie mērījumi nemainīsies.')) return;
    edited = true;
    revision++;
    try {
      await clearMeasurementDraft(key);
      form.reset();
      discard.hidden = true;
      message.textContent = 'Melnraksts notīrīts. Saglabātie mērījumi nav mainīti.';
    } catch { message.textContent = 'Melnrakstu neizdevās notīrīt; ievade saglabāta formā.'; }
  });
  const load = snapshots.has(key) ? Promise.resolve(snapshots.get(key)) : readMeasurementDraft(key);
  load.then((draft) => {
    if (!draft?.values || edited || !form.isConnected) return;
    for (const input of form.elements) {
      if (!input.name) continue;
      if (input.type === 'checkbox') input.checked = (draft.values[input.name] || []).includes(input.value);
      else if (Object.hasOwn(draft.values, input.name)) input.value = draft.values[input.name];
    }
    message.textContent = 'Atjaunots neiesniegts melnraksts. Pārbaudi datumu un vērtības pirms saglabāšanas.';
    discard.hidden = false;
  }).catch(() => { if (!edited) message.textContent = 'Neizdevās nolasīt melnrakstu. Jaunā ievade netiks aizstāta.'; });
}
