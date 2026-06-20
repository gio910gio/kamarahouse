alter type public.app_role add value if not exists 'specialist';

alter table public.profiles
add column if not exists pension_enrolled boolean not null default false;

create table if not exists public.employee_employment_periods (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  start_date date not null,
  end_date date,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_employment_period_dates_valid
    check (end_date is null or end_date >= start_date)
);

create index if not exists employee_employment_periods_employee_idx
on public.employee_employment_periods (employee_id, start_date desc);

drop trigger if exists employee_employment_periods_touch_updated_at
on public.employee_employment_periods;
create trigger employee_employment_periods_touch_updated_at
before update on public.employee_employment_periods
for each row execute function public.touch_updated_at();

drop trigger if exists employee_employment_periods_audit_changes
on public.employee_employment_periods;
create trigger employee_employment_periods_audit_changes
after insert or update or delete on public.employee_employment_periods
for each row execute function public.audit_row_change();

alter table public.employee_employment_periods enable row level security;

drop policy if exists employee_employment_periods_select
on public.employee_employment_periods;
create policy employee_employment_periods_select
on public.employee_employment_periods
for select to authenticated
using (true);

drop policy if exists employee_employment_periods_admin_insert
on public.employee_employment_periods;
create policy employee_employment_periods_admin_insert
on public.employee_employment_periods
for insert to authenticated
with check (public.has_any_role(array['admin']));

drop policy if exists employee_employment_periods_admin_update
on public.employee_employment_periods;
create policy employee_employment_periods_admin_update
on public.employee_employment_periods
for update to authenticated
using (public.has_any_role(array['admin']))
with check (public.has_any_role(array['admin']));

drop policy if exists employee_employment_periods_admin_delete
on public.employee_employment_periods;
create policy employee_employment_periods_admin_delete
on public.employee_employment_periods
for delete to authenticated
using (public.has_any_role(array['admin']));

grant select, insert, update, delete
on public.employee_employment_periods
to authenticated;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
for select to authenticated
using (true);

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
    raise exception 'თანამშრომლის სამუშაო პერიოდების შეცვლა მხოლოდ ადმინს შეუძლია.';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = employee_id_input
  ) then
    raise exception 'თანამშრომელი ვერ მოიძებნა.';
  end if;

  if jsonb_typeof(normalized_periods) <> 'array' then
    raise exception 'სამუშაო პერიოდების ფორმატი არასწორია.';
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
    raise exception 'სამუშაო პერიოდის თარიღები არასწორია.';
  end if;

  if (
    select count(*)
    from jsonb_array_elements(normalized_periods) period
    where nullif(trim(period ->> 'end_date'), '') is null
  ) > 1 then
    raise exception 'ერთ თანამშრომელს მხოლოდ ერთი მიმდინარე სამუშაო პერიოდი შეიძლება ჰქონდეს.';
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

revoke all on function public.replace_employee_employment_periods(uuid, jsonb) from public;
grant execute on function public.replace_employee_employment_periods(uuid, jsonb) to authenticated;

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
  role_value = coalesce(new.raw_user_meta_data ->> 'role', 'operator');
  profile_full_name = coalesce(new.raw_user_meta_data ->> 'full_name', new.email, 'User');

  if role_value not in (
    'admin',
    'director',
    'manager',
    'accountant',
    'operator',
    'warehouse_manager',
    'specialist'
  ) then
    role_value = 'operator';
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
