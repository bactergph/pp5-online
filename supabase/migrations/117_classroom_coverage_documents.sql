-- Temporary whole-day classroom coverage. Never writes normal schedules or homeroom teachers.
begin;
create table public.classroom_coverage_documents (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id) on delete cascade,
 academic_year_id uuid not null references public.academic_years(id) on delete cascade,
 semester integer not null check (semester in (1,2)),
 date date not null,
 band text not null check (band in ('kindergarten','primary-lower','primary-upper','secondary-lower','secondary-upper')),
 payload jsonb not null check (jsonb_typeof(payload->'absent')='array' and jsonb_typeof(payload->'rows')='array' and payload ? 'absent' and payload ? 'rows'),
 revision integer not null default 1 check (revision > 0),
 created_at timestamptz not null default now(),
 unique(school_id,academic_year_id,semester,date,band)
);
create index classroom_coverage_history on public.classroom_coverage_documents(school_id,academic_year_id,semester,date desc);
alter table public.classroom_coverage_documents enable row level security;
revoke all on public.classroom_coverage_documents from anon,authenticated;
grant select,insert,update,delete on public.classroom_coverage_documents to service_role;
-- Extend the existing backup allowlists, preserving their tenant checks and
-- generated-column handling. Fresh minimal test databases may omit backup RPCs.
do $migration$
declare signature text; definition text; replacement text; branch text;
begin
 foreach signature in array array['public.backup_insert_rows(text,jsonb)','public.backup_restore_insert_batch(uuid,uuid,text,jsonb)'] loop
  if to_regprocedure(signature) is not null then
   definition := pg_get_functiondef(to_regprocedure(signature));
   replacement := replace(definition, '''substitute_documents''', '''substitute_documents'',''classroom_coverage_documents''');
   if replacement=definition then raise exception 'Backup function % missing document allowlist',signature; end if;
   execute replacement;
  end if;
 end loop;
 if to_regprocedure('public.backup_restore_clear_batch(uuid,uuid,text,integer)') is not null then
  definition := pg_get_functiondef('public.backup_restore_clear_batch(uuid,uuid,text,integer)'::regprocedure);
  branch := 'when ''substitute_documents'' then ''delete from substitute_documents where id in (select id from substitute_documents where school_id = $1 and academic_year_id = $2 limit $3)''';
  replacement := replace(definition,branch,branch || E'\n    ' || replace(branch,'substitute_documents','classroom_coverage_documents'));
  if replacement=definition then raise exception 'Backup clear function missing document branch'; end if;
  execute replacement;
 end if;
end;
$migration$;
commit;
