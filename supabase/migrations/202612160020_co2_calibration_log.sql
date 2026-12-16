-- CO2 calibration log uses the existing immutable, backed-up audit log.
-- Apply after 202612160019_edit_measurement.sql. Old clients are unaffected.
create or replace function public.record_co2_calibration_log(
  session_token text,
  expected_operator_id uuid,
  device_name text,
  calibrated_at timestamptz,
  calibration_note text
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.validate_operator_session(session_token);
  tenant uuid := public.current_brewery_id();
  audit_id bigint;
begin
  if actor is null or tenant is null or actor <> expected_operator_id then
    raise exception 'Operator session invalid or expired';
  end if;
  if nullif(trim(device_name), '') is null or length(trim(device_name)) > 120 then
    raise exception 'Ierīces nosaukumam jābūt 1–120 rakstzīmēm';
  end if;
  if calibrated_at is null or calibrated_at > now() then
    raise exception 'Kalibrācijas laiks nav derīgs';
  end if;
  if length(coalesce(calibration_note, '')) > 1000 then
    raise exception 'Piezīme ir pārāk gara';
  end if;
  insert into public.audit_log(brewery_id, operator_id, table_name, row_id, operation, old_data, new_data, reason, created_at)
  values (
    tenant, actor, 'co2_calibration', gen_random_uuid(), 'insert', null,
    jsonb_build_object('device_name', trim(device_name), 'calibrated_at', calibrated_at, 'note', nullif(trim(calibration_note), '')),
    'CO2 mērierīces kalibrācijas ieraksts', now()
  ) returning id into audit_id;
  return audit_id;
end;
$$;

revoke all on function public.record_co2_calibration_log(text, uuid, text, timestamptz, text) from public, anon;
grant execute on function public.record_co2_calibration_log(text, uuid, text, timestamptz, text) to authenticated;
