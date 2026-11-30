-- A process action updates its batch through INSERT ... ON CONFLICT DO UPDATE.
-- PostgreSQL runs BEFORE INSERT triggers before it detects that conflict.  The
-- previous validation therefore treated an update of an already occupied
-- batch as an attempt to put a new beer into a dirty tank.
--
-- Bypass readiness only for that exact, existing batch in the same vessel.
-- A genuinely new batch, a moved batch, or a batch for another brewery still
-- goes through the normal clean-vessel gate.
create or replace function public.validate_batch_fermenter()
returns trigger language plpgsql set search_path='' as $$
declare
  vessel public.fermenters;
  existing_batch public.batches;
begin
  if current_setting('app.restore_import',true)='on' then
    return new;
  end if;

  select * into vessel
  from public.fermenters
  where id=new.fermenter_id
  for update;

  if vessel.id is null or vessel.vessel_type<>'fermenter' then
    raise exception 'Batch must use a fermentation vessel';
  end if;
  if new.volume_tons>vessel.capacity_tons then
    raise exception 'Batch volume exceeds vessel capacity';
  end if;

  -- An UPSERT starts as an INSERT.  If this UUID already belongs to this
  -- brewery and the same vessel, this is only an update of the beer that is
  -- already physically in that tank, not a new vessel claim.
  if tg_op='INSERT' then
    select * into existing_batch
    from public.batches
    where id=new.id
      and brewery_id=vessel.brewery_id
    for key share;
    if existing_batch.id is not null
       and existing_batch.fermenter_id=new.fermenter_id then
      return new;
    end if;
  end if;

  if tg_op='INSERT' or new.fermenter_id is distinct from old.fermenter_id then
    if vessel.cleanliness_status not in ('free_clean','legacy_ready') then
      raise exception 'VESSEL_NOT_READY: tvertne ir netīra vai nav gatava';
    end if;
  end if;
  return new;
end $$;
