begin;

alter table public.schools
  add column if not exists academic_kindergarten_id uuid references public.users(id) on delete set null,
  add column if not exists academic_primary_lower_id uuid references public.users(id) on delete set null,
  add column if not exists academic_primary_upper_id uuid references public.users(id) on delete set null,
  add column if not exists academic_secondary_lower_id uuid references public.users(id) on delete set null;

-- Restore the four optional appointments in the same transaction as the other leaders.
-- Older backups omit these keys and leave the current appointments in place.
do $migration$
declare
  signature text;
  definition text;
  field text;
  assignments text := '';
  checks text := '';
  anchor text := 'measurement_head_user_id = (p_payload#>>''{data,school,measurement_head_user_id}'')::uuid';
  guard text := 'or (s.measurement_head_user_id is not null and not exists (select 1 from users u where u.id = s.measurement_head_user_id and u.school_id = p_school_id))';
begin
  foreach field in array array['academic_kindergarten_id', 'academic_primary_lower_id', 'academic_primary_upper_id', 'academic_secondary_lower_id'] loop
    assignments := assignments || format($sql$,
      %1$I = case when (p_payload#>'{data,school}') ? %1$L
        then (p_payload#>>'{data,school,%1$s}')::uuid else s.%1$I end$sql$, field);
    checks := checks || E'\n      ' || replace(guard, 'measurement_head_user_id', field);
  end loop;
  foreach signature in array array['public.restore_school_backup(uuid,uuid,jsonb)', 'public.backup_restore_prepare(uuid,uuid,jsonb)'] loop
    if to_regprocedure(signature) is null then continue; end if;
    definition := pg_get_functiondef(to_regprocedure(signature));
    if position('academic_kindergarten_id' in definition) > 0 then continue; end if;
    if position(anchor in definition) = 0 or position(guard in definition) = 0 then
      raise exception 'Unexpected school leader restore SQL in %', signature;
    end if;
    execute replace(replace(definition, anchor, anchor || assignments), guard, guard || checks);
  end loop;
end $migration$;

notify pgrst, 'reload schema';
commit;
