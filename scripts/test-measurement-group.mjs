import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite({ extensions: { pgcrypto } })
const sql = async query => {
  try { return await db.exec(query) }
  catch(e) { console.error(e.message,e.detail,e.where,query.slice(Math.max(0,e.position-60),Number(e.position)+80)); process.exit(1) }
}
await sql(`create role anon; create role authenticated; create role service_role;
create schema auth; create schema extensions; create extension pgcrypto schema extensions;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;`)
for(const file of readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort()) {

  await sql(readFileSync('supabase/migrations/'+file,'utf8'))
}

const uid = () => crypto.randomUUID()
const [tenant,actor,tank,beer,batchId,reading,spund,hop,cool,nonce] = Array.from({length:10},uid)
await sql(`
insert into auth.users values(auth.uid());
insert into public.breweries(id,name,auth_user_id) values('${tenant}','Test',auth.uid());
insert into public.operators(id,brewery_id,name,pin_hash) values('${actor}','${tenant}','Operator',extensions.crypt('1234',extensions.gen_salt('bf')));
select set_config('app.operator_id','${actor}',true);
insert into public.fermenters(id,brewery_id,number,capacity_tons) values('${tank}','${tenant}',1,4);
insert into public.beer_types(id,brewery_id,name,og_target,fg_target,spund_gravity,has_dry_hop,dry_hop_gravity,cooling_gravity,co2_target)
values('${beer}','${tenant}','Synthetic',1050,1010,1020,true,1015,1010,2.4);
insert into public.batches(id,brewery_id,beer_type_id,fermenter_id,batch_number,brew_year,sequence_number,volume_tons,brew_date,og_target,fg_target,spund_gravity,has_dry_hop,dry_hop_gravity,cooling_gravity,co2_target,created_by)
values('${batchId}','${tenant}','${beer}','${tank}','26011',26,1,4,'2026-01-01',1050,1010,1020,true,1015,1010,2.4,'${actor}');
insert into public.work_items(id,brewery_id,batch_id,occurrence_key,work_type,label,due_at,status,accepted_by,accepted_at)
select id::uuid,'${tenant}','${batchId}',kind,kind,kind,now(),'accepted','${actor}',now()
from (values ('${spund}','spund'),('${hop}','dry_hop'),('${cool}','cool')) t(id,kind);`)
const token=(await db.query(`select session_token from public.create_operator_session('${actor}','1234')`)).rows[0].session_token
await assert.rejects(db.query("select public.record_co2_calibration_log($1,$2,$3,$4,$5)",["invalid",actor,"CBox","2026-01-02T08:00:00Z","bad token"]),/session/i)
await db.exec("set role authenticated")
const calibration=(await db.query("select public.record_co2_calibration_log($1,$2,$3,$4,$5) id",[token,actor,"CBox","2026-01-02T08:00:00Z","synthetic calibration"])).rows[0].id
await db.exec("reset role")
const calibrationAudit=(await db.query("select operator_id,table_name,new_data from audit_log where id=$1",[calibration])).rows[0]
assert.equal(calibrationAudit.operator_id,actor)
assert.equal(calibrationAudit.table_name,"co2_calibration")
assert.equal(calibrationAudit.new_data.device_name,"CBox")
assert.equal(calibrationAudit.new_data.note,"synthetic calibration")
const action=(type,workId,hour)=>({id:uid(),type,workId,workVersion:1,performedAt:'2026-01-02T'+hour+':00:00Z'})
const payload={batchId,version:1,measurement:{id:reading,batch_id:batchId,measured_at:'2026-01-02T08:00:00Z',gravity:1015,ph:4.3,temperature_c:17,pressure_bar:0,co2_vol:2.1,co2_measurement_method:'CBox'},
actions:[action('spund',spund,10),action('dry_hop',hop,11)]}
const save=(data,id=uid(),who=actor,key=token)=>db.query('select public.save_measurement_group($1,$2,$3,$4)',[key,who,id,JSON.stringify(data)]).catch(e=>{throw new Error(e.message+' '+e.where)})
const counts=async()=> (await db.query(`select (select count(*) from measurements) m,(select count(*) from process_actions) a,(select count(*) from measurement_receipts) r,(select count(*) from work_items where status='completed') w`)).rows[0]
await assert.rejects(save(payload,uid(),uid()),/session/i)
await assert.rejects(save(payload,uid(),actor,'invalid'),/session/i)
await assert.rejects(save({...payload,batchId:uid()}),/akt/)
await db.exec('begin')
await db.exec("create or replace function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000002'::uuid$$")
await assert.rejects(save(payload),/session|Authentication|akt/i)
await db.exec('rollback')
await assert.rejects(save({...payload,version:null}),/VERSION_CONFLICT/)
await assert.rejects(save({...payload,actions:[action('dry_hop_2',hop,11)]}),/Invalid DH2/)
await assert.rejects(save({...payload,actions:[payload.actions[0],action('cool',hop,12)]}),/VERSION_CONFLICT/)
await assert.rejects(save({...payload,actions:[payload.actions[0],action('bad',hop,12)]}),/Invalid action/)
assert.deepEqual(await counts(),{m:0,a:0,r:0,w:0})
await assert.rejects(save({...payload,measurement:{...payload.measurement,co2_measurement_method:''}}),/Invalid measurement/)
await assert.rejects(save({...payload,measurement:{...payload.measurement,pressure_bar:3}}),/2 bar/)
await assert.rejects(save({...payload,actions:[{...action('spund',spund,10),performedAt:'2026-01-02T07:00Z'}]}),/Invalid action/)
await db.exec('set role anon')
await assert.rejects(save(payload),/permission denied/)
await db.exec('reset role')
await db.exec('begin')
await db.query("delete from work_items where id=$1",[cool])
await db.query("update work_items set status='todo' where id=$1",[hop])
const {version}=(await db.query('select version from work_items where id=$1',[hop])).rows[0]
const triple={...payload,actions:[payload.actions[0],{...payload.actions[1],accept:true,workVersion:version},
  {...action('cool',cool,12),accept:true,workVersion:0}]}
await db.exec('set local role authenticated')
await save(triple,nonce)
await save(triple,nonce)
await db.exec('reset role')
assert.deepEqual(await counts(),{m:1,a:3,r:1,w:3})
assert.equal((await db.query("select count(*) n from work_item_events where event_type='completed'")).rows[0].n,3)
await db.exec('rollback')
await save(payload,nonce)
await save(payload,nonce)
await assert.rejects(save({...payload,actions:[]},nonce),/reused/)
assert.deepEqual(await counts(),{m:1,a:2,r:1,w:2})
const existing={batchId,version:2,existingId:reading,measurementVersion:1,actions:[action('cool',cool,12)]}
await assert.rejects(save({...existing,existingId:uid()}),/VERSION_CONFLICT/)
await save(existing)
assert.deepEqual(await counts(),{m:1,a:3,r:2,w:3})
assert.deepEqual((await db.query(`select extract(hour from performed_at at time zone 'UTC')::int h from process_actions join work_items on linked_action_id=process_actions.id join measurements m on m.id=linked_measurement_id where m.co2_measurement_method='CBox' order by h`)).rows.map(x=>x.h),[10,11,12])
const edit = (version, reason, key = token) => db.query(
  "select public.edit_measurement_with_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
  [key,reading,version,reason,"2026-01-02T08:30:00Z",1016,4.2,17,0,2.1,"CBox","Synthetic correction"]
)
await assert.rejects(edit(1,""),/paskaidrojumu/)
await assert.rejects(edit(1,"test","invalid"),/session/i)
await db.exec("set role authenticated")
await edit(1,"synthetic versioned correction")
await assert.rejects(edit(1,"stale version"),/VERSION_CONFLICT/)
await db.exec("reset role")
const edited=(await db.query("select id,gravity,version from measurements where id=$1",[reading])).rows[0]
assert.deepEqual(edited,{id:reading,gravity:1016,version:2})
assert.equal((await db.query("select count(*) n from work_items where linked_measurement_id=$1",[reading])).rows[0].n,3)
const logged=(await db.query("select operator_id,old_data,new_data from audit_log where table_name='measurements' and row_id=$1 and reason=$2",[reading,"synthetic versioned correction"])).rows[0]
assert.equal(logged.operator_id,actor)
assert.equal(logged.old_data.gravity,1015)
assert.equal(logged.new_data.gravity,1016)
await db.query("select public.delete_measurement_with_session($1,$2,2,'test correction')",[token,reading])
await assert.rejects(save({...existing,version:3}),/VERSION_CONFLICT/)
const correction={batchId,version:3,measurement:{...payload.measurement,id:uid(),gravity:1014},actions:[]}
await save(correction)
assert.deepEqual((await db.query("select gravity from measurements where deleted_at is null")).rows,[{gravity:1014}])
assert.equal((await counts()).a,3)
await db.close()
console.log('Atomic group regression passed')
