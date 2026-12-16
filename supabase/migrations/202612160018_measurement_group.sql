-- One receipt and all evidence commit together. Never upsert a previous reading.
create table public.measurement_receipts (
  brewery_id uuid references public.breweries on delete cascade,
  nonce uuid not null, actor uuid not null, fingerprint bytea not null,
  primary key (brewery_id,nonce)
);
alter table public.measurement_receipts enable row level security;
revoke all on public.measurement_receipts from public,anon,authenticated;

create function public.save_measurement_group(session_token text, expected_operator_id uuid, request_id uuid, payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  op uuid := public.validate_operator_session(session_token);
  tenant uuid := public.current_brewery_id();
  digest_value bytea := sha256(convert_to(payload::text,'UTF8'));
  b public.batches%rowtype;
  m public.measurements%rowtype;
  x jsonb := payload->'measurement';
  a jsonb;
  moment timestamptz;
  dh1 timestamptz;
  stage public.batch_status;
  task_version integer;
begin
  if op is null or tenant is null or op is distinct from expected_operator_id then
    raise exception 'Operator session invalid or expired';
  end if;
  insert into public.measurement_receipts values(tenant,request_id,op,digest_value)
    on conflict do nothing;
  if not found then
    if exists(select from public.measurement_receipts r where r.brewery_id=tenant
      and r.nonce=request_id and r.actor=op and r.fingerprint=digest_value) then return; end if;
    raise exception 'Request ID reused';
  end if;
  select * into b from public.batches where id=(payload->>'batchId')::uuid
    and brewery_id=tenant and deleted_at is null and status<>'finished' for update;
  if not found then raise exception 'Partija nav aktīva'; end if;
  if b.version is distinct from (payload->>'version')::integer then raise exception 'VERSION_CONFLICT: batch'; end if;
  if jsonb_typeof(payload->'actions') is distinct from 'array' or jsonb_array_length(payload->'actions')>4
    or (payload ? 'existingId') = (payload ? 'measurement') then raise exception 'Invalid group'; end if;
  perform set_config('app.operator_id',op::text,true);
  if payload ? 'existingId' then
    select * into m from public.measurements where id=(payload->>'existingId')::uuid
      and batch_id=b.id and deleted_at is null for update;
    if not found or m.version is distinct from (payload->>'measurementVersion')::integer
      or jsonb_array_length(payload->'actions')=0 then raise exception 'VERSION_CONFLICT: measurement'; end if;
  else
    if x->>'gravity' is null or x->>'ph' is null or x->>'temperature_c' is null
      or (x->>'co2_vol' is not null and nullif(trim(x->>'co2_measurement_method'),'') is null)
      or (x->>'batch_id')::uuid is distinct from b.id then raise exception 'Invalid measurement'; end if;
    perform public.set_measurement_anomaly_context(jsonb_build_object('item', x || jsonb_build_object('action_type',payload->'actions'->-1->>'type')));
    perform set_config('app.co2_measurement_method',coalesce(x->>'co2_measurement_method',''),true);
    insert into public.measurements(id,client_id,batch_id,operator_id,measured_at,gravity,ph,temperature_c,pressure_bar,co2_vol,note)
      values((x->>'id')::uuid,(x->>'id')::uuid,b.id,op,(x->>'measured_at')::timestamptz,
        (x->>'gravity')::smallint,(x->>'ph')::numeric,(x->>'temperature_c')::numeric,
        (x->>'pressure_bar')::numeric,(x->>'co2_vol')::numeric,x->>'note') returning * into m;
    if payload ? 'workItemId' then
      perform 1 from public.work_items where id=(payload->>'workItemId')::uuid and batch_id=b.id and brewery_id=tenant
        and work_type='measure' and version=(payload->>'workItemVersion')::integer
        and (due_at at time zone 'Europe/Riga')::date=(m.measured_at at time zone 'Europe/Riga')::date for update;
      if not found then raise exception 'VERSION_CONFLICT: measurement task'; end if;
      perform public.transition_work_item(session_token,(payload->>'workItemId')::uuid,'complete',(payload->>'workItemVersion')::integer,null,null,m.id,null);
    end if;
  end if;
  if not isfinite(m.measured_at) or m.measured_at>now() or (m.measured_at at time zone 'Europe/Riga')::date<b.brew_date then
    raise exception 'Nederīgs mērījuma laiks';
  end if;
  stage:=b.status;
  for a in select value from jsonb_array_elements(payload->'actions') loop
    moment:=(a->>'performedAt')::timestamptz;
    if moment is null or moment<m.measured_at or moment>now() or a->>'type' is null
      or a->>'type' not in ('spund','dry_hop','dry_hop_2','cool')
      or (a->>'type' in ('dry_hop','dry_hop_2') and not b.has_dry_hop) then raise exception 'Invalid action'; end if;
    if a->>'type'='dry_hop_2' then
      select performed_at into dh1 from public.process_actions where batch_id=b.id and action_type='dry_hop' and deleted_at is null;
      if b.dry_hop_2_gravity is null or dh1 is null or dh1>moment then raise exception 'Invalid DH2'; end if;
    end if;
    task_version:=(a->>'workVersion')::integer;
    if task_version=0 and a->>'accept'='true' then
      if exists(select from public.work_items where batch_id=b.id and work_type=a->>'type') then
        raise exception 'VERSION_CONFLICT: action already planned';
      end if;
      insert into public.work_items(id,brewery_id,batch_id,occurrence_key,work_type,label,due_at)
        values((a->>'workId')::uuid,tenant,b.id,b.id::text||':'||(a->>'type'),a->>'type',
          case a->>'type' when 'spund' then 'Aizgriezt vārstu' when 'cool' then 'Iestatīt 0 °C'
            when 'dry_hop' then 'Dry Hop 1' else 'Dry Hop 2' end,moment)
        returning version into task_version;
    end if;
    perform 1 from public.work_items where id=(a->>'workId')::uuid and batch_id=b.id and brewery_id=tenant
      and work_type=a->>'type' and version=task_version for update;
    if not found then raise exception 'VERSION_CONFLICT: action task'; end if;
    if a->>'accept'='true' then
      perform public.transition_work_item(session_token,(a->>'workId')::uuid,'accept',task_version);
      select version into task_version from public.work_items where id=(a->>'workId')::uuid;
    end if;
    insert into public.process_actions(id,client_id,batch_id,operator_id,action_type,performed_at,gravity,ph,temperature_c,pressure_bar,note)
      values((a->>'id')::uuid,(a->>'id')::uuid,b.id,op,(a->>'type')::public.process_action_type,moment,m.gravity,m.ph,m.temperature_c,m.pressure_bar,a->>'note');
    perform public.transition_work_item(session_token,(a->>'workId')::uuid,'complete',task_version,null,null,m.id,(a->>'id')::uuid);
    if a->>'type'='cool' then stage:='cooling';
    elsif a->>'type' in ('dry_hop','dry_hop_2') and stage='active' then stage:='dry_hop'; end if;
  end loop;
  if stage<>b.status then update public.batches set status=stage where id=b.id; end if;
end $$;
revoke all on function public.save_measurement_group(text,uuid,uuid,jsonb) from public,anon;
grant execute on function public.save_measurement_group(text,uuid,uuid,jsonb) to authenticated;
