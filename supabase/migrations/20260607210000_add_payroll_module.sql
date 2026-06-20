create extension if not exists btree_gist with schema extensions;

alter type public.app_role rename value 'operator' to 'employee';

do $$
begin
  create type public.payroll_month_status as enum (
    'draft',
    'closed',
    'reopen_requested',
    'reopened'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.payroll_entry_kind as enum ('work', 'daily');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.payroll_reopen_status as enum (
    'pending',
    'approved',
    'rejected',
    'completed',
    'cancelled'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.payroll_export_format as enum ('pdf', 'excel');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.payroll_export_state as enum ('draft', 'closed');
exception when duplicate_object then null;
end $$;

create table public.measurement_units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  decimal_places smallint not null check (decimal_places between 0 and 4),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.work_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit_id uuid not null references public.measurement_units(id) on delete restrict,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index work_types_active_name_unique
on public.work_types (lower(trim(name)))
where is_active;

create table public.work_tariffs (
  id uuid primary key default gen_random_uuid(),
  work_type_id uuid not null references public.work_types(id) on delete restrict,
  rate numeric(14, 4) not null check (rate >= 0),
  effective_from date not null,
  effective_to date,
  reason text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint work_tariffs_dates_valid
    check (effective_to is null or effective_to > effective_from),
  constraint work_tariffs_no_overlap
    exclude using gist (
      work_type_id with =,
      daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[)') with &&
    )
);

create table public.daily_rate_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index daily_rate_types_active_name_unique
on public.daily_rate_types (lower(trim(name)))
where is_active;

create table public.daily_rate_tariffs (
  id uuid primary key default gen_random_uuid(),
  daily_rate_type_id uuid not null references public.daily_rate_types(id) on delete restrict,
  rate numeric(14, 4) not null check (rate >= 0),
  effective_from date not null,
  effective_to date,
  reason text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint daily_rate_tariffs_dates_valid
    check (effective_to is null or effective_to > effective_from),
  constraint daily_rate_tariffs_no_overlap
    exclude using gist (
      daily_rate_type_id with =,
      daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[)') with &&
    )
);

create table public.employee_individual_tariffs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete restrict,
  work_type_id uuid references public.work_types(id) on delete restrict,
  daily_rate_type_id uuid references public.daily_rate_types(id) on delete restrict,
  rate_delta numeric(14, 4) not null,
  effective_from date not null,
  effective_to date,
  reason text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint employee_individual_tariffs_target_valid check (
    (work_type_id is not null and daily_rate_type_id is null)
    or (work_type_id is null and daily_rate_type_id is not null)
  ),
  constraint employee_individual_tariffs_dates_valid
    check (effective_to is null or effective_to > effective_from),
  constraint employee_individual_tariffs_negative_reason
    check (rate_delta >= 0 or length(trim(coalesce(reason, ''))) > 0),
  constraint employee_individual_work_tariffs_no_overlap
    exclude using gist (
      employee_id with =,
      work_type_id with =,
      daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[)') with &&
    ) where (work_type_id is not null),
  constraint employee_individual_daily_tariffs_no_overlap
    exclude using gist (
      employee_id with =,
      daily_rate_type_id with =,
      daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[)') with &&
    ) where (daily_rate_type_id is not null)
);

create table public.payroll_policy_versions (
  id uuid primary key default gen_random_uuid(),
  income_tax_rate numeric(8, 6) not null check (income_tax_rate >= 0 and income_tax_rate < 1),
  pension_rate numeric(8, 6) not null check (pension_rate >= 0 and pension_rate < 1),
  effective_month date not null unique check (effective_month = date_trunc('month', effective_month)::date),
  reason text not null check (length(trim(reason)) > 0),
  changed_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.payroll_months (
  id uuid primary key default gen_random_uuid(),
  year integer not null check (year between 2000 and 2200),
  month smallint not null check (month between 1 and 12),
  status public.payroll_month_status not null default 'draft',
  version integer not null default 0 check (version >= 0),
  lock_version integer not null default 1 check (lock_version > 0),
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payroll_months_period_unique unique (year, month)
);

create table public.payroll_month_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  employee_id uuid not null references public.profiles(id) on delete restrict,
  fixed_salary numeric(14, 2) not null default 0 check (fixed_salary >= 0),
  insurance_net numeric(14, 2) not null default 0 check (insurance_net >= 0),
  meal_net numeric(14, 2) not null default 0 check (meal_net >= 0),
  bonus numeric(14, 2) not null default 0,
  bonus_reason text,
  note text,
  source_previous_snapshot_id uuid,
  lock_version integer not null default 1 check (lock_version > 0),
  last_edited_by uuid references public.profiles(id) on delete set null,
  last_edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payroll_month_lines_employee_unique unique (payroll_month_id, employee_id),
  constraint payroll_month_lines_negative_bonus_reason check (
    bonus >= 0 or length(trim(coalesce(bonus_reason, ''))) > 0
  )
);

create table public.payroll_reopen_requests (
  id uuid primary key default gen_random_uuid(),
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  requester_id uuid not null references public.profiles(id) on delete restrict default auth.uid(),
  reason text not null check (length(trim(reason)) between 10 and 2000),
  target_employee_id uuid references public.profiles(id) on delete set null,
  target_journal_entry_id uuid,
  status public.payroll_reopen_status not null default 'pending',
  approver_id uuid references public.profiles(id) on delete set null,
  decision_comment text,
  decided_at timestamptz,
  completed_version integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index payroll_reopen_requests_one_active
on public.payroll_reopen_requests (payroll_month_id)
where status in ('pending', 'approved');

create table public.payroll_journal_entries (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  employee_id uuid not null references public.profiles(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  entry_kind public.payroll_entry_kind not null,
  work_type_id uuid references public.work_types(id) on delete restrict,
  daily_rate_type_id uuid references public.daily_rate_types(id) on delete restrict,
  quantity numeric(14, 4) not null check (quantity > 0),
  unit_snapshot text not null,
  tariff_id uuid,
  tariff_rate_snapshot numeric(14, 4) not null check (tariff_rate_snapshot >= 0),
  individual_tariff_id uuid references public.employee_individual_tariffs(id) on delete set null,
  individual_rate_snapshot numeric(14, 4) not null default 0,
  calculated_amount numeric(14, 2) not null check (calculated_amount >= 0),
  amount_override numeric(14, 2) check (amount_override is null or amount_override >= 0),
  amount_override_reason text,
  amount numeric(14, 2) not null check (amount >= 0),
  note text check (length(coalesce(note, '')) <= 1000),
  reopen_request_id uuid references public.payroll_reopen_requests(id) on delete restrict,
  lock_version integer not null default 1 check (lock_version > 0),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null,
  delete_reason text,
  constraint payroll_journal_entries_kind_target_valid check (
    (entry_kind = 'work' and work_type_id is not null and daily_rate_type_id is null)
    or (entry_kind = 'daily' and work_type_id is null and daily_rate_type_id is not null and quantity = 1)
  ),
  constraint payroll_journal_entries_override_reason check (
    amount_override is null or length(trim(coalesce(amount_override_reason, ''))) > 0
  ),
  constraint payroll_journal_entries_soft_delete_reason check (
    deleted_at is null or length(trim(coalesce(delete_reason, ''))) > 0
  )
);

alter table public.payroll_reopen_requests
add constraint payroll_reopen_requests_target_journal_fk
foreign key (target_journal_entry_id)
references public.payroll_journal_entries(id)
on delete set null;

create unique index payroll_journal_work_unique
on public.payroll_journal_entries (employee_id, work_date, work_type_id)
where deleted_at is null and entry_kind = 'work';

create unique index payroll_journal_daily_unique
on public.payroll_journal_entries (employee_id, work_date)
where deleted_at is null and entry_kind = 'daily';

create index payroll_journal_employee_date_idx
on public.payroll_journal_entries (employee_id, work_date)
where deleted_at is null;

create index payroll_journal_date_idx
on public.payroll_journal_entries (work_date desc)
where deleted_at is null;

create table public.payroll_daily_subentries (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references public.payroll_journal_entries(id) on delete cascade,
  work_type_id uuid references public.work_types(id) on delete restrict,
  manual_name text,
  quantity numeric(14, 4) not null check (quantity > 0),
  unit_snapshot text not null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint payroll_daily_subentries_work_valid check (
    (work_type_id is not null and manual_name is null)
    or (work_type_id is null and length(trim(coalesce(manual_name, ''))) > 0)
  )
);

create unique index payroll_daily_subentries_work_unique
on public.payroll_daily_subentries (journal_entry_id, work_type_id)
where work_type_id is not null;

create unique index payroll_daily_subentries_manual_unique
on public.payroll_daily_subentries (journal_entry_id, lower(trim(manual_name)))
where manual_name is not null;

create table public.payroll_report_versions (
  id uuid primary key default gen_random_uuid(),
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  policy_version_id uuid not null references public.payroll_policy_versions(id) on delete restrict,
  totals jsonb not null,
  validation_result jsonb not null,
  reopen_request_id uuid references public.payroll_reopen_requests(id) on delete restrict,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint payroll_report_versions_number_unique unique (payroll_month_id, version_number)
);

create table public.payroll_report_line_snapshots (
  id uuid primary key default gen_random_uuid(),
  report_version_id uuid not null references public.payroll_report_versions(id) on delete restrict,
  payroll_month_line_id uuid not null references public.payroll_month_lines(id) on delete restrict,
  employee_id uuid not null references public.profiles(id) on delete restrict,
  employee_name text not null,
  personal_number text,
  pension_enrolled boolean not null,
  employed_days integer not null,
  calendar_days integer not null,
  fixed_salary_base numeric(14, 2) not null,
  fixed_amount numeric(14, 2) not null,
  earned_amount numeric(14, 2) not null,
  insurance_net numeric(14, 2) not null,
  insurance_gross numeric(14, 2) not null,
  meal_net numeric(14, 2) not null,
  meal_gross numeric(14, 2) not null,
  bonus numeric(14, 2) not null,
  bonus_reason text,
  gross_accrued numeric(14, 2) not null,
  net_cash numeric(14, 2) not null check (net_cash >= 0),
  note text,
  created_at timestamptz not null default now(),
  constraint payroll_report_line_snapshots_employee_unique
    unique (report_version_id, employee_id)
);

alter table public.payroll_month_lines
add constraint payroll_month_lines_source_snapshot_fk
foreign key (source_previous_snapshot_id)
references public.payroll_report_line_snapshots(id)
on delete set null;

create table public.payroll_export_logs (
  id uuid primary key default gen_random_uuid(),
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  report_version_id uuid references public.payroll_report_versions(id) on delete restrict,
  format public.payroll_export_format not null,
  export_state public.payroll_export_state not null,
  exported_by uuid references public.profiles(id) on delete set null default auth.uid(),
  exported_at timestamptz not null default now()
);

create table public.payroll_idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  operation text not null,
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  idempotency_key text not null,
  result jsonb not null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint payroll_idempotency_keys_unique
    unique (operation, payroll_month_id, idempotency_key)
);

create table public.payroll_import_batches (
  id uuid primary key default gen_random_uuid(),
  payroll_month_id uuid not null references public.payroll_months(id) on delete restrict,
  file_name text not null,
  file_hash text,
  normalized_rows jsonb not null,
  preview jsonb not null,
  committed_at timestamptz,
  committed_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

insert into public.measurement_units (code, name, decimal_places)
values
  ('piece', 'ცალი', 0),
  ('sqm', 'კვ.მ', 4),
  ('linear_m', 'გრძ.მ', 2),
  ('cbm', 'კუბ.მ', 4),
  ('day', 'დღე', 0)
on conflict (code) do update
set name = excluded.name,
    decimal_places = excluded.decimal_places,
    updated_at = now();

insert into public.payroll_policy_versions (
  income_tax_rate,
  pension_rate,
  effective_month,
  reason
)
values (0.20, 0.02, date '1900-01-01', 'საწყისი სახელფასო პოლიტიკა')
on conflict (effective_month) do nothing;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'employee_employment_periods_no_overlap'
      and conrelid = 'public.employee_employment_periods'::regclass
  ) then
    alter table public.employee_employment_periods
    add constraint employee_employment_periods_no_overlap
    exclude using gist (
      employee_id with =,
      daterange(start_date, coalesce(end_date, 'infinity'::date), '[]') with &&
    );
  end if;
end $$;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_value text;
  profile_full_name text;
begin
  role_value = coalesce(new.raw_user_meta_data ->> 'role', 'employee');
  profile_full_name = coalesce(new.raw_user_meta_data ->> 'full_name', new.email, 'User');

  if role_value not in (
    'admin',
    'director',
    'manager',
    'accountant',
    'employee',
    'warehouse_manager',
    'specialist'
  ) then
    role_value = 'employee';
  end if;

  insert into public.profiles (
    id,
    username,
    full_name,
    first_name,
    last_name,
    phone,
    email,
    personal_number,
    role
  )
  values (
    new.id,
    new.email,
    profile_full_name,
    nullif(new.raw_user_meta_data ->> 'first_name', ''),
    nullif(new.raw_user_meta_data ->> 'last_name', ''),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    new.email,
    nullif(new.raw_user_meta_data ->> 'personal_number', ''),
    role_value::public.app_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.payroll_has_management_role()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_any_role(array['accountant', 'admin', 'director']);
$$;

create or replace function public.payroll_assert_management_role()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.payroll_has_management_role() then
    raise exception using
      errcode = '42501',
      message = 'PAYROLL_FORBIDDEN',
      detail = 'სახელფასო მოდულის მართვის უფლება არ გაქვთ.';
  end if;
end;
$$;

create or replace function public.payroll_month_start(year_input integer, month_input integer)
returns date
language sql
immutable
as $$
  select make_date(year_input, month_input, 1);
$$;

create or replace function public.payroll_month_end(year_input integer, month_input integer)
returns date
language sql
immutable
as $$
  select (make_date(year_input, month_input, 1) + interval '1 month - 1 day')::date;
$$;

create or replace function public.payroll_employee_active(employee_input uuid, work_date_input date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.employee_employment_periods period
    where period.employee_id = employee_input
      and period.start_date <= work_date_input
      and (period.end_date is null or work_date_input <= period.end_date)
  );
$$;

create or replace function public.payroll_employed_days(
  employee_input uuid,
  month_start_input date,
  month_end_input date
)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct day_value)::integer
  from public.employee_employment_periods period
  cross join lateral generate_series(
    greatest(period.start_date, month_start_input),
    least(coalesce(period.end_date, month_end_input), month_end_input),
    interval '1 day'
  ) day_value
  where period.employee_id = employee_input
    and period.start_date <= month_end_input
    and (period.end_date is null or period.end_date >= month_start_input);
$$;

create or replace function public.payroll_policy_for_month(month_start_input date)
returns public.payroll_policy_versions
language sql
stable
security definer
set search_path = public
as $$
  select policy
  from public.payroll_policy_versions policy
  where policy.effective_month <= date_trunc('month', month_start_input)::date
  order by policy.effective_month desc
  limit 1;
$$;

create or replace function public.payroll_calculate_line(line_id_input uuid)
returns table (
  line_id uuid,
  employee_id uuid,
  employee_name text,
  personal_number text,
  pension_enrolled boolean,
  employed_days integer,
  calendar_days integer,
  fixed_salary_base numeric,
  fixed_amount numeric,
  earned_amount numeric,
  insurance_net numeric,
  insurance_gross numeric,
  meal_net numeric,
  meal_gross numeric,
  bonus numeric,
  bonus_reason text,
  gross_accrued numeric,
  net_cash numeric,
  note text,
  policy_version_id uuid,
  tax_factor numeric,
  pension_factor numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with source as (
    select
      line.id,
      line.employee_id,
      line.fixed_salary,
      line.insurance_net,
      line.meal_net,
      line.bonus,
      line.bonus_reason,
      line.note,
      month.id as month_id,
      public.payroll_month_start(month.year, month.month) as month_start,
      public.payroll_month_end(month.year, month.month) as month_end,
      profile.full_name,
      profile.personal_number,
      profile.pension_enrolled
    from public.payroll_month_lines line
    join public.payroll_months month on month.id = line.payroll_month_id
    join public.profiles profile on profile.id = line.employee_id
    where line.id = line_id_input
  ),
  factors as (
    select
      source.*,
      public.payroll_employed_days(source.employee_id, source.month_start, source.month_end) as employed_days_value,
      extract(day from source.month_end)::integer as calendar_days_value,
      policy.id as policy_id,
      (1 - policy.income_tax_rate)::numeric as tax_factor_value,
      case
        when source.pension_enrolled then (1 - policy.pension_rate)::numeric
        else 1::numeric
      end as pension_factor_value,
      coalesce((
        select round(sum(entry.amount), 2)
        from public.payroll_journal_entries entry
        where entry.employee_id = source.employee_id
          and entry.work_date between source.month_start and source.month_end
          and entry.deleted_at is null
      ), 0)::numeric as earned_value
    from source
    cross join lateral public.payroll_policy_for_month(source.month_start) policy
  ),
  amounts as (
    select
      factors.*,
      round(
        factors.fixed_salary * factors.employed_days_value / nullif(factors.calendar_days_value, 0),
        2
      ) as fixed_value,
      round(
        factors.insurance_net / nullif(factors.tax_factor_value, 0) / nullif(factors.pension_factor_value, 0),
        2
      ) as insurance_gross_value,
      round(
        factors.meal_net / nullif(factors.tax_factor_value, 0) / nullif(factors.pension_factor_value, 0),
        2
      ) as meal_gross_value
    from factors
  )
  select
    amounts.id,
    amounts.employee_id,
    amounts.full_name,
    amounts.personal_number,
    amounts.pension_enrolled,
    amounts.employed_days_value,
    amounts.calendar_days_value,
    amounts.fixed_salary,
    amounts.fixed_value,
    amounts.earned_value,
    amounts.insurance_net,
    amounts.insurance_gross_value,
    amounts.meal_net,
    amounts.meal_gross_value,
    amounts.bonus,
    amounts.bonus_reason,
    round(
      amounts.fixed_value
      + amounts.earned_value
      + amounts.bonus
      + amounts.insurance_gross_value
      + amounts.meal_gross_value,
      2
    ),
    round(amounts.fixed_value * amounts.tax_factor_value * amounts.pension_factor_value, 2)
      + round(amounts.earned_value * amounts.tax_factor_value * amounts.pension_factor_value, 2)
      + round(amounts.bonus * amounts.tax_factor_value * amounts.pension_factor_value, 2),
    amounts.note,
    amounts.policy_id,
    amounts.tax_factor_value,
    amounts.pension_factor_value
  from amounts;
$$;

create or replace function public.create_payroll_month(year_input integer, month_input integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_start_value date;
  month_end_value date;
  previous_start date;
  previous_month public.payroll_months%rowtype;
  new_month public.payroll_months%rowtype;
  previous_version_id uuid;
begin
  perform public.payroll_assert_management_role();

  if year_input not between 2000 and 2200 or month_input not between 1 and 12 then
    raise exception using errcode = '22023', message = 'PAYROLL_INVALID_PERIOD';
  end if;

  month_start_value := public.payroll_month_start(year_input, month_input);
  month_end_value := public.payroll_month_end(year_input, month_input);
  previous_start := (month_start_value - interval '1 month')::date;

  if exists (
    select 1 from public.payroll_months
    where year = year_input and month = month_input
  ) then
    raise exception using errcode = '23505', message = 'PAYROLL_MONTH_EXISTS';
  end if;

  if exists (select 1 from public.payroll_months) then
    select *
    into previous_month
    from public.payroll_months
    where year = extract(year from previous_start)::integer
      and month = extract(month from previous_start)::integer;

    if previous_month.id is null or previous_month.status <> 'closed' then
      raise exception using
        errcode = 'P0001',
        message = 'PAYROLL_PREVIOUS_MONTH_NOT_CLOSED';
    end if;

    select id
    into previous_version_id
    from public.payroll_report_versions
    where payroll_month_id = previous_month.id
    order by version_number desc
    limit 1;
  end if;

  insert into public.payroll_months (year, month, created_by)
  values (year_input, month_input, auth.uid())
  returning * into new_month;

  insert into public.payroll_month_lines (
    payroll_month_id,
    employee_id,
    fixed_salary,
    insurance_net,
    meal_net,
    bonus,
    source_previous_snapshot_id
  )
  select
    new_month.id,
    profile.id,
    coalesce(snapshot.fixed_salary_base, 0),
    coalesce(snapshot.insurance_net, 0),
    coalesce(snapshot.meal_net, 0),
    0,
    snapshot.id
  from public.profiles profile
  left join public.payroll_report_line_snapshots snapshot
    on snapshot.report_version_id = previous_version_id
   and snapshot.employee_id = profile.id
  where exists (
    select 1
    from public.employee_employment_periods period
    where period.employee_id = profile.id
      and period.start_date <= month_end_value
      and (period.end_date is null or period.end_date >= month_start_value)
  );

  insert into public.audit_logs (
    action,
    entity_type,
    entity_id,
    entity_code,
    user_id,
    new_values,
    comment
  )
  values (
    'create_month',
    'payroll_months',
    new_month.id,
    to_char(month_start_value, 'YYYY-MM'),
    auth.uid(),
    to_jsonb(new_month),
    'Payroll month created'
  );

  return jsonb_build_object(
    'month_id', new_month.id,
    'year', new_month.year,
    'month', new_month.month,
    'status', new_month.status,
    'lock_version', new_month.lock_version,
    'employee_count', (
      select count(*) from public.payroll_month_lines where payroll_month_id = new_month.id
    )
  );
end;
$$;

create or replace function public.upsert_payroll_journal_entry(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  entry_id_value uuid := nullif(payload ->> 'id', '')::uuid;
  work_date_value date := (payload ->> 'work_date')::date;
  employee_id_value uuid := (payload ->> 'employee_id')::uuid;
  order_id_value uuid := nullif(payload ->> 'order_id', '')::uuid;
  work_type_id_value uuid := (payload ->> 'work_type_id')::uuid;
  quantity_value numeric(14, 4) := (payload ->> 'quantity')::numeric;
  note_value text := nullif(trim(payload ->> 'note'), '');
  override_value numeric(14, 2) := nullif(payload ->> 'amount_override', '')::numeric;
  override_reason_value text := nullif(trim(payload ->> 'amount_override_reason'), '');
  expected_lock integer := coalesce(nullif(payload ->> 'expected_lock_version', '')::integer, 0);
  month_value public.payroll_months%rowtype;
  tariff_value public.work_tariffs%rowtype;
  individual_value public.employee_individual_tariffs%rowtype;
  unit_code text;
  unit_decimals integer;
  final_rate numeric(14, 4);
  calculated_value numeric(14, 2);
  reopen_id uuid;
  result_row public.payroll_journal_entries%rowtype;
begin
  perform public.payroll_assert_management_role();

  if work_date_value > current_date then
    raise exception using errcode = '22023', message = 'PAYROLL_FUTURE_DATE';
  end if;

  if quantity_value <= 0 then
    raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_MUST_BE_POSITIVE';
  end if;

  if not public.payroll_employee_active(employee_id_value, work_date_value) then
    raise exception using errcode = '23514', message = 'PAYROLL_EMPLOYEE_NOT_ACTIVE';
  end if;

  select *
  into month_value
  from public.payroll_months
  where year = extract(year from work_date_value)::integer
    and month = extract(month from work_date_value)::integer
  for update;

  if month_value.id is null or month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  if month_value.status = 'reopened' then
    select id into reopen_id
    from public.payroll_reopen_requests
    where payroll_month_id = month_value.id and status = 'approved'
    order by created_at desc
    limit 1;

    if reopen_id is null then
      raise exception using errcode = '55000', message = 'PAYROLL_REOPEN_REQUEST_REQUIRED';
    end if;
  end if;

  if exists (
    select 1
    from public.payroll_journal_entries entry
    where entry.employee_id = employee_id_value
      and entry.work_date = work_date_value
      and entry.entry_kind = 'daily'
      and entry.deleted_at is null
      and entry.id is distinct from entry_id_value
  ) then
    raise exception using errcode = '23505', message = 'PAYROLL_DAILY_ENTRY_CONFLICT';
  end if;

  select tariff.*
  into tariff_value
  from public.work_tariffs tariff
  join public.work_types work on work.id = tariff.work_type_id
  where tariff.work_type_id = work_type_id_value
    and work.is_active
    and tariff.effective_from <= work_date_value
    and (tariff.effective_to is null or work_date_value < tariff.effective_to)
  order by tariff.effective_from desc
  limit 1;

  if tariff_value.id is null then
    raise exception using errcode = '23514', message = 'PAYROLL_TARIFF_NOT_FOUND';
  end if;

  select unit.code, unit.decimal_places
  into unit_code, unit_decimals
  from public.work_types work
  join public.measurement_units unit on unit.id = work.unit_id
  where work.id = work_type_id_value;

  if round(quantity_value, unit_decimals) <> quantity_value then
    raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_SCALE_INVALID';
  end if;

  select *
  into individual_value
  from public.employee_individual_tariffs individual
  where individual.employee_id = employee_id_value
    and individual.work_type_id = work_type_id_value
    and individual.effective_from <= work_date_value
    and (individual.effective_to is null or work_date_value < individual.effective_to)
  order by individual.effective_from desc
  limit 1;

  final_rate := tariff_value.rate + coalesce(individual_value.rate_delta, 0);

  if final_rate <= 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_FINAL_RATE_NOT_POSITIVE';
  end if;

  calculated_value := round(quantity_value * final_rate, 2);

  if override_value is not null and override_reason_value is null then
    raise exception using errcode = '23514', message = 'PAYROLL_OVERRIDE_REASON_REQUIRED';
  end if;

  if entry_id_value is null then
    insert into public.payroll_journal_entries (
      work_date,
      employee_id,
      order_id,
      entry_kind,
      work_type_id,
      quantity,
      unit_snapshot,
      tariff_id,
      tariff_rate_snapshot,
      individual_tariff_id,
      individual_rate_snapshot,
      calculated_amount,
      amount_override,
      amount_override_reason,
      amount,
      note,
      reopen_request_id,
      created_by,
      updated_by
    )
    values (
      work_date_value,
      employee_id_value,
      order_id_value,
      'work',
      work_type_id_value,
      quantity_value,
      unit_code,
      tariff_value.id,
      tariff_value.rate,
      individual_value.id,
      coalesce(individual_value.rate_delta, 0),
      calculated_value,
      override_value,
      override_reason_value,
      coalesce(override_value, calculated_value),
      note_value,
      reopen_id,
      auth.uid(),
      auth.uid()
    )
    returning * into result_row;
  else
    update public.payroll_journal_entries
    set
      work_date = work_date_value,
      employee_id = employee_id_value,
      order_id = order_id_value,
      work_type_id = work_type_id_value,
      quantity = quantity_value,
      unit_snapshot = unit_code,
      tariff_id = tariff_value.id,
      tariff_rate_snapshot = tariff_value.rate,
      individual_tariff_id = individual_value.id,
      individual_rate_snapshot = coalesce(individual_value.rate_delta, 0),
      calculated_amount = calculated_value,
      amount_override = override_value,
      amount_override_reason = override_reason_value,
      amount = coalesce(override_value, calculated_value),
      note = note_value,
      reopen_request_id = reopen_id,
      lock_version = lock_version + 1,
      updated_by = auth.uid(),
      updated_at = now()
    where id = entry_id_value
      and deleted_at is null
      and (expected_lock = 0 or lock_version = expected_lock)
    returning * into result_row;

    if result_row.id is null then
      raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
    end if;
  end if;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = month_value.id;

  return to_jsonb(result_row);
end;
$$;

create or replace function public.upsert_payroll_daily_entry(payload jsonb, subentries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  entry_id_value uuid := nullif(payload ->> 'id', '')::uuid;
  work_date_value date := (payload ->> 'work_date')::date;
  employee_id_value uuid := (payload ->> 'employee_id')::uuid;
  order_id_value uuid := nullif(payload ->> 'order_id', '')::uuid;
  daily_type_id_value uuid := (payload ->> 'daily_rate_type_id')::uuid;
  note_value text := nullif(trim(payload ->> 'note'), '');
  override_value numeric(14, 2) := nullif(payload ->> 'amount_override', '')::numeric;
  override_reason_value text := nullif(trim(payload ->> 'amount_override_reason'), '');
  expected_lock integer := coalesce(nullif(payload ->> 'expected_lock_version', '')::integer, 0);
  month_value public.payroll_months%rowtype;
  tariff_value public.daily_rate_tariffs%rowtype;
  individual_value public.employee_individual_tariffs%rowtype;
  calculated_value numeric(14, 2);
  final_rate numeric(14, 4);
  reopen_id uuid;
  result_row public.payroll_journal_entries%rowtype;
  subentry jsonb;
  sub_work_id uuid;
  sub_unit public.measurement_units%rowtype;
  sub_quantity numeric(14, 4);
  sub_name text;
begin
  perform public.payroll_assert_management_role();

  if jsonb_typeof(coalesce(subentries, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(subentries, '[]'::jsonb)) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_DAILY_SUBENTRY_REQUIRED';
  end if;

  if work_date_value > current_date then
    raise exception using errcode = '22023', message = 'PAYROLL_FUTURE_DATE';
  end if;

  if not public.payroll_employee_active(employee_id_value, work_date_value) then
    raise exception using errcode = '23514', message = 'PAYROLL_EMPLOYEE_NOT_ACTIVE';
  end if;

  select *
  into month_value
  from public.payroll_months
  where year = extract(year from work_date_value)::integer
    and month = extract(month from work_date_value)::integer
  for update;

  if month_value.id is null or month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  if month_value.status = 'reopened' then
    select id into reopen_id
    from public.payroll_reopen_requests
    where payroll_month_id = month_value.id and status = 'approved'
    order by created_at desc
    limit 1;
  end if;

  if exists (
    select 1
    from public.payroll_journal_entries entry
    where entry.employee_id = employee_id_value
      and entry.work_date = work_date_value
      and entry.deleted_at is null
      and entry.id is distinct from entry_id_value
  ) then
    raise exception using errcode = '23505', message = 'PAYROLL_PAID_ENTRY_CONFLICT';
  end if;

  select tariff.*
  into tariff_value
  from public.daily_rate_tariffs tariff
  join public.daily_rate_types type on type.id = tariff.daily_rate_type_id
  where tariff.daily_rate_type_id = daily_type_id_value
    and type.is_active
    and tariff.effective_from <= work_date_value
    and (tariff.effective_to is null or work_date_value < tariff.effective_to)
  order by tariff.effective_from desc
  limit 1;

  if tariff_value.id is null then
    raise exception using errcode = '23514', message = 'PAYROLL_DAILY_TARIFF_NOT_FOUND';
  end if;

  select *
  into individual_value
  from public.employee_individual_tariffs individual
  where individual.employee_id = employee_id_value
    and individual.daily_rate_type_id = daily_type_id_value
    and individual.effective_from <= work_date_value
    and (individual.effective_to is null or work_date_value < individual.effective_to)
  order by individual.effective_from desc
  limit 1;

  final_rate := tariff_value.rate + coalesce(individual_value.rate_delta, 0);

  if final_rate <= 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_FINAL_RATE_NOT_POSITIVE';
  end if;

  calculated_value := round(final_rate, 2);

  if override_value is not null and override_reason_value is null then
    raise exception using errcode = '23514', message = 'PAYROLL_OVERRIDE_REASON_REQUIRED';
  end if;

  if entry_id_value is null then
    insert into public.payroll_journal_entries (
      work_date,
      employee_id,
      order_id,
      entry_kind,
      daily_rate_type_id,
      quantity,
      unit_snapshot,
      tariff_id,
      tariff_rate_snapshot,
      individual_tariff_id,
      individual_rate_snapshot,
      calculated_amount,
      amount_override,
      amount_override_reason,
      amount,
      note,
      reopen_request_id,
      created_by,
      updated_by
    )
    values (
      work_date_value,
      employee_id_value,
      order_id_value,
      'daily',
      daily_type_id_value,
      1,
      'day',
      tariff_value.id,
      tariff_value.rate,
      individual_value.id,
      coalesce(individual_value.rate_delta, 0),
      calculated_value,
      override_value,
      override_reason_value,
      coalesce(override_value, calculated_value),
      note_value,
      reopen_id,
      auth.uid(),
      auth.uid()
    )
    returning * into result_row;
  else
    update public.payroll_journal_entries
    set
      work_date = work_date_value,
      employee_id = employee_id_value,
      order_id = order_id_value,
      daily_rate_type_id = daily_type_id_value,
      quantity = 1,
      unit_snapshot = 'day',
      tariff_id = tariff_value.id,
      tariff_rate_snapshot = tariff_value.rate,
      individual_tariff_id = individual_value.id,
      individual_rate_snapshot = coalesce(individual_value.rate_delta, 0),
      calculated_amount = calculated_value,
      amount_override = override_value,
      amount_override_reason = override_reason_value,
      amount = coalesce(override_value, calculated_value),
      note = note_value,
      reopen_request_id = reopen_id,
      lock_version = lock_version + 1,
      updated_by = auth.uid(),
      updated_at = now()
    where id = entry_id_value
      and entry_kind = 'daily'
      and deleted_at is null
      and (expected_lock = 0 or lock_version = expected_lock)
    returning * into result_row;

    if result_row.id is null then
      raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
    end if;

    delete from public.payroll_daily_subentries
    where journal_entry_id = result_row.id;
  end if;

  for subentry in select value from jsonb_array_elements(subentries)
  loop
    sub_work_id := nullif(subentry ->> 'work_type_id', '')::uuid;
    sub_name := nullif(trim(subentry ->> 'manual_name'), '');
    sub_quantity := (subentry ->> 'quantity')::numeric;

    if sub_quantity <= 0 then
      raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_MUST_BE_POSITIVE';
    end if;

    if sub_work_id is not null then
      select unit.*
      into sub_unit
      from public.work_types work
      join public.measurement_units unit on unit.id = work.unit_id
      where work.id = sub_work_id;
    else
      select *
      into sub_unit
      from public.measurement_units
      where id = nullif(subentry ->> 'unit_id', '')::uuid
        and is_active;

      if sub_name is null or sub_unit.id is null then
        raise exception using errcode = '23514', message = 'PAYROLL_DAILY_SUBENTRY_INVALID';
      end if;

      if coalesce((subentry ->> 'add_to_common_list')::boolean, false) then
        insert into public.work_types (name, unit_id, created_by)
        values (sub_name, sub_unit.id, auth.uid())
        on conflict do nothing;
      end if;
    end if;

    if sub_unit.id is null or round(sub_quantity, sub_unit.decimal_places) <> sub_quantity then
      raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_SCALE_INVALID';
    end if;

    insert into public.payroll_daily_subentries (
      journal_entry_id,
      work_type_id,
      manual_name,
      quantity,
      unit_snapshot,
      created_by
    )
    values (
      result_row.id,
      sub_work_id,
      case when sub_work_id is null then sub_name else null end,
      sub_quantity,
      sub_unit.code,
      auth.uid()
    )
    on conflict (journal_entry_id, work_type_id)
      where work_type_id is not null
    do update set quantity = public.payroll_daily_subentries.quantity + excluded.quantity;
  end loop;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = month_value.id;

  return to_jsonb(result_row) || jsonb_build_object(
    'subentries',
    (
      select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at), '[]'::jsonb)
      from public.payroll_daily_subentries item
      where item.journal_entry_id = result_row.id
    )
  );
end;
$$;

create or replace function public.delete_payroll_journal_entry(
  entry_id_input uuid,
  reason_input text,
  expected_lock_version_input integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  entry_value public.payroll_journal_entries%rowtype;
  month_value public.payroll_months%rowtype;
  reopen_id uuid;
begin
  perform public.payroll_assert_management_role();

  if length(trim(coalesce(reason_input, ''))) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_DELETE_REASON_REQUIRED';
  end if;

  select *
  into entry_value
  from public.payroll_journal_entries
  where id = entry_id_input and deleted_at is null
  for update;

  if entry_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_ENTRY_NOT_FOUND';
  end if;

  select *
  into month_value
  from public.payroll_months
  where year = extract(year from entry_value.work_date)::integer
    and month = extract(month from entry_value.work_date)::integer
  for update;

  if month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  if month_value.status = 'reopened' then
    select id into reopen_id
    from public.payroll_reopen_requests
    where payroll_month_id = month_value.id and status = 'approved'
    order by created_at desc
    limit 1;
  end if;

  update public.payroll_journal_entries
  set
    deleted_at = now(),
    deleted_by = auth.uid(),
    delete_reason = trim(reason_input),
    reopen_request_id = reopen_id,
    lock_version = lock_version + 1,
    updated_by = auth.uid(),
    updated_at = now()
  where id = entry_id_input
    and lock_version = expected_lock_version_input
  returning * into entry_value;

  if entry_value.id is null then
    raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
  end if;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = month_value.id;

  return to_jsonb(entry_value);
end;
$$;

create or replace function public.get_payroll_month_report(month_id_input uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  role_value text := public.current_user_role()::text;
  latest_version_id uuid;
  lines_value jsonb;
  totals_value jsonb;
begin
  select * into month_value
  from public.payroll_months
  where id = month_id_input;

  if month_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_MONTH_NOT_FOUND';
  end if;

  if role_value = 'employee' then
    if month_value.status <> 'closed' then
      raise exception using errcode = '42501', message = 'PAYROLL_EMPLOYEE_CLOSED_ONLY';
    end if;

    select id into latest_version_id
    from public.payroll_report_versions
    where payroll_month_id = month_value.id
    order by version_number desc
    limit 1;

    select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
    into lines_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = latest_version_id
      and snapshot.employee_id = auth.uid();

    select jsonb_build_object(
      'employees', count(*),
      'fixed_amount', coalesce(round(sum(snapshot.fixed_amount), 2), 0),
      'earned_amount', coalesce(round(sum(snapshot.earned_amount), 2), 0),
      'insurance_net', coalesce(round(sum(snapshot.insurance_net), 2), 0),
      'meal_net', coalesce(round(sum(snapshot.meal_net), 2), 0),
      'bonus', coalesce(round(sum(snapshot.bonus), 2), 0),
      'gross_accrued', coalesce(round(sum(snapshot.gross_accrued), 2), 0),
      'net_cash', coalesce(round(sum(snapshot.net_cash), 2), 0)
    )
    into totals_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = latest_version_id
      and snapshot.employee_id = auth.uid();
  elsif public.payroll_has_management_role() then
    if month_value.status = 'closed' then
      select id, totals
      into latest_version_id, totals_value
      from public.payroll_report_versions
      where payroll_month_id = month_value.id
      order by version_number desc
      limit 1;

      select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
      into lines_value
      from public.payroll_report_line_snapshots snapshot
      where snapshot.report_version_id = latest_version_id;
    else
      select coalesce(
        jsonb_agg(
          to_jsonb(calc)
          || jsonb_build_object(
            'month_line_id', line.id,
            'lock_version', line.lock_version,
            'source_previous_snapshot_id', line.source_previous_snapshot_id
          )
          order by calc.employee_name
        ),
        '[]'::jsonb
      )
      into lines_value
      from public.payroll_month_lines line
      cross join lateral public.payroll_calculate_line(line.id) calc
      where line.payroll_month_id = month_value.id;

      select jsonb_build_object(
        'employees', count(*),
        'fixed_amount', coalesce(round(sum(calc.fixed_amount), 2), 0),
        'earned_amount', coalesce(round(sum(calc.earned_amount), 2), 0),
        'insurance_net', coalesce(round(sum(calc.insurance_net), 2), 0),
        'meal_net', coalesce(round(sum(calc.meal_net), 2), 0),
        'bonus', coalesce(round(sum(calc.bonus), 2), 0),
        'gross_accrued', coalesce(round(sum(calc.gross_accrued), 2), 0),
        'net_cash', coalesce(round(sum(calc.net_cash), 2), 0)
      )
      into totals_value
      from public.payroll_month_lines line
      cross join lateral public.payroll_calculate_line(line.id) calc
      where line.payroll_month_id = month_value.id;
    end if;
  else
    raise exception using errcode = '42501', message = 'PAYROLL_FORBIDDEN';
  end if;

  return jsonb_build_object(
    'month', to_jsonb(month_value),
    'report_version_id', latest_version_id,
    'lines', coalesce(lines_value, '[]'::jsonb),
    'totals', coalesce(totals_value, '{}'::jsonb)
  );
end;
$$;

create or replace function public.autosave_payroll_manual_value(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  line_id_value uuid := (payload ->> 'month_line_id')::uuid;
  field_value text := payload ->> 'field';
  raw_value text := payload ->> 'value';
  reason_value text := nullif(trim(payload ->> 'reason'), '');
  expected_lock integer := (payload ->> 'expected_lock_version')::integer;
  line_value public.payroll_month_lines%rowtype;
  month_value public.payroll_months%rowtype;
  calc_value record;
  old_value jsonb;
begin
  perform public.payroll_assert_management_role();

  select * into line_value
  from public.payroll_month_lines
  where id = line_id_value
  for update;

  if line_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_LINE_NOT_FOUND';
  end if;

  select * into month_value
  from public.payroll_months
  where id = line_value.payroll_month_id
  for update;

  if month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  old_value := to_jsonb(line_value);

  if field_value = 'fixed_salary' then
    update public.payroll_month_lines
    set fixed_salary = coalesce(nullif(raw_value, '')::numeric, 0)
    where id = line_id_value and lock_version = expected_lock;
  elsif field_value = 'insurance_net' then
    update public.payroll_month_lines
    set insurance_net = coalesce(nullif(raw_value, '')::numeric, 0)
    where id = line_id_value and lock_version = expected_lock;
  elsif field_value = 'meal_net' then
    update public.payroll_month_lines
    set meal_net = coalesce(nullif(raw_value, '')::numeric, 0)
    where id = line_id_value and lock_version = expected_lock;
  elsif field_value = 'bonus' then
    if coalesce(nullif(raw_value, '')::numeric, 0) < 0 and reason_value is null then
      raise exception using errcode = '23514', message = 'PAYROLL_NEGATIVE_BONUS_REASON_REQUIRED';
    end if;

    update public.payroll_month_lines
    set
      bonus = coalesce(nullif(raw_value, '')::numeric, 0),
      bonus_reason = case
        when coalesce(nullif(raw_value, '')::numeric, 0) < 0 then reason_value
        else null
      end
    where id = line_id_value and lock_version = expected_lock;
  elsif field_value = 'note' then
    if not public.has_any_role(array['accountant']) then
      raise exception using errcode = '42501', message = 'PAYROLL_NOTE_ACCOUNTANT_REQUIRED';
    end if;

    update public.payroll_month_lines
    set note = nullif(trim(raw_value), '')
    where id = line_id_value and lock_version = expected_lock;
  else
    raise exception using errcode = '22023', message = 'PAYROLL_MANUAL_FIELD_INVALID';
  end if;

  if not found then
    raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
  end if;

  update public.payroll_month_lines
  set
    lock_version = lock_version + 1,
    last_edited_by = auth.uid(),
    last_edited_at = now(),
    updated_at = now()
  where id = line_id_value
  returning * into line_value;

  select * into calc_value
  from public.payroll_calculate_line(line_id_value);

  if calc_value.net_cash < 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_NET_CASH_NEGATIVE';
  end if;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = month_value.id;

  insert into public.audit_logs (
    action,
    entity_type,
    entity_id,
    entity_code,
    user_id,
    old_values,
    new_values,
    comment
  )
  values (
    'autosave',
    'payroll_month_lines',
    line_value.id,
    field_value,
    auth.uid(),
    old_value,
    to_jsonb(line_value),
    coalesce(reason_value, 'Payroll manual value autosave')
  );

  return to_jsonb(calc_value)
    || jsonb_build_object(
      'month_line_id', line_value.id,
      'lock_version', line_value.lock_version
    );
end;
$$;

create or replace function public.validate_payroll_month(month_id_input uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  month_start_value date;
  month_end_value date;
  missing_employee_count integer;
  invalid_net_count integer;
  invalid_daily_count integer;
  checks jsonb;
begin
  perform public.payroll_assert_management_role();

  select * into month_value
  from public.payroll_months
  where id = month_id_input;

  if month_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_MONTH_NOT_FOUND';
  end if;

  month_start_value := public.payroll_month_start(month_value.year, month_value.month);
  month_end_value := public.payroll_month_end(month_value.year, month_value.month);

  select count(*)
  into missing_employee_count
  from public.profiles profile
  where exists (
    select 1
    from public.employee_employment_periods period
    where period.employee_id = profile.id
      and period.start_date <= month_end_value
      and (period.end_date is null or period.end_date >= month_start_value)
  )
  and not exists (
    select 1
    from public.payroll_month_lines line
    where line.payroll_month_id = month_value.id
      and line.employee_id = profile.id
  );

  select count(*)
  into invalid_net_count
  from public.payroll_month_lines line
  cross join lateral public.payroll_calculate_line(line.id) calc
  where line.payroll_month_id = month_value.id
    and calc.net_cash < 0;

  select count(*)
  into invalid_daily_count
  from public.payroll_journal_entries entry
  where entry.entry_kind = 'daily'
    and entry.deleted_at is null
    and entry.work_date between month_start_value and month_end_value
    and not exists (
      select 1
      from public.payroll_daily_subentries subentry
      where subentry.journal_entry_id = entry.id
    );

  checks := jsonb_build_array(
    jsonb_build_object(
      'code', 'employees',
      'ok', missing_employee_count = 0,
      'count', missing_employee_count
    ),
    jsonb_build_object(
      'code', 'journal',
      'ok', not exists (
        select 1
        from public.payroll_journal_entries entry
        where entry.deleted_at is null
          and entry.work_date between month_start_value and month_end_value
          and (
            entry.employee_id is null
            or entry.amount is null
            or entry.quantity <= 0
          )
      )
    ),
    jsonb_build_object(
      'code', 'daily_subentries',
      'ok', invalid_daily_count = 0,
      'count', invalid_daily_count
    ),
    jsonb_build_object(
      'code', 'net_cash',
      'ok', invalid_net_count = 0,
      'count', invalid_net_count
    ),
    jsonb_build_object(
      'code', 'active_reopen_request',
      'ok', (
        month_value.status = 'reopened'
        or not exists (
          select 1
          from public.payroll_reopen_requests request
          where request.payroll_month_id = month_value.id
            and request.status in ('pending', 'approved')
        )
      )
    )
  );

  return jsonb_build_object(
    'ok', not exists (
      select 1
      from jsonb_array_elements(checks) check_item
      where not (check_item ->> 'ok')::boolean
    ),
    'checks', checks
  );
end;
$$;

create or replace function public.payroll_create_snapshot(
  month_id_input uuid,
  reopen_request_id_input uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  validation_value jsonb;
  version_value integer;
  policy_id_value uuid;
  report_version_value public.payroll_report_versions%rowtype;
  totals_value jsonb;
begin
  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  validation_value := public.validate_payroll_month(month_id_input);

  if not (validation_value ->> 'ok')::boolean then
    raise exception using
      errcode = '23514',
      message = 'PAYROLL_MONTH_VALIDATION_FAILED',
      detail = validation_value::text;
  end if;

  version_value := month_value.version + 1;

  select policy.id
  into policy_id_value
  from public.payroll_policy_for_month(
    public.payroll_month_start(month_value.year, month_value.month)
  ) policy;

  select jsonb_build_object(
    'employees', count(*),
    'fixed_amount', coalesce(round(sum(calc.fixed_amount), 2), 0),
    'earned_amount', coalesce(round(sum(calc.earned_amount), 2), 0),
    'insurance_net', coalesce(round(sum(calc.insurance_net), 2), 0),
    'meal_net', coalesce(round(sum(calc.meal_net), 2), 0),
    'bonus', coalesce(round(sum(calc.bonus), 2), 0),
    'gross_accrued', coalesce(round(sum(calc.gross_accrued), 2), 0),
    'net_cash', coalesce(round(sum(calc.net_cash), 2), 0)
  )
  into totals_value
  from public.payroll_month_lines line
  cross join lateral public.payroll_calculate_line(line.id) calc
  where line.payroll_month_id = month_value.id;

  insert into public.payroll_report_versions (
    payroll_month_id,
    version_number,
    policy_version_id,
    totals,
    validation_result,
    reopen_request_id,
    closed_by,
    closed_at
  )
  values (
    month_value.id,
    version_value,
    policy_id_value,
    totals_value,
    validation_value,
    reopen_request_id_input,
    auth.uid(),
    now()
  )
  returning * into report_version_value;

  insert into public.payroll_report_line_snapshots (
    report_version_id,
    payroll_month_line_id,
    employee_id,
    employee_name,
    personal_number,
    pension_enrolled,
    employed_days,
    calendar_days,
    fixed_salary_base,
    fixed_amount,
    earned_amount,
    insurance_net,
    insurance_gross,
    meal_net,
    meal_gross,
    bonus,
    bonus_reason,
    gross_accrued,
    net_cash,
    note
  )
  select
    report_version_value.id,
    line.id,
    calc.employee_id,
    calc.employee_name,
    calc.personal_number,
    calc.pension_enrolled,
    calc.employed_days,
    calc.calendar_days,
    calc.fixed_salary_base,
    calc.fixed_amount,
    calc.earned_amount,
    calc.insurance_net,
    calc.insurance_gross,
    calc.meal_net,
    calc.meal_gross,
    calc.bonus,
    calc.bonus_reason,
    calc.gross_accrued,
    calc.net_cash,
    calc.note
  from public.payroll_month_lines line
  cross join lateral public.payroll_calculate_line(line.id) calc
  where line.payroll_month_id = month_value.id;

  update public.payroll_months
  set
    status = 'closed',
    version = version_value,
    lock_version = lock_version + 1,
    closed_by = auth.uid(),
    closed_at = now(),
    updated_at = now()
  where id = month_value.id;

  return jsonb_build_object(
    'month_id', month_value.id,
    'report_version_id', report_version_value.id,
    'version_number', version_value,
    'totals', totals_value,
    'validation', validation_value
  );
end;
$$;

create or replace function public.close_payroll_month(
  month_id_input uuid,
  expected_lock_version_input integer,
  idempotency_key_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_result jsonb;
  month_value public.payroll_months%rowtype;
  result_value jsonb;
begin
  perform public.payroll_assert_management_role();

  if length(trim(coalesce(idempotency_key_input, ''))) = 0 then
    raise exception using errcode = '22023', message = 'PAYROLL_IDEMPOTENCY_KEY_REQUIRED';
  end if;

  select result into existing_result
  from public.payroll_idempotency_keys
  where operation = 'close'
    and payroll_month_id = month_id_input
    and idempotency_key = idempotency_key_input;

  if existing_result is not null then
    return existing_result;
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  if month_value.status <> 'draft' then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_DRAFT';
  end if;

  if month_value.lock_version <> expected_lock_version_input then
    raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
  end if;

  result_value := public.payroll_create_snapshot(month_id_input, null);

  insert into public.payroll_idempotency_keys (
    operation,
    payroll_month_id,
    idempotency_key,
    result,
    created_by
  )
  values ('close', month_id_input, idempotency_key_input, result_value, auth.uid());

  insert into public.audit_logs (
    action,
    entity_type,
    entity_id,
    entity_code,
    user_id,
    new_values,
    comment
  )
  values (
    'close',
    'payroll_months',
    month_id_input,
    result_value ->> 'version_number',
    auth.uid(),
    result_value,
    'Payroll month closed'
  );

  return result_value;
end;
$$;

create or replace function public.request_payroll_reopen(month_id_input uuid, reason_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  request_value public.payroll_reopen_requests%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['accountant']) then
    raise exception using errcode = '42501', message = 'PAYROLL_ACCOUNTANT_REQUIRED';
  end if;

  if length(trim(coalesce(reason_input, ''))) not between 10 and 2000 then
    raise exception using errcode = '22023', message = 'PAYROLL_REOPEN_REASON_INVALID';
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  if month_value.status <> 'closed' then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_CLOSED';
  end if;

  insert into public.payroll_reopen_requests (
    payroll_month_id,
    requester_id,
    reason
  )
  values (month_id_input, auth.uid(), trim(reason_input))
  returning * into request_value;

  update public.payroll_months
  set
    status = 'reopen_requested',
    lock_version = lock_version + 1,
    updated_at = now()
  where id = month_id_input;

  return to_jsonb(request_value);
end;
$$;

create or replace function public.decide_payroll_reopen(
  request_id_input uuid,
  decision_input text,
  comment_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  request_value public.payroll_reopen_requests%rowtype;
  month_value public.payroll_months%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['admin', 'director']) then
    raise exception using errcode = '42501', message = 'PAYROLL_APPROVER_REQUIRED';
  end if;

  if decision_input not in ('approve', 'reject') then
    raise exception using errcode = '22023', message = 'PAYROLL_DECISION_INVALID';
  end if;

  if decision_input = 'reject' and length(trim(coalesce(comment_input, ''))) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_REJECTION_COMMENT_REQUIRED';
  end if;

  select * into request_value
  from public.payroll_reopen_requests
  where id = request_id_input
  for update;

  if request_value.status <> 'pending' then
    raise exception using errcode = '55000', message = 'PAYROLL_REQUEST_NOT_PENDING';
  end if;

  if request_value.requester_id = auth.uid() then
    raise exception using errcode = '42501', message = 'PAYROLL_SELF_APPROVAL_FORBIDDEN';
  end if;

  select * into month_value
  from public.payroll_months
  where id = request_value.payroll_month_id
  for update;

  if month_value.status <> 'reopen_requested' then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_STATE_CHANGED';
  end if;

  update public.payroll_reopen_requests
  set
    status = case
      when decision_input = 'approve' then 'approved'::public.payroll_reopen_status
      else 'rejected'::public.payroll_reopen_status
    end,
    approver_id = auth.uid(),
    decision_comment = nullif(trim(comment_input), ''),
    decided_at = now(),
    updated_at = now()
  where id = request_id_input
  returning * into request_value;

  update public.payroll_months
  set
    status = case
      when decision_input = 'approve' then 'reopened'::public.payroll_month_status
      else 'closed'::public.payroll_month_status
    end,
    lock_version = lock_version + 1,
    updated_at = now()
  where id = month_value.id;

  return to_jsonb(request_value);
end;
$$;

create or replace function public.cancel_payroll_reopen(request_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  request_value public.payroll_reopen_requests%rowtype;
begin
  select * into request_value
  from public.payroll_reopen_requests
  where id = request_id_input
  for update;

  if request_value.requester_id <> auth.uid() or request_value.status <> 'pending' then
    raise exception using errcode = '42501', message = 'PAYROLL_REQUEST_CANCEL_FORBIDDEN';
  end if;

  update public.payroll_reopen_requests
  set status = 'cancelled', updated_at = now()
  where id = request_id_input
  returning * into request_value;

  update public.payroll_months
  set status = 'closed', lock_version = lock_version + 1, updated_at = now()
  where id = request_value.payroll_month_id;

  return to_jsonb(request_value);
end;
$$;

create or replace function public.reclose_payroll_month(
  month_id_input uuid,
  request_id_input uuid,
  idempotency_key_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_result jsonb;
  month_value public.payroll_months%rowtype;
  request_value public.payroll_reopen_requests%rowtype;
  result_value jsonb;
  next_start date;
  next_month_id uuid;
  latest_version_id uuid;
begin
  perform public.payroll_assert_management_role();

  if length(trim(coalesce(idempotency_key_input, ''))) = 0 then
    raise exception using errcode = '22023', message = 'PAYROLL_IDEMPOTENCY_KEY_REQUIRED';
  end if;

  select result into existing_result
  from public.payroll_idempotency_keys
  where operation = 'reclose'
    and payroll_month_id = month_id_input
    and idempotency_key = idempotency_key_input;

  if existing_result is not null then
    return existing_result;
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  select * into request_value
  from public.payroll_reopen_requests
  where id = request_id_input
    and payroll_month_id = month_id_input
  for update;

  if month_value.status <> 'reopened' or request_value.status <> 'approved' then
    raise exception using errcode = '55000', message = 'PAYROLL_RECLOSE_STATE_INVALID';
  end if;

  result_value := public.payroll_create_snapshot(month_id_input, request_id_input);

  update public.payroll_reopen_requests
  set
    status = 'completed',
    completed_version = (result_value ->> 'version_number')::integer,
    updated_at = now()
  where id = request_id_input;

  latest_version_id := (result_value ->> 'report_version_id')::uuid;
  next_start := (
    public.payroll_month_start(month_value.year, month_value.month) + interval '1 month'
  )::date;

  select id into next_month_id
  from public.payroll_months
  where year = extract(year from next_start)::integer
    and month = extract(month from next_start)::integer
    and status in ('draft', 'reopened')
  for update;

  if next_month_id is not null then
    update public.payroll_month_lines target
    set
      fixed_salary = snapshot.fixed_salary_base,
      insurance_net = snapshot.insurance_net,
      meal_net = snapshot.meal_net,
      source_previous_snapshot_id = snapshot.id,
      lock_version = target.lock_version + 1,
      last_edited_by = auth.uid(),
      last_edited_at = now(),
      updated_at = now()
    from public.payroll_report_line_snapshots snapshot
    where target.payroll_month_id = next_month_id
      and snapshot.report_version_id = latest_version_id
      and snapshot.employee_id = target.employee_id;

    update public.payroll_months
    set lock_version = lock_version + 1, updated_at = now()
    where id = next_month_id;
  end if;

  insert into public.payroll_idempotency_keys (
    operation,
    payroll_month_id,
    idempotency_key,
    result,
    created_by
  )
  values ('reclose', month_id_input, idempotency_key_input, result_value, auth.uid());

  return result_value;
end;
$$;

create or replace function public.compare_payroll_versions(
  month_id_input uuid,
  version_a_input integer,
  version_b_input integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  version_a_id uuid;
  version_b_id uuid;
begin
  perform public.payroll_assert_management_role();

  select id into version_a_id
  from public.payroll_report_versions
  where payroll_month_id = month_id_input and version_number = version_a_input;

  select id into version_b_id
  from public.payroll_report_versions
  where payroll_month_id = month_id_input and version_number = version_b_input;

  if version_a_id is null or version_b_id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_VERSION_NOT_FOUND';
  end if;

  return (
    select coalesce(jsonb_agg(to_jsonb(diff) order by diff.employee_name), '[]'::jsonb)
    from (
      select
        coalesce(a.employee_id, b.employee_id) as employee_id,
        coalesce(a.employee_name, b.employee_name) as employee_name,
        to_jsonb(a) as version_a,
        to_jsonb(b) as version_b
      from public.payroll_report_line_snapshots a
      full join public.payroll_report_line_snapshots b
        on b.employee_id = a.employee_id
       and b.report_version_id = version_b_id
      where a.report_version_id = version_a_id
         or (a.id is null and b.report_version_id = version_b_id)
    ) diff
  );
end;
$$;

create or replace function public.log_payroll_export(
  month_id_input uuid,
  format_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  version_id_value uuid;
  log_value public.payroll_export_logs%rowtype;
begin
  perform public.payroll_assert_management_role();

  if format_input not in ('pdf', 'excel') then
    raise exception using errcode = '22023', message = 'PAYROLL_EXPORT_FORMAT_INVALID';
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input;

  if month_value.status = 'closed' then
    select id into version_id_value
    from public.payroll_report_versions
    where payroll_month_id = month_value.id
    order by version_number desc
    limit 1;
  end if;

  insert into public.payroll_export_logs (
    payroll_month_id,
    report_version_id,
    format,
    export_state,
    exported_by
  )
  values (
    month_value.id,
    version_id_value,
    format_input::public.payroll_export_format,
    case
      when month_value.status = 'closed' then 'closed'::public.payroll_export_state
      else 'draft'::public.payroll_export_state
    end,
    auth.uid()
  )
  returning * into log_value;

  return to_jsonb(log_value);
end;
$$;

create or replace function public.import_payroll_month_preview(file jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_id_value uuid := (file ->> 'month_id')::uuid;
  rows_value jsonb := coalesce(file -> 'rows', '[]'::jsonb);
  month_value public.payroll_months%rowtype;
  invalid_rows jsonb;
  preview_value jsonb;
  batch_value public.payroll_import_batches%rowtype;
begin
  perform public.payroll_assert_management_role();

  select * into month_value
  from public.payroll_months
  where id = month_id_value;

  if month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  if jsonb_typeof(rows_value) <> 'array' or jsonb_array_length(rows_value) = 0 then
    raise exception using errcode = '22023', message = 'PAYROLL_IMPORT_ROWS_REQUIRED';
  end if;

  select coalesce(jsonb_agg(error_row), '[]'::jsonb)
  into invalid_rows
  from (
    select jsonb_build_object(
      'row_number', coalesce((row ->> 'row_number')::integer, ordinality::integer),
      'personal_number', row ->> 'personal_number',
      'error', case
        when profile.id is null then 'UNKNOWN_EMPLOYEE'
        when line.id is null then 'EMPLOYEE_NOT_IN_MONTH'
        when coalesce(nullif(row ->> 'fixed_salary', '')::numeric, 0) < 0 then 'INVALID_FIXED'
        when coalesce(nullif(row ->> 'insurance_net', '')::numeric, 0) < 0 then 'INVALID_INSURANCE'
        when coalesce(nullif(row ->> 'meal_net', '')::numeric, 0) < 0 then 'INVALID_MEAL'
        when coalesce(nullif(row ->> 'bonus', '')::numeric, 0) < 0
             and length(trim(coalesce(row ->> 'bonus_reason', ''))) = 0
          then 'NEGATIVE_BONUS_REASON_REQUIRED'
        else null
      end
    ) as error_row
    from jsonb_array_elements(rows_value) with ordinality source(row, ordinality)
    left join public.profiles profile
      on profile.personal_number = trim(row ->> 'personal_number')
    left join public.payroll_month_lines line
      on line.payroll_month_id = month_id_value
     and line.employee_id = profile.id
    where profile.id is null
       or line.id is null
       or coalesce(nullif(row ->> 'fixed_salary', '')::numeric, 0) < 0
       or coalesce(nullif(row ->> 'insurance_net', '')::numeric, 0) < 0
       or coalesce(nullif(row ->> 'meal_net', '')::numeric, 0) < 0
       or (
         coalesce(nullif(row ->> 'bonus', '')::numeric, 0) < 0
         and length(trim(coalesce(row ->> 'bonus_reason', ''))) = 0
       )
  ) errors;

  if jsonb_array_length(invalid_rows) > 0 then
    return jsonb_build_object('ok', false, 'errors', invalid_rows);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'row_number', coalesce((row ->> 'row_number')::integer, ordinality::integer),
    'employee_id', profile.id,
    'employee_name', profile.full_name,
    'personal_number', profile.personal_number,
    'old', jsonb_build_object(
      'fixed_salary', line.fixed_salary,
      'insurance_net', line.insurance_net,
      'meal_net', line.meal_net,
      'bonus', line.bonus,
      'note', line.note
    ),
    'new', jsonb_build_object(
      'fixed_salary', coalesce(nullif(row ->> 'fixed_salary', '')::numeric, 0),
      'insurance_net', coalesce(nullif(row ->> 'insurance_net', '')::numeric, 0),
      'meal_net', coalesce(nullif(row ->> 'meal_net', '')::numeric, 0),
      'bonus', coalesce(nullif(row ->> 'bonus', '')::numeric, 0),
      'bonus_reason', nullif(trim(row ->> 'bonus_reason'), ''),
      'note', nullif(trim(row ->> 'note'), '')
    )
  )), '[]'::jsonb)
  into preview_value
  from jsonb_array_elements(rows_value) with ordinality source(row, ordinality)
  join public.profiles profile
    on profile.personal_number = trim(row ->> 'personal_number')
  join public.payroll_month_lines line
    on line.payroll_month_id = month_id_value
   and line.employee_id = profile.id;

  insert into public.payroll_import_batches (
    payroll_month_id,
    file_name,
    file_hash,
    normalized_rows,
    preview,
    created_by
  )
  values (
    month_id_value,
    coalesce(nullif(trim(file ->> 'file_name'), ''), 'payroll-import.xlsx'),
    nullif(trim(file ->> 'file_hash'), ''),
    rows_value,
    preview_value,
    auth.uid()
  )
  returning * into batch_value;

  return jsonb_build_object(
    'ok', true,
    'import_id', batch_value.id,
    'preview', preview_value,
    'row_count', jsonb_array_length(preview_value)
  );
end;
$$;

create or replace function public.commit_payroll_month_import(import_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  batch_value public.payroll_import_batches%rowtype;
  month_value public.payroll_months%rowtype;
  row_value jsonb;
  profile_id_value uuid;
  updated_count integer := 0;
begin
  perform public.payroll_assert_management_role();

  select * into batch_value
  from public.payroll_import_batches
  where id = import_id_input
  for update;

  if batch_value.id is null or batch_value.committed_at is not null then
    raise exception using errcode = '55000', message = 'PAYROLL_IMPORT_NOT_COMMITTABLE';
  end if;

  select * into month_value
  from public.payroll_months
  where id = batch_value.payroll_month_id
  for update;

  if month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  for row_value in select value from jsonb_array_elements(batch_value.normalized_rows)
  loop
    select id into profile_id_value
    from public.profiles
    where personal_number = trim(row_value ->> 'personal_number');

    update public.payroll_month_lines
    set
      fixed_salary = coalesce(nullif(row_value ->> 'fixed_salary', '')::numeric, 0),
      insurance_net = coalesce(nullif(row_value ->> 'insurance_net', '')::numeric, 0),
      meal_net = coalesce(nullif(row_value ->> 'meal_net', '')::numeric, 0),
      bonus = coalesce(nullif(row_value ->> 'bonus', '')::numeric, 0),
      bonus_reason = nullif(trim(row_value ->> 'bonus_reason'), ''),
      note = nullif(trim(row_value ->> 'note'), ''),
      lock_version = lock_version + 1,
      last_edited_by = auth.uid(),
      last_edited_at = now(),
      updated_at = now()
    where payroll_month_id = batch_value.payroll_month_id
      and employee_id = profile_id_value;

    if not found then
      raise exception using errcode = 'P0002', message = 'PAYROLL_IMPORT_EMPLOYEE_CHANGED';
    end if;

    updated_count := updated_count + 1;
  end loop;

  update public.payroll_import_batches
  set committed_at = now(), committed_by = auth.uid()
  where id = batch_value.id;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = batch_value.payroll_month_id;

  return jsonb_build_object(
    'ok', true,
    'import_id', batch_value.id,
    'updated_count', updated_count
  );
end;
$$;

create or replace function public.create_work_tariff_version(
  work_type_id_input uuid,
  rate_input numeric,
  effective_from_input date,
  reason_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.work_tariffs%rowtype;
  next_effective_from date;
begin
  perform public.payroll_assert_management_role();

  select min(effective_from)
  into next_effective_from
  from public.work_tariffs
  where work_type_id = work_type_id_input
    and effective_from > effective_from_input;

  update public.work_tariffs
  set effective_to = effective_from_input
  where work_type_id = work_type_id_input
    and effective_from < effective_from_input
    and (effective_to is null or effective_from_input < effective_to);

  insert into public.work_tariffs (
    work_type_id,
    rate,
    effective_from,
    effective_to,
    reason,
    created_by
  )
  values (
    work_type_id_input,
    rate_input,
    effective_from_input,
    next_effective_from,
    nullif(trim(reason_input), ''),
    auth.uid()
  )
  returning * into row_value;

  return to_jsonb(row_value);
end;
$$;

create or replace function public.create_daily_tariff_version(
  daily_rate_type_id_input uuid,
  rate_input numeric,
  effective_from_input date,
  reason_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.daily_rate_tariffs%rowtype;
  next_effective_from date;
begin
  perform public.payroll_assert_management_role();

  select min(effective_from)
  into next_effective_from
  from public.daily_rate_tariffs
  where daily_rate_type_id = daily_rate_type_id_input
    and effective_from > effective_from_input;

  update public.daily_rate_tariffs
  set effective_to = effective_from_input
  where daily_rate_type_id = daily_rate_type_id_input
    and effective_from < effective_from_input
    and (effective_to is null or effective_from_input < effective_to);

  insert into public.daily_rate_tariffs (
    daily_rate_type_id,
    rate,
    effective_from,
    effective_to,
    reason,
    created_by
  )
  values (
    daily_rate_type_id_input,
    rate_input,
    effective_from_input,
    next_effective_from,
    nullif(trim(reason_input), ''),
    auth.uid()
  )
  returning * into row_value;

  return to_jsonb(row_value);
end;
$$;

create or replace function public.create_work_with_tariff(
  name_input text,
  unit_id_input uuid,
  rate_input numeric,
  effective_from_input date,
  reason_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  work_value public.work_types%rowtype;
  tariff_value jsonb;
begin
  perform public.payroll_assert_management_role();

  insert into public.work_types (name, unit_id, created_by)
  values (trim(name_input), unit_id_input, auth.uid())
  returning * into work_value;

  tariff_value := public.create_work_tariff_version(
    work_value.id,
    rate_input,
    effective_from_input,
    reason_input
  );

  return jsonb_build_object(
    'work_type', to_jsonb(work_value),
    'tariff', tariff_value
  );
end;
$$;

create or replace function public.create_daily_rate_with_tariff(
  name_input text,
  rate_input numeric,
  effective_from_input date,
  reason_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  type_value public.daily_rate_types%rowtype;
  tariff_value jsonb;
begin
  perform public.payroll_assert_management_role();

  insert into public.daily_rate_types (name, created_by)
  values (trim(name_input), auth.uid())
  returning * into type_value;

  tariff_value := public.create_daily_tariff_version(
    type_value.id,
    rate_input,
    effective_from_input,
    reason_input
  );

  return jsonb_build_object(
    'daily_rate_type', to_jsonb(type_value),
    'tariff', tariff_value
  );
end;
$$;

create or replace function public.create_individual_tariff_version(
  employee_id_input uuid,
  work_type_id_input uuid,
  daily_rate_type_id_input uuid,
  rate_delta_input numeric,
  effective_from_input date,
  reason_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.employee_individual_tariffs%rowtype;
  next_effective_from date;
begin
  perform public.payroll_assert_management_role();

  if (work_type_id_input is null) = (daily_rate_type_id_input is null) then
    raise exception using errcode = '22023', message = 'PAYROLL_INDIVIDUAL_TARGET_INVALID';
  end if;

  if rate_delta_input < 0 and length(trim(coalesce(reason_input, ''))) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_NEGATIVE_TARIFF_REASON_REQUIRED';
  end if;

  select min(effective_from)
  into next_effective_from
  from public.employee_individual_tariffs
  where employee_id = employee_id_input
    and work_type_id is not distinct from work_type_id_input
    and daily_rate_type_id is not distinct from daily_rate_type_id_input
    and effective_from > effective_from_input;

  update public.employee_individual_tariffs
  set effective_to = effective_from_input
  where employee_id = employee_id_input
    and work_type_id is not distinct from work_type_id_input
    and daily_rate_type_id is not distinct from daily_rate_type_id_input
    and effective_from < effective_from_input
    and (effective_to is null or effective_from_input < effective_to);

  insert into public.employee_individual_tariffs (
    employee_id,
    work_type_id,
    daily_rate_type_id,
    rate_delta,
    effective_from,
    effective_to,
    reason,
    created_by
  )
  values (
    employee_id_input,
    work_type_id_input,
    daily_rate_type_id_input,
    rate_delta_input,
    effective_from_input,
    next_effective_from,
    nullif(trim(reason_input), ''),
    auth.uid()
  )
  returning * into row_value;

  return to_jsonb(row_value);
end;
$$;

create or replace function public.replace_employee_employment_periods(
  employee_id_input uuid,
  periods_input jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_periods jsonb := coalesce(periods_input, '[]'::jsonb);
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'EMPLOYMENT_PERIOD_ADMIN_REQUIRED';
  end if;

  if not exists (select 1 from public.profiles where id = employee_id_input) then
    raise exception using errcode = 'P0002', message = 'EMPLOYEE_NOT_FOUND';
  end if;

  if jsonb_typeof(normalized_periods) <> 'array' then
    raise exception using errcode = '22023', message = 'EMPLOYMENT_PERIOD_FORMAT_INVALID';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(normalized_periods) period
    where nullif(trim(period ->> 'start_date'), '') is null
       or (
         nullif(trim(period ->> 'end_date'), '') is not null
         and (period ->> 'end_date')::date < (period ->> 'start_date')::date
       )
  ) then
    raise exception using errcode = '22023', message = 'EMPLOYMENT_PERIOD_DATES_INVALID';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(normalized_periods) with ordinality first_period(value, position)
    join jsonb_array_elements(normalized_periods) with ordinality second_period(value, position)
      on first_period.position < second_period.position
     and daterange(
       (first_period.value ->> 'start_date')::date,
       coalesce(nullif(first_period.value ->> 'end_date', '')::date, 'infinity'::date),
       '[]'
     ) && daterange(
       (second_period.value ->> 'start_date')::date,
       coalesce(nullif(second_period.value ->> 'end_date', '')::date, 'infinity'::date),
       '[]'
     )
  ) then
    raise exception using errcode = '23P01', message = 'EMPLOYMENT_PERIOD_OVERLAP';
  end if;

  if exists (
    select 1
    from public.payroll_journal_entries entry
    where entry.employee_id = employee_id_input
      and entry.deleted_at is null
      and not exists (
        select 1
        from jsonb_array_elements(normalized_periods) period
        where (period ->> 'start_date')::date <= entry.work_date
          and (
            nullif(trim(period ->> 'end_date'), '') is null
            or entry.work_date <= (period ->> 'end_date')::date
          )
      )
  ) then
    raise exception using
      errcode = '23514',
      message = 'EMPLOYMENT_PERIOD_JOURNAL_CONFLICT';
  end if;

  delete from public.employee_employment_periods
  where employee_id = employee_id_input;

  insert into public.employee_employment_periods (
    employee_id,
    start_date,
    end_date,
    created_by
  )
  select
    employee_id_input,
    (period ->> 'start_date')::date,
    nullif(trim(period ->> 'end_date'), '')::date,
    auth.uid()
  from jsonb_array_elements(normalized_periods) period;
end;
$$;

create or replace view public.payroll_journal_view
with (security_invoker = true)
as
select
  entry.id,
  entry.work_date,
  entry.employee_id,
  profile.full_name as employee_name,
  entry.order_id,
  orders.order_number,
  entry.entry_kind::text as entry_kind,
  entry.work_type_id,
  work.name as work_name,
  entry.daily_rate_type_id,
  daily.name as daily_rate_name,
  entry.quantity,
  entry.unit_snapshot,
  entry.tariff_rate_snapshot,
  entry.individual_rate_snapshot,
  entry.calculated_amount,
  entry.amount_override,
  entry.amount_override_reason,
  entry.amount,
  entry.note,
  entry.reopen_request_id,
  entry.lock_version,
  entry.created_by,
  entry.updated_by,
  entry.created_at,
  entry.updated_at
from public.payroll_journal_entries entry
join public.profiles profile on profile.id = entry.employee_id
left join public.orders orders on orders.id = entry.order_id
left join public.work_types work on work.id = entry.work_type_id
left join public.daily_rate_types daily on daily.id = entry.daily_rate_type_id
where entry.deleted_at is null;

create or replace view public.payroll_month_list
with (security_invoker = true)
as
select
  month.id,
  month.year,
  month.month,
  month.status::text as status,
  month.version,
  month.lock_version,
  month.closed_by,
  closer.full_name as closed_by_name,
  month.closed_at,
  month.created_at,
  count(line.id)::integer as employee_count
from public.payroll_months month
left join public.payroll_month_lines line on line.payroll_month_id = month.id
left join public.profiles closer on closer.id = month.closed_by
group by month.id, closer.full_name;

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
for insert to authenticated
with check (
  public.has_any_role(array['admin', 'accountant'])
  and (created_by = auth.uid() or public.has_any_role(array['admin']))
);

drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists clients_insert on public.clients;
create policy clients_insert on public.clients
for insert to authenticated
with check (not public.has_any_role(array['employee']));

drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients
for update to authenticated
using (not public.has_any_role(array['employee']))
with check (not public.has_any_role(array['employee']));

drop policy if exists clients_delete on public.clients;
create policy clients_delete on public.clients
for delete to authenticated
using (
  not public.has_any_role(array['employee'])
  and not exists (
    select 1 from public.orders where orders.client_id = clients.id
  )
);

drop policy if exists dictionary_items_select on public.dictionary_items;
create policy dictionary_items_select on public.dictionary_items
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists raw_materials_select on public.raw_materials;
create policy raw_materials_select on public.raw_materials
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists processing_options_select on public.processing_options;
create policy processing_options_select on public.processing_options
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists finished_products_select on public.finished_products;
create policy finished_products_select on public.finished_products
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists finished_product_processes_select on public.finished_product_processes;
create policy finished_product_processes_select on public.finished_product_processes
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists services_select on public.services;
create policy services_select on public.services
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists projects_select on public.projects;
create policy projects_select on public.projects
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists orders_update_creator_before_approval on public.orders;
create policy orders_update_creator_before_approval on public.orders
for update to authenticated
using (
  not public.has_any_role(array['employee'])
  and created_by = auth.uid()
  and status in ('draft', 'pending_approval')
)
with check (
  not public.has_any_role(array['employee'])
  and created_by = auth.uid()
);

drop policy if exists orders_delete_creator_before_approval on public.orders;
create policy orders_delete_creator_before_approval on public.orders
for delete to authenticated
using (
  public.has_any_role(array['admin'])
  or (
    not public.has_any_role(array['employee'])
    and created_by = auth.uid()
    and status in ('draft', 'pending_approval')
  )
);

drop policy if exists order_lines_select_financial on public.order_lines;
create policy order_lines_select_financial on public.order_lines
for select to authenticated
using (
  not public.has_any_role(array['warehouse_manager', 'employee'])
);

drop policy if exists order_lines_insert_creator_before_approval on public.order_lines;
create policy order_lines_insert_creator_before_approval on public.order_lines
for insert to authenticated
with check (
  public.has_any_role(array['admin'])
  or (
    not public.has_any_role(array['employee'])
    and exists (
      select 1
      from public.orders order_row
      where order_row.id = order_id
        and order_row.created_by = auth.uid()
        and order_row.status in ('draft', 'pending_approval')
    )
  )
);

drop policy if exists order_lines_update_creator_before_approval on public.order_lines;
create policy order_lines_update_creator_before_approval on public.order_lines
for update to authenticated
using (
  public.has_any_role(array['admin'])
  or (
    not public.has_any_role(array['employee'])
    and exists (
      select 1
      from public.orders order_row
      where order_row.id = order_id
        and order_row.created_by = auth.uid()
        and order_row.status in ('draft', 'pending_approval')
    )
  )
)
with check (
  public.has_any_role(array['admin'])
  or (
    not public.has_any_role(array['employee'])
    and exists (
      select 1
      from public.orders order_row
      where order_row.id = order_id
        and order_row.created_by = auth.uid()
        and order_row.status in ('draft', 'pending_approval')
    )
  )
);

drop policy if exists order_lines_delete_creator_before_approval on public.order_lines;
create policy order_lines_delete_creator_before_approval on public.order_lines
for delete to authenticated
using (
  public.has_any_role(array['admin'])
  or (
    not public.has_any_role(array['employee'])
    and exists (
      select 1
      from public.orders order_row
      where order_row.id = order_id
        and order_row.created_by = auth.uid()
        and order_row.status in ('draft', 'pending_approval')
    )
  )
);

drop policy if exists order_status_history_select on public.order_status_history;
create policy order_status_history_select on public.order_status_history
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists pdf_exports_select on public.pdf_exports;
create policy pdf_exports_select on public.pdf_exports
for select to authenticated
using (not public.has_any_role(array['employee']));

drop policy if exists pdf_exports_insert on public.pdf_exports;
create policy pdf_exports_insert on public.pdf_exports
for insert to authenticated
with check (
  not public.has_any_role(array['employee'])
  and (generated_by = auth.uid() or generated_by is null)
);

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or public.has_any_role(array['admin', 'accountant', 'director'])
);

drop policy if exists employee_employment_periods_select
on public.employee_employment_periods;
create policy employee_employment_periods_select
on public.employee_employment_periods
for select to authenticated
using (
  employee_id = auth.uid()
  or public.has_any_role(array['admin', 'accountant', 'director'])
);

drop policy if exists employee_employment_periods_admin_insert
on public.employee_employment_periods;
drop policy if exists employee_employment_periods_admin_update
on public.employee_employment_periods;
drop policy if exists employee_employment_periods_admin_delete
on public.employee_employment_periods;

revoke insert, update, delete on public.employee_employment_periods from authenticated;

alter table public.measurement_units enable row level security;
alter table public.work_types enable row level security;
alter table public.work_tariffs enable row level security;
alter table public.daily_rate_types enable row level security;
alter table public.daily_rate_tariffs enable row level security;
alter table public.employee_individual_tariffs enable row level security;
alter table public.payroll_policy_versions enable row level security;
alter table public.payroll_months enable row level security;
alter table public.payroll_month_lines enable row level security;
alter table public.payroll_journal_entries enable row level security;
alter table public.payroll_daily_subentries enable row level security;
alter table public.payroll_report_versions enable row level security;
alter table public.payroll_report_line_snapshots enable row level security;
alter table public.payroll_reopen_requests enable row level security;
alter table public.payroll_export_logs enable row level security;
alter table public.payroll_idempotency_keys enable row level security;
alter table public.payroll_import_batches enable row level security;

create policy payroll_reference_management_select on public.measurement_units
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_reference_management_write on public.measurement_units
for all to authenticated
using (public.payroll_has_management_role())
with check (public.payroll_has_management_role());

create policy payroll_work_types_management_select on public.work_types
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_work_types_management_write on public.work_types
for all to authenticated
using (public.payroll_has_management_role())
with check (public.payroll_has_management_role());

create policy payroll_work_tariffs_management_select on public.work_tariffs
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_daily_types_management_select on public.daily_rate_types
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_daily_types_management_write on public.daily_rate_types
for all to authenticated
using (public.payroll_has_management_role())
with check (public.payroll_has_management_role());

create policy payroll_daily_tariffs_management_select on public.daily_rate_tariffs
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_individual_tariffs_management_select on public.employee_individual_tariffs
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_policy_management_select on public.payroll_policy_versions
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_policy_admin_write on public.payroll_policy_versions
for insert to authenticated
with check (public.has_any_role(array['admin', 'director']));

create policy payroll_months_management_select on public.payroll_months
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_months_employee_closed_select on public.payroll_months
for select to authenticated
using (
  public.current_user_role()::text = 'employee'
  and status = 'closed'
  and exists (
    select 1
    from public.payroll_report_versions version
    join public.payroll_report_line_snapshots snapshot
      on snapshot.report_version_id = version.id
    where version.payroll_month_id = payroll_months.id
      and snapshot.employee_id = auth.uid()
  )
);

create policy payroll_month_lines_management_select on public.payroll_month_lines
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_journal_management_select on public.payroll_journal_entries
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_journal_employee_closed_select on public.payroll_journal_entries
for select to authenticated
using (
  employee_id = auth.uid()
  and exists (
    select 1
    from public.payroll_months month
    where month.year = extract(year from payroll_journal_entries.work_date)::integer
      and month.month = extract(month from payroll_journal_entries.work_date)::integer
      and month.status = 'closed'
  )
);

create policy payroll_subentries_management_select on public.payroll_daily_subentries
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_subentries_employee_closed_select on public.payroll_daily_subentries
for select to authenticated
using (
  exists (
    select 1
    from public.payroll_journal_entries entry
    join public.payroll_months month
      on month.year = extract(year from entry.work_date)::integer
     and month.month = extract(month from entry.work_date)::integer
    where entry.id = payroll_daily_subentries.journal_entry_id
      and entry.employee_id = auth.uid()
      and month.status = 'closed'
  )
);

create policy payroll_versions_management_select on public.payroll_report_versions
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_versions_employee_select on public.payroll_report_versions
for select to authenticated
using (
  public.current_user_role()::text = 'employee'
  and exists (
    select 1
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = payroll_report_versions.id
      and snapshot.employee_id = auth.uid()
  )
);

create policy payroll_snapshots_management_select on public.payroll_report_line_snapshots
for select to authenticated
using (public.payroll_has_management_role());
create policy payroll_snapshots_employee_select on public.payroll_report_line_snapshots
for select to authenticated
using (employee_id = auth.uid());

create policy payroll_reopen_management_select on public.payroll_reopen_requests
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_exports_management_select on public.payroll_export_logs
for select to authenticated
using (public.payroll_has_management_role());

create policy payroll_imports_management_select on public.payroll_import_batches
for select to authenticated
using (public.payroll_has_management_role());

drop policy if exists audit_logs_insert on public.audit_logs;
drop policy if exists audit_logs_select_management on public.audit_logs;
create policy audit_logs_select_management on public.audit_logs
for select to authenticated
using (public.has_any_role(array['admin', 'accountant', 'director']));
revoke insert, update, delete on public.audit_logs from authenticated;

grant select, insert, update on public.measurement_units to authenticated;
grant select, insert, update on public.work_types to authenticated;
grant select on public.work_tariffs to authenticated;
grant select, insert, update on public.daily_rate_types to authenticated;
grant select on public.daily_rate_tariffs to authenticated;
grant select on public.employee_individual_tariffs to authenticated;
grant select, insert on public.payroll_policy_versions to authenticated;
grant select on public.payroll_months to authenticated;
grant select on public.payroll_month_lines to authenticated;
grant select on public.payroll_journal_entries to authenticated;
grant select on public.payroll_daily_subentries to authenticated;
grant select on public.payroll_report_versions to authenticated;
grant select on public.payroll_report_line_snapshots to authenticated;
grant select on public.payroll_reopen_requests to authenticated;
grant select on public.payroll_export_logs to authenticated;
grant select on public.payroll_import_batches to authenticated;
grant select on public.payroll_journal_view to authenticated;
grant select on public.payroll_month_list to authenticated;

revoke insert, update, delete on public.work_tariffs from authenticated;
revoke insert, update, delete on public.daily_rate_tariffs from authenticated;
revoke insert, update, delete on public.employee_individual_tariffs from authenticated;
revoke insert, update, delete on public.payroll_months from authenticated;
revoke insert, update, delete on public.payroll_month_lines from authenticated;
revoke insert, update, delete on public.payroll_journal_entries from authenticated;
revoke insert, update, delete on public.payroll_daily_subentries from authenticated;
revoke insert, update, delete on public.payroll_report_versions from authenticated;
revoke insert, update, delete on public.payroll_report_line_snapshots from authenticated;
revoke insert, update, delete on public.payroll_reopen_requests from authenticated;
revoke insert, update, delete on public.payroll_export_logs from authenticated;
revoke insert, update, delete on public.payroll_idempotency_keys from authenticated;
revoke insert, update, delete on public.payroll_import_batches from authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'measurement_units',
    'work_types',
    'daily_rate_types',
    'payroll_months',
    'payroll_month_lines',
    'payroll_reopen_requests'
  ]
  loop
    execute format(
      'drop trigger if exists %I_touch_updated_at on public.%I',
      table_name,
      table_name
    );
    execute format(
      'create trigger %I_touch_updated_at before update on public.%I '
      || 'for each row execute function public.touch_updated_at()',
      table_name,
      table_name
    );
  end loop;
end $$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'measurement_units',
    'work_types',
    'work_tariffs',
    'daily_rate_types',
    'daily_rate_tariffs',
    'employee_individual_tariffs',
    'payroll_policy_versions',
    'payroll_months',
    'payroll_month_lines',
    'payroll_journal_entries',
    'payroll_daily_subentries',
    'payroll_report_versions',
    'payroll_report_line_snapshots',
    'payroll_reopen_requests',
    'payroll_export_logs',
    'payroll_import_batches'
  ]
  loop
    execute format(
      'drop trigger if exists %I_audit_changes on public.%I',
      table_name,
      table_name
    );
    execute format(
      'create trigger %I_audit_changes after insert or update or delete on public.%I '
      || 'for each row execute function public.audit_row_change()',
      table_name,
      table_name
    );
  end loop;
end $$;

revoke all on function public.payroll_assert_management_role() from public;
revoke all on function public.payroll_employee_active(uuid, date) from public;
revoke all on function public.payroll_employed_days(uuid, date, date) from public;
revoke all on function public.payroll_policy_for_month(date) from public;
revoke all on function public.payroll_calculate_line(uuid) from public;
revoke all on function public.payroll_create_snapshot(uuid, uuid) from public;
revoke all on function public.create_payroll_month(integer, integer) from public;
revoke all on function public.upsert_payroll_journal_entry(jsonb) from public;
revoke all on function public.upsert_payroll_daily_entry(jsonb, jsonb) from public;
revoke all on function public.delete_payroll_journal_entry(uuid, text, integer) from public;
revoke all on function public.get_payroll_month_report(uuid) from public;
revoke all on function public.autosave_payroll_manual_value(jsonb) from public;
revoke all on function public.validate_payroll_month(uuid) from public;
revoke all on function public.close_payroll_month(uuid, integer, text) from public;
revoke all on function public.request_payroll_reopen(uuid, text) from public;
revoke all on function public.decide_payroll_reopen(uuid, text, text) from public;
revoke all on function public.cancel_payroll_reopen(uuid) from public;
revoke all on function public.reclose_payroll_month(uuid, uuid, text) from public;
revoke all on function public.compare_payroll_versions(uuid, integer, integer) from public;
revoke all on function public.log_payroll_export(uuid, text) from public;
revoke all on function public.import_payroll_month_preview(jsonb) from public;
revoke all on function public.commit_payroll_month_import(uuid) from public;
revoke all on function public.create_work_tariff_version(uuid, numeric, date, text) from public;
revoke all on function public.create_daily_tariff_version(uuid, numeric, date, text) from public;
revoke all on function public.create_work_with_tariff(text, uuid, numeric, date, text) from public;
revoke all on function public.create_daily_rate_with_tariff(text, numeric, date, text) from public;
revoke all on function public.create_individual_tariff_version(uuid, uuid, uuid, numeric, date, text) from public;
revoke all on function public.replace_employee_employment_periods(uuid, jsonb) from public;

grant execute on function public.payroll_has_management_role() to authenticated;
grant execute on function public.create_payroll_month(integer, integer) to authenticated;
grant execute on function public.upsert_payroll_journal_entry(jsonb) to authenticated;
grant execute on function public.upsert_payroll_daily_entry(jsonb, jsonb) to authenticated;
grant execute on function public.delete_payroll_journal_entry(uuid, text, integer) to authenticated;
grant execute on function public.get_payroll_month_report(uuid) to authenticated;
grant execute on function public.autosave_payroll_manual_value(jsonb) to authenticated;
grant execute on function public.validate_payroll_month(uuid) to authenticated;
grant execute on function public.close_payroll_month(uuid, integer, text) to authenticated;
grant execute on function public.request_payroll_reopen(uuid, text) to authenticated;
grant execute on function public.decide_payroll_reopen(uuid, text, text) to authenticated;
grant execute on function public.cancel_payroll_reopen(uuid) to authenticated;
grant execute on function public.reclose_payroll_month(uuid, uuid, text) to authenticated;
grant execute on function public.compare_payroll_versions(uuid, integer, integer) to authenticated;
grant execute on function public.log_payroll_export(uuid, text) to authenticated;
grant execute on function public.import_payroll_month_preview(jsonb) to authenticated;
grant execute on function public.commit_payroll_month_import(uuid) to authenticated;
grant execute on function public.create_work_tariff_version(uuid, numeric, date, text) to authenticated;
grant execute on function public.create_daily_tariff_version(uuid, numeric, date, text) to authenticated;
grant execute on function public.create_work_with_tariff(text, uuid, numeric, date, text) to authenticated;
grant execute on function public.create_daily_rate_with_tariff(text, numeric, date, text) to authenticated;
grant execute on function public.create_individual_tariff_version(uuid, uuid, uuid, numeric, date, text) to authenticated;
grant execute on function public.replace_employee_employment_periods(uuid, jsonb) to authenticated;
