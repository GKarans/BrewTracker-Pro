import {expect, it, vi, afterEach} from 'vitest';
import {prepareGroup, projectGroup, normalizeReading} from '../src/measurement-group.js';
import {archiveRejected} from '../src/measurement-drafts.js';
import {syncEvent} from '../src/sync.js';
import {supabase} from '../src/supabase.js';
import {readMeasurementDraft,writeMeasurementDraft} from '../src/store.js';

vi.mock('../src/store.js',()=>{
  const keys=new Map();
  return {readMeasurementDraft:async k=>keys.get(k),writeMeasurementDraft:async(k,v)=>keys.set(k,v)};
});
vi.mock('../src/supabase.js',()=>({supabase:{rpc:vi.fn()}}));
afterEach(()=>vi.unstubAllGlobals());
const batch={id:'b',brewDate:'2025-01-01',status:'active',version:1,actions:[],measurements:[],hasDryHop:true};
const state={activeOperatorId:'op',batches:[batch],workItems:['spund','dry_hop','cool'].map(type=>({type,id:type,batchId:'b',version:1,status:'accepted'}))};
const reading={id:'m',measuredAt:'2025-01-02T06:00Z',gravity:1015,ph:4.3,temperature:17,pressure:0};
const actions=state.workItems.map(({type},i)=>({type,performedAt:'2025-01-02T'+(10+i)+':00Z'}));
it('retains one observation and three separate action times without touching the previous state',()=>{
  const group=prepareGroup(state,batch,reading,actions);
  const local=projectGroup(state,group);
  expect(local.batches[0].measurements).toHaveLength(1);
  expect(local.batches[0].actions.map(a=>a.performedAt)).toEqual(actions.map(a=>a.performedAt));
  expect(local.workItems.every(w=>w.linkedMeasurementId==='m')).toBe(true);
  expect(batch.measurements).toHaveLength(0);
  expect(()=>prepareGroup(state,batch,reading,[actions[0],actions[0]])).toThrow();
  expect(()=>prepareGroup(state,batch,reading,[{type:'cool',performedAt:'2024-01-01'}])).toThrow();
});
it('does not throw on an absent optional action list and rejects an invalid projection envelope clearly',()=>{
  const group=prepareGroup(state,batch,reading,undefined);
  expect(group.payload.actions).toEqual([]);
  expect(projectGroup(state,group).batches[0].measurements).toHaveLength(1);
  expect(()=>projectGroup(state,{batchId:'b'})).toThrow('dati nav derīgi');
});
it('links a later action without copying a reading',()=>{
  const next=projectGroup(state,prepareGroup(state,batch,reading,[]));
  const live=next.batches[0];
  const event=prepareGroup(next,live,live.measurements[0],actions,true);
  expect(event.payload.reading).toBeUndefined();
  expect(projectGroup(next,event).batches[0].measurements).toEqual(live.measurements);
});
it('sends an immutable queue envelope with the same nonce on retry',async()=>{
  const event={...prepareGroup(state,batch,reading,actions),id:'retry'};
  vi.stubGlobal('navigator',{onLine:false});
  expect(await syncEvent({},event,'t','token')).toBe(false);
  vi.stubGlobal('navigator',{onLine:true});
  supabase.rpc.mockResolvedValueOnce({error:new Error('timeout')}).mockResolvedValueOnce({data:null});
  await expect(syncEvent({},event,'t','token')).rejects.toThrow('timeout');
  await syncEvent({},event,'t','token');
  expect(supabase.rpc.mock.calls[0]).toEqual(supabase.rpc.mock.calls[1]);
  expect(supabase.rpc.mock.calls[0][1]).toMatchObject({request_id:'retry',payload:{measurement:{gravity:1015,pressure_bar:0}}});
});
it('archives a rejected request once without changing newer input',async()=>{
  const event={...prepareGroup(state,batch,reading,actions),id:'req',draftKey:'scope',draft:{values:{gravity:'1015'}}};
  await writeMeasurementDraft('scope',{values:{gravity:'1010'}});
  await archiveRejected(event,'conflict');
  await archiveRejected(event,'conflict');
  expect(await readMeasurementDraft('scope')).toEqual({values:{gravity:'1010'}});
  expect(await readMeasurementDraft('rejected:scope')).toEqual([{...event,reason:'conflict'}]);
});
it('normalizes SG and decimal commas and requires a method for measured CO2',()=>{
  const input={gravity:'1,015',temperature:'17,1',ph:'4,3'};
  expect(normalizeReading({...input})).toMatchObject({gravity:'1015',ph:'4.3',temperature:'17.1',pressure:''});
  expect(()=>normalizeReading({...input,co2Vol:'2,4'})).toThrow(/metodi/);
});
