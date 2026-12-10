-- PostgreSQL lpad(text, 2, '0') truncates sequences 100–999.
-- Preserve the existing format, auth, audit and vessel checks. Only pad
-- one-digit sequences; leave two- and three-digit sequences intact.
do $migration$
declare
  definition text;
  previous text := $old$lpad(b->>'sequence_number', 2, '0')$old$;
  corrected text := $new$lpad(b->>'sequence_number', greatest(2, length(b->>'sequence_number')), '0')$new$;
begin
  definition := pg_get_functiondef('public.sync_operator_event(text,uuid,text,text,jsonb)'::regprocedure);
  if strpos(definition, corrected) > 0 then return; end if;
  if strpos(definition, previous) = 0 or
     length(definition) - length(replace(definition, previous, '')) <> length(previous) then
    raise exception 'Unexpected batch number validation in public.sync_operator_event';
  end if;
  execute replace(definition, previous, corrected);
end
$migration$;
