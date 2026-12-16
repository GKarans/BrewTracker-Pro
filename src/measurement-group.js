import { measurementWorkFields, sortMeasurements, rigaDateKey } from './record-entry.js';
import { normalizeDecimalInput } from './numeric-input.js';

export function normalizeReading(data) {
  for (const key of ['gravity','ph','temperature','pressure','co2Vol']) {
    const raw = normalizeDecimalInput(data[key]);
    if ((!raw && ['gravity','ph','temperature'].includes(key)) || (raw && !/^-?\d+(\.\d+)?$/.test(raw)))
      throw new Error('Pārbaudi skaitļus un decimālatdalītājus.');
    data[key] = raw;
  }
  if (/^[01]\.\d{3}$/.test(data.gravity)) data.gravity = String(Math.round(Number(data.gravity)*1000));
  if (data.co2Vol && !data.co2MeasurementMethod?.trim()) throw new Error('Norādi CO₂ mērīšanas metodi.');
  return data;
}

export function prepareGroup(state,batch,reading,entries,existing=false) {
  if (!state || !batch || !reading || typeof reading !== 'object') throw new Error('Mērījuma dati nav pieejami.');
  entries = Array.isArray(entries) ? entries : [];
  const operatorId = state.activeOperatorId;
  const time = Date.parse(reading.measuredAt);
  if (!operatorId || batch.status==='finished' || !Number.isFinite(time) || time>Date.now() || rigaDateKey(reading.measuredAt)<batch.brewDate)
    throw new Error('Pārbaudi partiju un mērījuma laiku.');
  if (existing && (!entries.length || !Array.isArray(batch.measurements) || !batch.measurements.includes(reading))) throw new Error('Mērījums nav pieejams.');
  const actions = [];
  let status = batch.status;
  for (const {type,performedAt} of entries) {
    const at = Date.parse(performedAt);
    const all = [...(Array.isArray(batch.actions) ? batch.actions : []),...actions];
    if (!Number.isFinite(at) || at<time || at>Date.now()) throw new Error('Darbības laiks jānorāda no mērījuma brīža līdz šim brīdim.');
    if (!['spund','dry_hop','dry_hop_2','cool'].includes(type) || all.some(a=>a.type===type)) throw new Error('Darbība jau saglabāta vai nav pieejama.');
    if (type.startsWith('dry_hop') && !batch.hasDryHop) throw new Error('Šai partijai nav Dry Hop.');
    if (type==='dry_hop_2' && (batch.dryHop2Gravity==null || !all.some(a=>a.type==='dry_hop' && Date.parse(a.performedAt)<=at)))
      throw new Error('Pirms Dry Hop 2 vajadzīgs Dry Hop 1.');
    const work = state.workItems.find(w=>w.batchId===batch.id && w.type===type);
    if (work && !['accepted','todo','postponed'].includes(work.status)) throw new Error('Darbs ir noslēgts.');
    actions.push({id:crypto.randomUUID(),type,performedAt,workId:work?.id ?? crypto.randomUUID(),
      workVersion:work?.version ?? 0,accept:work?.status!=='accepted',note:existing?'':reading.note});
    if (type==='cool') status='cooling';
    else if (type.startsWith('dry_hop') && status==='active') status='dry_hop';
  }
  const task = existing ? {} : measurementWorkFields(state.workItems,batch.id,reading.measuredAt);
  const payload = { batchId:batch.id, version:batch.version, actions, ...task,
    ...(existing ? {existingId:reading.id,measurementVersion:reading.version} : {reading:structuredClone(reading)}) };
  return {entity:'measurementGroup',operation:'apply',batchId:batch.id,measurementId:reading.id,operatorId,payload,status};
}

// Apply to a detached copy so a failed IndexedDB transaction cannot alter the live form.
export function projectGroup(state,event) {
  if (!event?.payload || !Array.isArray(state?.batches)) throw new Error('Mērījuma darbību dati nav derīgi.');
  const next=structuredClone(state);
  const batch=next.batches.find(b=>b.id===event.batchId);
  if (!batch) throw new Error('Partija nav pieejama mērījuma saglabāšanai.');
  batch.measurements=Array.isArray(batch.measurements) ? batch.measurements : [];
  batch.actions=Array.isArray(batch.actions) ? batch.actions : [];
  next.workItems=Array.isArray(next.workItems) ? next.workItems : [];
  const {reading,existingId,workItemId}=event.payload;
  const actions=Array.isArray(event.payload.actions) ? event.payload.actions : [];
  const proof=reading || batch.measurements.find(m=>m.id===existingId);
  if (reading) batch.measurements=sortMeasurements([...(Array.isArray(batch.measurements) ? batch.measurements : []),{...reading,version:1}]);
  for (const action of actions) {
    const {gravity,ph,temperature,pressure}=proof;
    if (action.workVersion===0) next.workItems.push({id:action.workId,batchId:batch.id,type:action.type,
      version:1,dueAt:action.performedAt,occurrenceKey:batch.id+":"+action.type,label:action.type});
    batch.actions.push({...action,gravity,ph,temperature,pressure,operatorId:event.operatorId,version:1});
  }
  if (batch.status!==event.status) { batch.status=event.status; batch.version++; }
  for(const w of Array.isArray(next.workItems) ? next.workItems : []) {
    const action=actions.find(a=>a.workId===w.id);
    if(action?.accept) Object.assign(w,{acceptedBy:event.operatorId,acceptedAt:new Date().toISOString(),version:w.version+1});
    if(action || w.id===workItemId) Object.assign(w,{status:'completed',linkedMeasurementId:proof.id,
      linkedActionId:action?.id || null,completedBy:event.operatorId,completedAt:new Date().toISOString(),version:w.version+1});
  }
  return next;
}
