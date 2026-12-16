create or replace function public.edit_measurement_with_session(
 session_token text,target_measurement_id uuid,expected_version integer,change_reason text,
 new_measured_at timestamptz,new_gravity smallint,new_ph numeric,new_temperature numeric,
 new_pressure numeric,new_co2 numeric,new_method text,new_note text
) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.validate_operator_session(session_token); tenant uuid:=public.current_brewery_id();
 m public.measurements%rowtype; b public.batches%rowtype;
begin
 if actor is null or tenant is null then raise exception 'Operator session invalid or expired'; end if;
 if nullif(trim(change_reason),'') is null then raise exception 'Labojumam vajag paskaidrojumu'; end if;
 select x.* into m from public.measurements x join public.batches y on y.id=x.batch_id
 where x.id=target_measurement_id and y.brewery_id=tenant and x.deleted_at is null for update of x;
 if not found then raise exception 'Mērījums nav atrasts'; end if;
 if m.version<>expected_version then raise exception 'VERSION_CONFLICT: measurement'; end if;
 select * into b from public.batches where id=m.batch_id and brewery_id=tenant and deleted_at is null for update;
 if not found or b.status='finished' then raise exception 'Pabeigtu vai dzēstu partiju labot nevar'; end if;
 if new_gravity not between 950 and 1200 or new_ph not between 0 and 14 or new_temperature not between -5 and 50
 or (new_pressure is not null and new_pressure not between 0 and 2)
 or (new_co2 is not null and (new_co2 not between 0 and 5 or nullif(trim(new_method),'') is null))
 or new_measured_at>now() or (new_measured_at at time zone 'Europe/Riga')::date<b.brew_date then
   raise exception 'Mērījuma vērtības vai laiks nav derīgs'; end if;
 perform set_config('app.operator_id',actor::text,true);
 perform set_config('app.change_reason',trim(change_reason),true);
 perform set_config('app.co2_measurement_method',coalesce(new_method,''),true);
 update public.measurements set measured_at=new_measured_at,gravity=new_gravity,ph=new_ph,
 temperature_c=new_temperature,pressure_bar=new_pressure,co2_vol=new_co2,note=new_note
 where id=m.id;
end $$;
revoke all on function public.edit_measurement_with_session(text,uuid,integer,text,timestamptz,smallint,numeric,numeric,numeric,numeric,text,text) from public,anon;
grant execute on function public.edit_measurement_with_session(text,uuid,integer,text,timestamptz,smallint,numeric,numeric,numeric,numeric,text,text) to authenticated;
