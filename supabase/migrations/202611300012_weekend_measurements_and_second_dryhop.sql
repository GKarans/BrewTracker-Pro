-- Routine daily measurements are a weekday task.  Process tasks remain
-- visible on weekends because they can still be operationally necessary.
update public.work_items
set status='skipped', skipped_at=now(), skip_reason='Brīvdienu politika: rutīnas mērījumi sestdienās un svētdienās netiek veikti.'
where work_type='measure'
  and status in ('todo','accepted')
  and extract(isodow from due_at at time zone 'Europe/Riga') in (6,7);

-- A beer can legitimately receive more than one dry-hop addition.  The
-- second addition is retained as its own auditable process action and has a
-- distinct type, so existing first Dry Hop history remains unchanged.
alter type public.process_action_type add value if not exists 'dry_hop_2';

-- Remove legacy duplicated open daily-measurement prompts, keeping the
-- newest row for a batch and calendar day.
with ranked as (
  select id, row_number() over (
    partition by batch_id, work_type, (due_at at time zone 'Europe/Riga')::date
    order by created_at desc, id desc
  ) as position
  from public.work_items
  where work_type='measure' and status in ('todo','accepted')
)
update public.work_items w
set status='skipped', skipped_at=now(), skip_reason='Dublikāts: saglabāts viens dienas mērījuma darbs.'
from ranked r
where w.id=r.id and r.position > 1;

-- Repair any status drift left by the earlier cleaning rollout: an active
-- server-side batch is physical proof that its source tank is occupied, not
-- free/dirty.  This never marks an empty tank clean.
update public.fermenters f
set cleanliness_status='occupied', cleaning_version=cleaning_version+1
where f.vessel_type='fermenter'
  and f.cleanliness_status <> 'occupied'
  and exists (
    select 1 from public.batches b
    where b.fermenter_id=f.id and b.status <> 'finished'
      and b.deleted_at is null and b.fermenter_released_at is null
  );
