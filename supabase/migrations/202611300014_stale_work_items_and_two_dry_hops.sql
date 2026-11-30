-- Routine readings missed over the weekend must not remain as overdue work.
-- A later measurement is evidence that the operational day was covered, so an
-- older open daily-reading reminder can be closed as skipped without inventing
-- a linked measurement record.
with stale_measurements as (
  select w.id,
    case
      when extract(isodow from w.due_at at time zone 'Europe/Riga') in (6,7)
        then 'Brīvdienu politika: rutīnas mērījumi sestdienās un svētdienās netiek veikti.'
      else 'Vēlāks mērījums jau ir saglabāts; iepriekšējais dienas atgādinājums vairs nav vajadzīgs.'
    end as reason
  from public.work_items w
  where w.work_type='measure'
    and w.status in ('todo','accepted','postponed')
    and (
      extract(isodow from w.due_at at time zone 'Europe/Riga') in (6,7)
      or exists (
        select 1 from public.measurements m
        where m.batch_id=w.batch_id
          and m.deleted_at is null
          and (m.measured_at at time zone 'Europe/Riga')::date >= (w.due_at at time zone 'Europe/Riga')::date
      )
    )
)
update public.work_items w
set status='skipped', skipped_at=now(), skip_reason=s.reason
from stale_measurements s
where w.id=s.id;

-- A recipe can require two separate hop additions.  The second target is
-- optional, so every existing one-Dry-Hop beer keeps its current behaviour.
alter type public.process_action_type add value if not exists 'dry_hop_2';
alter table public.beer_types add column if not exists dry_hop_2_gravity smallint;
alter table public.batches add column if not exists dry_hop_2_gravity smallint;
alter table public.beer_types drop constraint if exists beer_types_dry_hop_2_gravity_check;
alter table public.beer_types add constraint beer_types_dry_hop_2_gravity_check
  check (dry_hop_2_gravity is null or (has_dry_hop and dry_hop_2_gravity between 950 and 1200));
alter table public.batches drop constraint if exists batches_dry_hop_2_gravity_check;
alter table public.batches add constraint batches_dry_hop_2_gravity_check
  check (dry_hop_2_gravity is null or (has_dry_hop and dry_hop_2_gravity between 950 and 1200));

-- v5 writes preserve the version already incremented by the main checked
-- writer.  The auxiliary second-hop fields are part of that same operator
-- event, not a second independent edit.
create or replace function public.increment_operational_version()
returns trigger language plpgsql set search_path='' as $$
begin
  if current_setting('app.preserve_operational_version', true)='on' then
    new.version := old.version;
  else
    new.version := old.version + 1;
  end if;
  return new;
end $$;

-- The original work writer deliberately lists accepted process types.  Extend
-- it for the distinct second Dry Hop action while retaining all other checks.
create or replace function public.sync_operator_work_event(
  session_token text, expected_operator_id uuid, entity_type text, operation_type text,
  payload jsonb, expected_version integer, change_reason text,
  target_work_item_id uuid, work_item_expected_version integer
) returns void language plpgsql security definer set search_path='' as $$
declare
  acting_operator uuid := public.validate_operator_session(session_token);
  target_brewery uuid := public.current_brewery_id();
  item public.work_items%rowtype;
  measurement_id uuid;
  action_id uuid;
  packaging_id uuid;
  actual_action_type text;
begin
  if acting_operator is null or acting_operator <> expected_operator_id then raise exception 'Operator session invalid or expired'; end if;
  select * into item from public.work_items w where w.id=target_work_item_id and w.brewery_id=target_brewery for update;
  if item.id is null then raise exception 'Darbs nav atrasts'; end if;
  if item.status <> 'accepted' then raise exception 'Darbs vispirms jāpieņem'; end if;
  if item.version <> work_item_expected_version then raise exception 'VERSION_CONFLICT: task server %, device %',item.version,work_item_expected_version; end if;

  if entity_type='processBundle' then
    measurement_id := nullif(payload->'measurement'->'item'->>'id','')::uuid;
    action_id := nullif(payload->'action'->'item'->>'id','')::uuid;
    actual_action_type := payload->'action'->'item'->>'action_type';
    if item.work_type <> actual_action_type or item.work_type not in ('spund','dry_hop','dry_hop_2','cool') then raise exception 'Darbības veids neatbilst pieņemtajam darbam'; end if;
  elsif entity_type='measurement' then
    measurement_id := nullif(payload->'item'->>'id','')::uuid;
    if item.work_type <> 'measure' then raise exception 'Mērījums neatbilst pieņemtajam darbam'; end if;
  elsif entity_type='packagingRun' then
    packaging_id := nullif(payload->'item'->>'id','')::uuid;
    if item.work_type not in ('filter','package') then raise exception 'Pildīšanas cikls neatbilst pieņemtajam darbam'; end if;
    if item.work_type='filter' and operation_type <> 'create' then raise exception 'Filtrēšanas darbam vajag jaunu filtrēšanas ierakstu'; end if;
    if item.work_type='package' and operation_type <> 'update' then raise exception 'Pildīšanas darbam vajag pildīšanas ierakstu'; end if;
  elsif entity_type='packagingCompletion' then
    packaging_id := nullif(payload->'packaging'->'item'->>'id','')::uuid;
    action_id := nullif(payload->'action'->'item'->>'id','')::uuid;
    if item.work_type <> 'package' then raise exception 'Pildīšana neatbilst pieņemtajam darbam'; end if;
  else
    raise exception 'Šo izmaiņu nevar sasaistīt ar procesa darbu';
  end if;

  perform public.sync_operator_event_v2(session_token,expected_operator_id,entity_type,operation_type,payload,expected_version,change_reason);
  if measurement_id is not null and not exists(select 1 from public.measurements m where m.id=measurement_id and m.batch_id=item.batch_id and m.deleted_at is null) then raise exception 'Mērījuma pierādījums nav saglabāts'; end if;
  if action_id is not null and not exists(select 1 from public.process_actions a where a.id=action_id and a.batch_id=item.batch_id and a.deleted_at is null) then raise exception 'Darbības pierādījums nav saglabāts'; end if;
  if packaging_id is not null and not exists(select 1 from public.packaging_runs p where p.id=packaging_id and p.batch_id=item.batch_id and p.deleted_at is null) then raise exception 'Pildīšanas pierādījums nav saglabāts'; end if;

  perform set_config('app.operator_id',acting_operator::text,true);
  update public.work_items set status='completed',completed_by=acting_operator,completed_at=now(),
    linked_measurement_id=measurement_id,linked_action_id=action_id,linked_packaging_run_id=packaging_id where id=item.id;
  insert into public.work_item_events(work_item_id,brewery_id,operator_id,event_type,previous_status,new_status,details)
  values(item.id,target_brewery,acting_operator,'completed',item.status,'completed',jsonb_build_object('measurement_id',measurement_id,'action_id',action_id,'packaging_run_id',packaging_id));
end $$;

create or replace function public.sync_operator_event_v5(session_token text, expected_operator_id uuid, entity_type text, operation_type text,
  payload jsonb, expected_version integer default 0, change_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  target_brewery uuid := public.current_brewery_id();
  beer jsonb;
  batch jsonb;
begin
  perform public.sync_operator_event_v4(session_token,expected_operator_id,entity_type,operation_type,payload,expected_version,change_reason);
  if entity_type='batch' then beer:=payload->'beer'; batch:=payload->'batch';
  elsif entity_type in ('processBundle','packagingCompletion') then beer:=payload->'batch'->'beer'; batch:=payload->'batch'->'item';
  else return;
  end if;
  perform set_config('app.preserve_operational_version','on',true);
  update public.beer_types set dry_hop_2_gravity=nullif(beer->>'dry_hop_2_gravity','')::smallint
    where id=(beer->>'id')::uuid and brewery_id=target_brewery
      and dry_hop_2_gravity is distinct from nullif(beer->>'dry_hop_2_gravity','')::smallint;
  update public.batches set dry_hop_2_gravity=nullif(batch->>'dry_hop_2_gravity','')::smallint
    where id=(batch->>'id')::uuid and brewery_id=target_brewery
      and dry_hop_2_gravity is distinct from nullif(batch->>'dry_hop_2_gravity','')::smallint;
end $$;

create or replace function public.sync_operator_work_event_v5(session_token text, expected_operator_id uuid, entity_type text, operation_type text,
  payload jsonb, expected_version integer, change_reason text, target_work_item_id uuid, work_item_expected_version integer)
returns void language plpgsql security definer set search_path='' as $$
declare
  target_brewery uuid := public.current_brewery_id();
  beer jsonb;
  batch jsonb;
begin
  perform public.sync_operator_work_event_v4(session_token,expected_operator_id,entity_type,operation_type,payload,expected_version,change_reason,target_work_item_id,work_item_expected_version);
  if entity_type='batch' then beer:=payload->'beer'; batch:=payload->'batch';
  elsif entity_type in ('processBundle','packagingCompletion') then beer:=payload->'batch'->'beer'; batch:=payload->'batch'->'item';
  else return;
  end if;
  perform set_config('app.preserve_operational_version','on',true);
  update public.beer_types set dry_hop_2_gravity=nullif(beer->>'dry_hop_2_gravity','')::smallint
    where id=(beer->>'id')::uuid and brewery_id=target_brewery
      and dry_hop_2_gravity is distinct from nullif(beer->>'dry_hop_2_gravity','')::smallint;
  update public.batches set dry_hop_2_gravity=nullif(batch->>'dry_hop_2_gravity','')::smallint
    where id=(batch->>'id')::uuid and brewery_id=target_brewery
      and dry_hop_2_gravity is distinct from nullif(batch->>'dry_hop_2_gravity','')::smallint;
end $$;

revoke all on function public.sync_operator_event_v5(text,uuid,text,text,jsonb,integer,text),
  public.sync_operator_work_event_v5(text,uuid,text,text,jsonb,integer,text,uuid,integer) from public;
grant execute on function public.sync_operator_event_v5(text,uuid,text,text,jsonb,integer,text),
  public.sync_operator_work_event_v5(text,uuid,text,text,jsonb,integer,text,uuid,integer) to authenticated;
