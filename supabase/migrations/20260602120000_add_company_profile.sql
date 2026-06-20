create table if not exists public.company_profile (
  id smallint primary key default 1,
  name text,
  identification_number text,
  vat_status text,
  legal_address text,
  actual_address text,
  phone text,
  email text,
  website text,
  director_name text,
  bank_name text,
  bank_account text,
  comment text,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_profile_singleton check (id = 1),
  constraint company_profile_vat_status_check check (vat_status is null or vat_status in ('vat', 'exempt', 'zero'))
);

insert into public.company_profile (id)
values (1)
on conflict (id) do nothing;

drop trigger if exists company_profile_touch_updated_at on public.company_profile;
create trigger company_profile_touch_updated_at
before update on public.company_profile
for each row execute function public.touch_updated_at();

alter table public.company_profile enable row level security;

drop policy if exists company_profile_select_admin on public.company_profile;
create policy company_profile_select_admin on public.company_profile
for select to authenticated
using (public.has_any_role(array['admin']));

drop policy if exists company_profile_insert_admin on public.company_profile;
create policy company_profile_insert_admin on public.company_profile
for insert to authenticated
with check (public.has_any_role(array['admin']) and id = 1);

drop policy if exists company_profile_update_admin on public.company_profile;
create policy company_profile_update_admin on public.company_profile
for update to authenticated
using (public.has_any_role(array['admin']))
with check (public.has_any_role(array['admin']) and id = 1);

grant select, insert, update on public.company_profile to authenticated;
