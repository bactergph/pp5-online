-- 121_school_projects.sql
-- โมดูลบริหารโครงการและงบประมาณโรงเรียน (School Projects & Budget Disbursement)
-- ย้ายและยกระดับจาก SmartProject Apps Script ให้รองรับ Multi-tenant (school_id),
-- RBAC ผ่าน session ของระบบจาร์ยเสก, idempotency ของคำขออนุมัติ และเชื่อมข้อมูลโรงเรียนอัตโนมัติ

begin;

-- 1. ตั้งค่าผู้รับผิดชอบและปีงบประมาณของงานโครงการรายโรงเรียน
-- (ชื่อโรงเรียน, ที่อยู่, ชื่อ ผอ., โลโก้ ดึงจากตาราง schools โดยตรง)
create table if not exists public.school_project_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  fiscal_year text not null default '2569',
  planning_head text not null default '',
  finance_name text not null default '',
  purchasing_name text not null default '',
  head_academic text not null default '',
  head_general text not null default '',
  head_budget text not null default '',
  head_personnel text not null default '',
  price_estimator_1 text not null default '',
  price_estimator_2 text not null default '',
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 2. โครงการของโรงเรียน
create table if not exists public.school_projects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  fiscal_year text not null default '2569',
  name text not null,
  department_group text not null check (
    department_group in ('บริหารวิชาการ', 'บริหารทั่วไป', 'บริหารงบประมาณ', 'บริหารงานบุคคล')
  ),
  budget numeric(12, 2) not null default 0 check (budget >= 0),
  status text not null default 'อนุมัติ' check (
    status in ('ร่าง', 'รออนุมัติ', 'อนุมัติ', 'เสร็จสิ้น', 'ยกเลิก')
  ),
  handler_user_id uuid references public.users(id) on delete set null,
  handler_name text not null default '',
  planned_date date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists school_projects_school_year_idx
  on public.school_projects (school_id, fiscal_year, created_at desc);

create index if not exists school_projects_handler_idx
  on public.school_projects (school_id, handler_user_id);

-- 3. รายการวัสดุ / ค่าใช้จ่ายของแต่ละโครงการ
create table if not exists public.school_project_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  project_id uuid not null references public.school_projects(id) on delete cascade,
  name text not null,
  qty numeric(12, 2) check (qty is null or qty >= 0),
  unit text not null default '',
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  order_number integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists school_project_items_project_idx
  on public.school_project_items (project_id, order_number asc, created_at asc);

create index if not exists school_project_items_school_idx
  on public.school_project_items (school_id, project_id);

-- 4. ประวัติการขออนุมัติโครงการ (แต่ละครั้ง / wave)
create table if not exists public.school_project_approvals (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  project_id uuid not null references public.school_projects(id) on delete cascade,
  wave integer not null check (wave >= 1),
  approval_date date not null,
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  items_snapshot jsonb not null default '[]'::jsonb,
  with_plan boolean not null default false,
  plan_detail text not null default '',
  estimator_1 text not null default '',
  estimator_2 text not null default '',
  handler_name text not null default '',
  request_id text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists school_project_approvals_project_wave_idx
  on public.school_project_approvals (project_id, wave asc);

create index if not exists school_project_approvals_school_date_idx
  on public.school_project_approvals (school_id, approval_date desc, created_at desc);

create unique index if not exists school_project_approvals_request_id_uq
  on public.school_project_approvals (school_id, request_id)
  where request_id is not null;

-- 5. รายการเบิกจ่ายวัสดุ/ค่าใช้จ่ายรายบรรทัด (ผูกกับ approval_id)
create table if not exists public.school_project_transactions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  project_id uuid not null references public.school_projects(id) on delete cascade,
  approval_id uuid not null references public.school_project_approvals(id) on delete cascade,
  item_id uuid references public.school_project_items(id) on delete set null,
  wave integer not null check (wave >= 1),
  tx_date date not null,
  item_name text not null,
  qty numeric(12, 2) check (qty is null or qty >= 0),
  unit text not null default '',
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  created_at timestamptz not null default now()
);

create index if not exists school_project_transactions_project_idx
  on public.school_project_transactions (project_id, wave asc, created_at asc);

create index if not exists school_project_transactions_approval_idx
  on public.school_project_transactions (approval_id);

create index if not exists school_project_transactions_item_idx
  on public.school_project_transactions (item_id);

create index if not exists school_project_transactions_school_date_idx
  on public.school_project_transactions (school_id, tx_date desc, created_at desc);

-- Enable RLS (Server Actions ใช้ service_role พร้อมตรวจสอบ session + school_id)
alter table public.school_project_settings enable row level security;
alter table public.school_projects enable row level security;
alter table public.school_project_items enable row level security;
alter table public.school_project_approvals enable row level security;
alter table public.school_project_transactions enable row level security;

drop policy if exists "Service role can manage school_project_settings" on public.school_project_settings;
create policy "Service role can manage school_project_settings" on public.school_project_settings
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role can manage school_projects" on public.school_projects;
create policy "Service role can manage school_projects" on public.school_projects
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role can manage school_project_items" on public.school_project_items;
create policy "Service role can manage school_project_items" on public.school_project_items
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role can manage school_project_approvals" on public.school_project_approvals;
create policy "Service role can manage school_project_approvals" on public.school_project_approvals
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role can manage school_project_transactions" on public.school_project_transactions;
create policy "Service role can manage school_project_transactions" on public.school_project_transactions
  for all using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

commit;
