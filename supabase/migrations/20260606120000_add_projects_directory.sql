create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  name text not null,
  start_date date not null,
  expected_end_date date not null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_name_required check (nullif(trim(name), '') is not null),
  constraint projects_dates_valid check (expected_end_date >= start_date)
);

create index if not exists projects_client_id_idx
on public.projects using btree (client_id);

create index if not exists projects_dates_idx
on public.projects using btree (start_date, expected_end_date);

alter table public.orders
add column if not exists project_id uuid references public.projects(id) on delete restrict;

create index if not exists orders_project_id_idx
on public.orders using btree (project_id);

drop trigger if exists projects_touch_updated_at on public.projects;
create trigger projects_touch_updated_at
before update on public.projects
for each row execute function public.touch_updated_at();

drop trigger if exists projects_audit_changes on public.projects;
create trigger projects_audit_changes
after insert or update or delete on public.projects
for each row execute function public.audit_row_change();

alter table public.projects enable row level security;

drop policy if exists projects_select on public.projects;
create policy projects_select on public.projects
for select to authenticated
using (true);

drop policy if exists projects_manage on public.projects;
create policy projects_manage on public.projects
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

grant select, insert, update, delete on public.projects to authenticated;
