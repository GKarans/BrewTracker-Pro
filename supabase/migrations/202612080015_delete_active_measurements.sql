-- Operators may correct an accidental free-standing measurement while the
-- beer is still active. Process-action evidence remains immutable here so a
-- valve/Dry Hop/cooling record cannot be detached from its proof by mistake.
create or replace function public.delete_measurement_with_session(
  session_token text,
  target_measurement_id uuid,
  expected_version integer,
  change_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acting_operator uuid := public.validate_operator_session(session_token);
  target_brewery uuid := public.current_brewery_id();
  target_measurement public.measurements%rowtype;
  target_batch public.batches%rowtype;
begin
  if acting_operator is null then raise exception 'Operator session invalid or expired'; end if;
  if target_brewery is null then raise exception 'Authentication required'; end if;

  select m.* into target_measurement
  from public.measurements m
  join public.batches b on b.id=m.batch_id
  where m.id=target_measurement_id and b.brewery_id=target_brewery
  for update of m;
  if target_measurement.id is null then raise exception 'Mērījums nav atrasts'; end if;
  if target_measurement.deleted_at is not null then raise exception 'Mērījums jau ir dzēsts'; end if;
  if target_measurement.version <> expected_version then
    raise exception 'VERSION_CONFLICT: measurement server %, device %', target_measurement.version, expected_version;
  end if;

  select * into target_batch from public.batches
  where id=target_measurement.batch_id and brewery_id=target_brewery
  for update;
  if target_batch.status='finished' or target_batch.deleted_at is not null then
    raise exception 'Pabeigtas vai dzēstas partijas mērījumu nevar dzēst';
  end if;
  if target_measurement.process_action_id is not null then
    raise exception 'Ar procesa darbību saistītu mērījumu nevar dzēst atsevišķi';
  end if;

  perform set_config('app.operator_id', acting_operator::text, true);
  perform set_config('app.change_reason', coalesce(nullif(trim(change_reason), ''), 'Operators izdzēsa kļūdainu mērījumu.'), true);
  update public.measurements
  set deleted_at=now(), deleted_by=acting_operator,
      delete_reason=coalesce(nullif(trim(change_reason), ''), 'Operators izdzēsa kļūdainu mērījumu.')
  where id=target_measurement.id;

  -- A routine-measurement task is no longer evidenced after correction, so it
  -- is deliberately reopened instead of silently staying completed.
  update public.work_items
  set status='todo', completed_by=null, completed_at=null, linked_measurement_id=null
  where brewery_id=target_brewery and linked_measurement_id=target_measurement.id
    and status='completed';
end;
$$;

revoke all on function public.delete_measurement_with_session(text,uuid,integer,text) from public;
grant execute on function public.delete_measurement_with_session(text,uuid,integer,text) to authenticated;
