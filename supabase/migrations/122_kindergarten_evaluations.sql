-- 122_kindergarten_evaluations.sql
-- ตารางบันทึกผลประเมินพัฒนาการปฐมวัย (อนุบาล 1-3) ตามหลักสูตรการศึกษาปฐมวัย พ.ศ. 2560
-- แยกตามโรงเรียน ปีการศึกษา ห้องเรียน ภาคเรียน และนักเรียน (4 ด้าน 12 มาตรฐาน + น้ำหนัก/ส่วนสูง/วันมาเรียน/บันทึกครู)

begin;

create table if not exists public.kindergarten_evaluations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  term smallint not null check (term in (1, 2)),
  scores jsonb not null default '{}'::jsonb,
  weight_kg numeric(5, 2) check (weight_kg is null or weight_kg >= 0),
  height_cm numeric(5, 2) check (height_cm is null or height_cm >= 0),
  days_present integer check (days_present is null or days_present >= 0),
  days_total integer check (days_total is null or days_total >= 0),
  teacher_note text not null default '',
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (classroom_id, academic_year_id, term, student_id)
);

create index if not exists kindergarten_evaluations_school_room_idx
  on public.kindergarten_evaluations (school_id, academic_year_id, classroom_id, term);

create index if not exists kindergarten_evaluations_student_idx
  on public.kindergarten_evaluations (student_id, academic_year_id, term);

alter table public.kindergarten_evaluations enable row level security;

drop policy if exists "Service role can manage kindergarten_evaluations" on public.kindergarten_evaluations;
create policy "Service role can manage kindergarten_evaluations" on public.kindergarten_evaluations
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

commit;
