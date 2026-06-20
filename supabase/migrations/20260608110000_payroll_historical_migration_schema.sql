-- ისტორიული Excel მიგრაციის staging schema.
-- დოკ. v1.2, თავი 31: Excel-დან მიგრაცია mapping wizard + exception report +
-- reconciliation 0.01₾ tolerance-ით + ატომური commit.
-- ცხრილების მართვა მხოლოდ admin-ისთვის; მიგრაცია არ უნდა იყოს ხელმისაწვდომი
-- ჩვეულებრივი payroll როლებისთვის.

do $$
begin
  create type public.payroll_historical_status as enum (
    'staged',
    'mapped',
    'reconciled',
    'committing',
    'committed',
    'failed'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.payroll_historical_row_status as enum (
    'pending',
    'imported',
    'skipped',
    'failed'
  );
exception when duplicate_object then null;
end $$;

-- ერთი ბაჩი = ერთი ატვირთული Excel ფაილი
create table if not exists public.payroll_historical_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_hash text,
  status public.payroll_historical_status not null default 'staged',
  totals jsonb not null default '{}'::jsonb,
  exceptions_count integer not null default 0,
  signed_off boolean not null default false,
  signed_off_by uuid references public.profiles(id) on delete set null,
  signed_off_at timestamptz,
  committed_by uuid references public.profiles(id) on delete set null,
  committed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Excel-დან მოპოვებული თანამშრომელი (mapping-ი profile-თან)
create table if not exists public.payroll_historical_employees (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  excel_personal_number text,
  excel_full_name text not null,
  resolved_profile_id uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'mapped', 'unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payroll_historical_employees_unique
    unique (import_id, excel_personal_number, excel_full_name)
);

create index if not exists payroll_historical_employees_import_idx
on public.payroll_historical_employees (import_id, status);

-- Excel-ის სამუშაოები mapping-ით (work_types-თან)
create table if not exists public.payroll_historical_work_types (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  excel_description text not null,
  excel_unit text,
  resolved_work_type_id uuid references public.work_types(id) on delete set null,
  resolved_unit_id uuid references public.measurement_units(id) on delete set null,
  create_as_new boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'mapped', 'will_create', 'skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payroll_historical_work_types_unique
    unique (import_id, excel_description)
);

create index if not exists payroll_historical_work_types_import_idx
on public.payroll_historical_work_types (import_id, status);

-- Staged ჟურნალის რიგები (commit-მდე არ ხდება payroll_journal_entries insert)
create table if not exists public.payroll_historical_journal_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  excel_row_number integer not null,
  work_date date not null,
  excel_employee_id uuid not null references public.payroll_historical_employees(id) on delete cascade,
  excel_work_type_id uuid not null references public.payroll_historical_work_types(id) on delete cascade,
  quantity numeric(14, 4) not null check (quantity > 0),
  unit_snapshot text not null,
  unit_price numeric(14, 4) not null default 0,
  individual_price numeric(14, 4) not null default 0,
  total_amount numeric(14, 2) not null default 0,
  note text,
  resolved_journal_entry_id uuid references public.payroll_journal_entries(id) on delete set null,
  status public.payroll_historical_row_status not null default 'pending',
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists payroll_historical_journal_rows_import_idx
on public.payroll_historical_journal_rows (import_id, status);

create index if not exists payroll_historical_journal_rows_date_idx
on public.payroll_historical_journal_rows (work_date);

-- ჯამური ხელფასი sheet-დან: fixed/insurance/meal/bonus per თვე per თანამშრომელი
create table if not exists public.payroll_historical_month_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  excel_employee_id uuid not null references public.payroll_historical_employees(id) on delete cascade,
  year integer not null check (year between 2000 and 2200),
  month integer not null check (month between 1 and 12),
  fixed_salary numeric(14, 2) not null default 0 check (fixed_salary >= 0),
  earned_amount_excel numeric(14, 2) not null default 0,
  insurance_net numeric(14, 2) not null default 0 check (insurance_net >= 0),
  meal_net numeric(14, 2) not null default 0 check (meal_net >= 0),
  bonus numeric(14, 2) not null default 0,
  note text,
  status public.payroll_historical_row_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint payroll_historical_month_rows_unique
    unique (import_id, excel_employee_id, year, month)
);

create index if not exists payroll_historical_month_rows_import_idx
on public.payroll_historical_month_rows (import_id, year, month);

-- Exception report (mapping გასაგებად)
create table if not exists public.payroll_historical_exceptions (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  row_type text not null check (row_type in ('journal', 'employee', 'work_type', 'month', 'tariff', 'reconciliation')),
  row_number integer,
  category text not null,
  message text not null,
  raw_payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists payroll_historical_exceptions_import_idx
on public.payroll_historical_exceptions (import_id, row_type);

-- Reconciliation (Excel vs system თანხები per თანამშრომელი per თვე)
create table if not exists public.payroll_historical_reconciliation (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.payroll_historical_imports(id) on delete cascade,
  excel_employee_id uuid not null references public.payroll_historical_employees(id) on delete cascade,
  year integer not null,
  month integer not null,
  excel_earned numeric(14, 2) not null default 0,
  system_earned numeric(14, 2) not null default 0,
  difference numeric(14, 2) not null default 0,
  within_tolerance boolean not null default false,
  created_at timestamptz not null default now(),
  constraint payroll_historical_reconciliation_unique
    unique (import_id, excel_employee_id, year, month)
);

-- updated_at triggers
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'payroll_historical_imports',
    'payroll_historical_employees',
    'payroll_historical_work_types'
  ]
  loop
    execute format(
      'drop trigger if exists %I_touch_updated_at on public.%I',
      table_name, table_name
    );
    execute format(
      'create trigger %I_touch_updated_at before update on public.%I '
      || 'for each row execute function public.touch_updated_at()',
      table_name, table_name
    );
  end loop;
end $$;

-- Audit log triggers
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'payroll_historical_imports',
    'payroll_historical_employees',
    'payroll_historical_work_types',
    'payroll_historical_journal_rows',
    'payroll_historical_month_rows'
  ]
  loop
    execute format(
      'drop trigger if exists %I_audit_changes on public.%I',
      table_name, table_name
    );
    execute format(
      'create trigger %I_audit_changes after insert or update or delete on public.%I '
      || 'for each row execute function public.audit_row_change()',
      table_name, table_name
    );
  end loop;
end $$;

-- RLS: მხოლოდ admin-ისთვის
alter table public.payroll_historical_imports enable row level security;
alter table public.payroll_historical_employees enable row level security;
alter table public.payroll_historical_work_types enable row level security;
alter table public.payroll_historical_journal_rows enable row level security;
alter table public.payroll_historical_month_rows enable row level security;
alter table public.payroll_historical_exceptions enable row level security;
alter table public.payroll_historical_reconciliation enable row level security;

create policy payroll_historical_imports_admin_select on public.payroll_historical_imports
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_employees_admin_select on public.payroll_historical_employees
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_work_types_admin_select on public.payroll_historical_work_types
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_journal_rows_admin_select on public.payroll_historical_journal_rows
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_month_rows_admin_select on public.payroll_historical_month_rows
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_exceptions_admin_select on public.payroll_historical_exceptions
for select to authenticated
using (public.has_any_role(array['admin']));

create policy payroll_historical_reconciliation_admin_select on public.payroll_historical_reconciliation
for select to authenticated
using (public.has_any_role(array['admin']));

grant select on public.payroll_historical_imports to authenticated;
grant select on public.payroll_historical_employees to authenticated;
grant select on public.payroll_historical_work_types to authenticated;
grant select on public.payroll_historical_journal_rows to authenticated;
grant select on public.payroll_historical_month_rows to authenticated;
grant select on public.payroll_historical_exceptions to authenticated;
grant select on public.payroll_historical_reconciliation to authenticated;

-- DML მხოლოდ RPC-ით (SECURITY DEFINER ფუნქციებიდან)
revoke insert, update, delete on public.payroll_historical_imports from authenticated;
revoke insert, update, delete on public.payroll_historical_employees from authenticated;
revoke insert, update, delete on public.payroll_historical_work_types from authenticated;
revoke insert, update, delete on public.payroll_historical_journal_rows from authenticated;
revoke insert, update, delete on public.payroll_historical_month_rows from authenticated;
revoke insert, update, delete on public.payroll_historical_exceptions from authenticated;
revoke insert, update, delete on public.payroll_historical_reconciliation from authenticated;
