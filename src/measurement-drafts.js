import { readMeasurementDraft, writeMeasurementDraft } from './store.js';

const pending = new Map();
const snapshots = new Map();
const arrayOrEmpty = (value) => Array.isArray(value) ? value : [];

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
  const submitted = snapshotMeasurementForm(form);
  await saveMeasurementDraft(form.dataset.draftKey, submitted);
  return submitted;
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
    form.dataset.revision=String(revision);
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
    applyValues(form,draft.values);
    form.dispatchEvent(new Event("draft-loaded"));
    message.textContent = 'Atjaunots neiesniegts melnraksts. Pārbaudi datumu un vērtības pirms saglabāšanas.';
    discard.hidden = false;
  }).catch(() => { if (!edited) message.textContent = 'Neizdevās nolasīt melnrakstu. Jaunā ievade netiks aizstāta.'; });
}

export async function archiveRejected(event, reason) {
  if (event.entity !== 'measurementGroup') return;
  const key = 'rejected:' + event.draftKey;
  const entries = arrayOrEmpty(await readMeasurementDraft(key));
  if (!entries.some(entry=>entry.id===event.id))
    await writeMeasurementDraft(key,[...entries,{...event,reason}]);
}

export async function showRejected(form, reopen) {
  const key = 'rejected:' + form.dataset.draftKey;
  const entries = arrayOrEmpty(await readMeasurementDraft(key));
  for (const event of entries) {
    if (!event || typeof event !== 'object') continue;
    const box=document.createElement('details');
    box.className='full';
    const title=document.createElement('summary');
    title.textContent='Noraidīts ieraksts · '+new Date(event.createdAt).toLocaleString('lv-LV');
    const info=document.createElement('p');
    const payload = event.payload && typeof event.payload === 'object' ? event.payload : {};
    const reading=payload.reading;
    const actions=arrayOrEmpty(payload.actions);
    info.textContent=[event.reason, reading && [reading.measuredAt,reading.gravity,'pH '+reading.ph,reading.temperature+' °C',
      (reading.pressure??'—')+' bar',(reading.co2Vol??'—')+' vol',reading.co2MeasurementMethod,reading.note].join(' · '),
      ...actions.map(a=>a.type+' '+new Date(a.performedAt).toLocaleString('lv-LV'))].filter(Boolean).join(' · ');
    const restore=document.createElement('button');
    restore.type='button';
    restore.className='secondary';
    restore.textContent=reading?'Atjaunot tukšā formā':'Pārskatīt darbību';
    restore.onclick=async()=>{
      if (!reading) return reopen(actions[0],event.measurementId);
      const revision=form.dataset.revision;
      if (await readMeasurementDraft(form.dataset.draftKey) || snapshots.get(form.dataset.draftKey) || !discardedOrEmpty(form)
          || revision!==form.dataset.revision || !form.isConnected || form.inert) {
        alert('Saglabā vai notīri pašreizējo melnrakstu pirms atjaunošanas.');
        return;
      }
      form.reset();
      applyValues(form,event.draft?.values);
      form.dispatchEvent(new Event('input',{bubbles:true}));
    };
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='text-button';
    remove.textContent='Dzēst no atkopšanas žurnāla';
    remove.onclick=async()=>{
      if (!confirm('Dzēst tikai šo noraidīto ierakstu no ierīces?')) return;
      await writeMeasurementDraft(key,arrayOrEmpty(await readMeasurementDraft(key)).filter(e=>e?.id!==event.id));
      box.remove();
    };
    box.append(title,info,restore,remove);
    form.prepend(box);
  }
}

function applyValues(form,values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return;
  for (const input of form.elements) {
    if (!input.name || input.disabled) continue;
    if (input.type==='checkbox') input.checked=(values[input.name]||[]).includes(input.value);
    else if (Object.hasOwn(values,input.name)) input.value=values[input.name];
  }
}

function discardedOrEmpty(form) {
  return [...form.elements].every(el=>!el.name || el.name==='measuredAt' ||
    (el.type==='checkbox' ? !el.checked : !el.value));
}
