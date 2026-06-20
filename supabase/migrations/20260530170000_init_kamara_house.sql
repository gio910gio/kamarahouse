create extension if not exists pgcrypto with schema extensions;

do $$
begin
  create type public.app_role as enum (
    'admin',
    'director',
    'manager',
    'accountant',
    'operator',
    'warehouse_manager'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.order_status as enum (
    'draft',
    'pending_approval',
    'in_production',
    'ready_for_delivery',
    'delivered',
    'closed',
    'cancelled'
  );
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.order_line_type as enum ('product', 'service');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.product_source as enum ('generated', 'manual');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.pdf_export_type as enum ('financial', 'warehouse');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  full_name text not null,
  role public.app_role not null default 'operator',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  identification_number text,
  phone text,
  address text,
  comment text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dictionary_items (
  id uuid primary key default gen_random_uuid(),
  group_key text not null,
  code text not null,
  name text not null,
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dictionary_items_group_code_unique unique (group_key, code)
);

create table if not exists public.raw_materials (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  dimension_id uuid references public.dictionary_items(id) on delete restrict,
  stone_id uuid references public.dictionary_items(id) on delete restrict,
  thickness_id uuid references public.dictionary_items(id) on delete restrict,
  color_id uuid references public.dictionary_items(id) on delete restrict,
  surface_id uuid references public.dictionary_items(id) on delete restrict,
  quality_code text not null check (quality_code in ('11', '22', '33', '44', '55', '66', '77')),
  country_id uuid references public.dictionary_items(id) on delete restrict,
  comment text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.processing_options (
  id uuid primary key default gen_random_uuid(),
  code integer not null unique check (code between 1 and 21),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finished_products (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  unit text not null default 'piece',
  base_price numeric(12, 2) check (base_price is null or base_price >= 0),
  source public.product_source not null default 'generated',
  raw_material_id uuid references public.raw_materials(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finished_product_processes (
  finished_product_id uuid not null references public.finished_products(id) on delete cascade,
  processing_option_id uuid not null references public.processing_options(id) on delete restrict,
  sort_order integer not null default 0,
  primary key (finished_product_id, processing_option_id)
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  base_price numeric(12, 2) check (base_price is null or base_price >= 0),
  calculation_unit text not null default 'piece',
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_counters (
  order_date date primary key,
  last_number integer not null default 0
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique,
  status public.order_status not null default 'draft',
  client_id uuid references public.clients(id) on delete restrict,
  client_name text not null,
  client_identification_number text,
  client_phone text,
  client_address text,
  project_name text,
  project_address text,
  order_date date not null default current_date,
  due_date date,
  comment text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  submitted_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  approval_removed_by uuid references public.profiles(id) on delete set null,
  approval_removed_at timestamptz,
  approval_removed_comment text,
  ready_by uuid references public.profiles(id) on delete set null,
  ready_at timestamptz,
  delivered_by uuid references public.profiles(id) on delete set null,
  delivered_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text,
  last_changed_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_cancel_reason_required check (
    status <> 'cancelled' or nullif(cancel_reason, '') is not null
  )
);

create table if not exists public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  line_no integer not null,
  line_type public.order_line_type not null,
  product_id uuid references public.finished_products(id) on delete restrict,
  service_id uuid references public.services(id) on delete restrict,
  code text not null,
  name text not null,
  unit text not null default 'piece',
  unit_price numeric(12, 2) not null default 0 check (unit_price >= 0),
  side text,
  note text,
  profile text,
  length_cm numeric(12, 2),
  width_cm numeric(12, 2),
  thickness_cm numeric(12, 2),
  pieces numeric(12, 3) default 1,
  manual_quantity numeric(12, 3),
  quantity numeric(14, 4) not null default 0,
  same_code_total_quantity numeric(14, 4),
  amount numeric(14, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_lines_line_no_unique unique (order_id, line_no),
  constraint order_lines_product_or_service check (
    (line_type = 'product' and product_id is not null and service_id is null)
    or (line_type = 'service' and service_id is not null and product_id is null)
  )
);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  changed_by uuid references public.profiles(id) on delete set null default auth.uid(),
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.pdf_exports (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  version integer not null,
  export_type public.pdf_export_type not null,
  storage_path text,
  generated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  generated_at timestamptz not null default now(),
  constraint pdf_exports_order_version_type_unique unique (order_id, version, export_type)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  entity_code text,
  user_id uuid references public.profiles(id) on delete set null default auth.uid(),
  old_values jsonb,
  new_values jsonb,
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists clients_name_idx on public.clients using btree (name);
create index if not exists dictionary_items_group_idx on public.dictionary_items using btree (group_key, is_active);
create index if not exists raw_materials_code_idx on public.raw_materials using btree (code);
create index if not exists finished_products_code_idx on public.finished_products using btree (code);
create index if not exists services_code_idx on public.services using btree (code);
create index if not exists orders_status_idx on public.orders using btree (status);
create index if not exists orders_order_date_idx on public.orders using btree (order_date);
create index if not exists orders_client_id_idx on public.orders using btree (client_id);
create index if not exists order_lines_order_id_idx on public.order_lines using btree (order_id);
create index if not exists order_lines_code_idx on public.order_lines using btree (code);
create index if not exists audit_logs_entity_idx on public.audit_logs using btree (entity_type, entity_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs using btree (created_at desc);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.assign_order_number()
returns trigger
language plpgsql
as $$
declare
  next_no integer;
  order_day date;
begin
  if new.order_number is not null then
    return new;
  end if;

  order_day = coalesce(new.order_date, current_date);
  new.order_date = order_day;

  insert into public.order_counters (order_date, last_number)
  values (order_day, 1)
  on conflict (order_date)
  do update set last_number = public.order_counters.last_number + 1
  returning last_number into next_no;

  new.order_number = 'SO-' || to_char(order_day, 'DDMMYY') || '/' || next_no::text;
  return new;
end;
$$;

create or replace function public.calculate_order_line_amounts()
returns trigger
language plpgsql
as $$
declare
  unit_key text;
  piece_count numeric;
begin
  unit_key = lower(trim(coalesce(new.unit, 'piece')));
  piece_count = coalesce(nullif(new.pieces, 0), 1);

  if new.line_type = 'service' then
    new.quantity = coalesce(new.manual_quantity, piece_count, 1);
  elsif unit_key in ('sqm', 'm2') then
    new.quantity = coalesce(new.length_cm, 0) * coalesce(new.width_cm, 0) / 10000 * piece_count;
  elsif unit_key in ('cbm', 'm3') then
    new.quantity = coalesce(new.length_cm, 0) * coalesce(new.width_cm, 0) * coalesce(new.thickness_cm, 0) / 1000000 * piece_count;
  elsif unit_key in ('piece', 'pcs') then
    new.quantity = piece_count;
  elsif unit_key in ('linear_m', 'lm') then
    new.quantity = coalesce(new.length_cm, 0) / 100 * piece_count;
  elsif unit_key in ('ton', 'tons') then
    new.quantity = coalesce(new.manual_quantity, 0);
  else
    new.quantity = coalesce(new.manual_quantity, piece_count, 1);
  end if;

  new.amount = round(coalesce(new.quantity, 0) * coalesce(new.unit_price, 0), 2);
  return new;
end;
$$;

create or replace function public.capture_order_status_change()
returns trigger
language plpgsql
as $$
begin
  if old.status is distinct from new.status then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    values (
      new.id,
      old.status,
      new.status,
      coalesce(new.last_changed_by, auth.uid()),
      coalesce(new.cancel_reason, new.approval_removed_comment)
    );
  end if;

  return new;
end;
$$;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_value text;
begin
  role_value = coalesce(new.raw_user_meta_data ->> 'role', 'operator');

  if role_value not in ('admin', 'director', 'manager', 'accountant', 'operator', 'warehouse_manager') then
    role_value = 'operator';
  end if;

  insert into public.profiles (id, username, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email, 'User'),
    role_value::public.app_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.current_user_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and is_active = true
  limit 1;
$$;

create or replace function public.has_any_role(roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role()::text = any(roles), false);
$$;

create or replace function public.compose_raw_material_code(
  dimension_code text,
  stone_code text,
  thickness_code text,
  color_code text,
  surface_code text,
  quality_code text,
  country_code text
)
returns text
language sql
immutable
as $$
  select concat_ws(
    '-',
    nullif(trim(dimension_code), ''),
    nullif(trim(stone_code), ''),
    nullif(trim(thickness_code), ''),
    nullif(trim(color_code), ''),
    nullif(trim(surface_code), ''),
    nullif(trim(quality_code), ''),
    nullif(trim(country_code), '')
  );
$$;

create or replace function public.compose_finished_product_code(
  dimension_code text,
  stone_code text,
  raw_surface_code text,
  thickness_code text,
  color_code text,
  process_codes text
)
returns text
language sql
immutable
as $$
  select 'P'
    || trim(dimension_code)
    || '-'
    || trim(stone_code)
    || trim(raw_surface_code)
    || '-'
    || trim(thickness_code)
    || trim(color_code)
    || trim(process_codes);
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists clients_touch_updated_at on public.clients;
create trigger clients_touch_updated_at
before update on public.clients
for each row execute function public.touch_updated_at();

drop trigger if exists dictionary_items_touch_updated_at on public.dictionary_items;
create trigger dictionary_items_touch_updated_at
before update on public.dictionary_items
for each row execute function public.touch_updated_at();

drop trigger if exists raw_materials_touch_updated_at on public.raw_materials;
create trigger raw_materials_touch_updated_at
before update on public.raw_materials
for each row execute function public.touch_updated_at();

drop trigger if exists processing_options_touch_updated_at on public.processing_options;
create trigger processing_options_touch_updated_at
before update on public.processing_options
for each row execute function public.touch_updated_at();

drop trigger if exists finished_products_touch_updated_at on public.finished_products;
create trigger finished_products_touch_updated_at
before update on public.finished_products
for each row execute function public.touch_updated_at();

drop trigger if exists services_touch_updated_at on public.services;
create trigger services_touch_updated_at
before update on public.services
for each row execute function public.touch_updated_at();

drop trigger if exists orders_assign_order_number on public.orders;
create trigger orders_assign_order_number
before insert on public.orders
for each row execute function public.assign_order_number();

drop trigger if exists orders_touch_updated_at on public.orders;
create trigger orders_touch_updated_at
before update on public.orders
for each row execute function public.touch_updated_at();

drop trigger if exists orders_status_history on public.orders;
create trigger orders_status_history
after update on public.orders
for each row execute function public.capture_order_status_change();

drop trigger if exists order_lines_calculate_amounts on public.order_lines;
create trigger order_lines_calculate_amounts
before insert or update on public.order_lines
for each row execute function public.calculate_order_line_amounts();

drop trigger if exists order_lines_touch_updated_at on public.order_lines;
create trigger order_lines_touch_updated_at
before update on public.order_lines
for each row execute function public.touch_updated_at();

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user_profile();

insert into public.dictionary_items (group_key, code, name, sort_order)
values
  ('unit', 'sqm', 'Square meter', 10),
  ('unit', 'cbm', 'Cubic meter', 20),
  ('unit', 'piece', 'Piece', 30),
  ('unit', 'linear_m', 'Linear meter', 40),
  ('unit', 'ton', 'Ton', 50),
  ('quality', '11', 'Quality 11', 10),
  ('quality', '22', 'Quality 22', 20),
  ('quality', '33', 'Quality 33', 30),
  ('quality', '44', 'Quality 44', 40),
  ('quality', '55', 'Quality 55', 50),
  ('quality', '66', 'Quality 66', 60),
  ('quality', '77', 'Quality 77', 70),
  ('country', 'GR', 'Greece', 10)
on conflict (group_key, code) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    updated_at = now();

insert into public.processing_options (code, name)
values
  (1, 'Product'),
  (2, 'Cut'),
  (3, 'Bush hammered'),
  (4, 'Polished'),
  (5, 'Conditioned'),
  (6, 'Brushed'),
  (7, 'Honed'),
  (8, 'Sandblasted'),
  (9, 'Wire brushed'),
  (10, 'Flamed'),
  (11, 'Semi smooth'),
  (12, 'Antiqued'),
  (13, 'Groove'),
  (14, 'Cornice'),
  (15, 'Striped'),
  (16, 'Chipped surface'),
  (17, 'Hard brushed'),
  (18, 'Relief'),
  (19, 'Tumbled'),
  (20, 'Leather'),
  (21, 'Breccia')
on conflict (code) do update
set name = excluded.name,
    updated_at = now();

create or replace view public.order_journal
with (security_invoker = true)
as
select
  o.order_number,
  o.status::text as status,
  o.client_name,
  o.client_identification_number,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  l.unit_price,
  l.amount,
  creator.full_name as created_by_name,
  approver.full_name as approved_by_name,
  o.created_at as created_at,
  o.approved_at,
  o.delivered_at,
  o.project_name,
  coalesce(l.note, o.comment) as comment
from public.orders o
join public.order_lines l on l.order_id = o.id
left join public.profiles creator on creator.id = o.created_by
left join public.profiles approver on approver.id = o.approved_by;

create or replace view public.warehouse_order_journal
as
select
  o.order_number,
  o.status::text as status,
  o.client_name,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  o.project_name,
  coalesce(l.note, o.comment) as comment
from public.orders o
join public.order_lines l on l.order_id = o.id;

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.dictionary_items enable row level security;
alter table public.raw_materials enable row level security;
alter table public.processing_options enable row level security;
alter table public.finished_products enable row level security;
alter table public.finished_product_processes enable row level security;
alter table public.services enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.order_status_history enable row level security;
alter table public.pdf_exports enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
for select to authenticated
using (id = auth.uid() or public.has_any_role(array['admin', 'director', 'manager']));

drop policy if exists profiles_admin_insert on public.profiles;
create policy profiles_admin_insert on public.profiles
for insert to authenticated
with check (public.has_any_role(array['admin']));

drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
for update to authenticated
using (public.has_any_role(array['admin']))
with check (public.has_any_role(array['admin']));

drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients
for select to authenticated
using (true);

drop policy if exists clients_insert on public.clients;
create policy clients_insert on public.clients
for insert to authenticated
with check (true);

drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients
for update to authenticated
using (true)
with check (true);

drop policy if exists dictionary_items_select on public.dictionary_items;
create policy dictionary_items_select on public.dictionary_items
for select to authenticated
using (true);

drop policy if exists dictionary_items_manage on public.dictionary_items;
create policy dictionary_items_manage on public.dictionary_items
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists raw_materials_select on public.raw_materials;
create policy raw_materials_select on public.raw_materials
for select to authenticated
using (true);

drop policy if exists raw_materials_manage on public.raw_materials;
create policy raw_materials_manage on public.raw_materials
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists processing_options_select on public.processing_options;
create policy processing_options_select on public.processing_options
for select to authenticated
using (true);

drop policy if exists processing_options_manage on public.processing_options;
create policy processing_options_manage on public.processing_options
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists finished_products_select on public.finished_products;
create policy finished_products_select on public.finished_products
for select to authenticated
using (true);

drop policy if exists finished_products_manage on public.finished_products;
create policy finished_products_manage on public.finished_products
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists finished_product_processes_select on public.finished_product_processes;
create policy finished_product_processes_select on public.finished_product_processes
for select to authenticated
using (true);

drop policy if exists finished_product_processes_manage on public.finished_product_processes;
create policy finished_product_processes_manage on public.finished_product_processes
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists services_select on public.services;
create policy services_select on public.services
for select to authenticated
using (true);

drop policy if exists services_manage on public.services;
create policy services_manage on public.services
for all to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
for select to authenticated
using (true);

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
for insert to authenticated
with check (
  public.has_any_role(array['admin', 'accountant', 'operator'])
  and (created_by = auth.uid() or public.has_any_role(array['admin']))
);

drop policy if exists orders_update_creator_before_approval on public.orders;
create policy orders_update_creator_before_approval on public.orders
for update to authenticated
using (created_by = auth.uid() and status in ('draft', 'pending_approval'))
with check (created_by = auth.uid());

drop policy if exists orders_update_approvers on public.orders;
create policy orders_update_approvers on public.orders
for update to authenticated
using (public.has_any_role(array['admin', 'manager', 'director']))
with check (public.has_any_role(array['admin', 'manager', 'director']));

drop policy if exists orders_update_warehouse on public.orders;
create policy orders_update_warehouse on public.orders
for update to authenticated
using (public.has_any_role(array['admin', 'warehouse_manager']))
with check (public.has_any_role(array['admin', 'warehouse_manager']));

drop policy if exists orders_update_accountant_close on public.orders;
create policy orders_update_accountant_close on public.orders
for update to authenticated
using (public.has_any_role(array['admin', 'accountant']))
with check (public.has_any_role(array['admin', 'accountant']));

drop policy if exists order_lines_select_financial on public.order_lines;
create policy order_lines_select_financial on public.order_lines
for select to authenticated
using (not public.has_any_role(array['warehouse_manager']));

drop policy if exists order_lines_insert_creator_before_approval on public.order_lines;
create policy order_lines_insert_creator_before_approval on public.order_lines
for insert to authenticated
with check (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
);

drop policy if exists order_lines_update_creator_before_approval on public.order_lines;
create policy order_lines_update_creator_before_approval on public.order_lines
for update to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
)
with check (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
);

drop policy if exists order_lines_delete_creator_before_approval on public.order_lines;
create policy order_lines_delete_creator_before_approval on public.order_lines
for delete to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
);

drop policy if exists order_status_history_select on public.order_status_history;
create policy order_status_history_select on public.order_status_history
for select to authenticated
using (true);

drop policy if exists pdf_exports_select on public.pdf_exports;
create policy pdf_exports_select on public.pdf_exports
for select to authenticated
using (true);

drop policy if exists pdf_exports_insert on public.pdf_exports;
create policy pdf_exports_insert on public.pdf_exports
for insert to authenticated
with check (generated_by = auth.uid() or generated_by is null);

drop policy if exists audit_logs_select_management on public.audit_logs;
create policy audit_logs_select_management on public.audit_logs
for select to authenticated
using (public.has_any_role(array['admin', 'manager', 'director']));

drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_insert on public.audit_logs
for insert to authenticated
with check (user_id = auth.uid() or user_id is null);

grant usage on schema public to anon, authenticated;
grant select on public.dictionary_items to anon;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.clients to authenticated;
grant select, insert, update on public.dictionary_items to authenticated;
grant select, insert, update on public.raw_materials to authenticated;
grant select, insert, update on public.processing_options to authenticated;
grant select, insert, update on public.finished_products to authenticated;
grant select, insert, update on public.finished_product_processes to authenticated;
grant select, insert, update on public.services to authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update, delete on public.order_lines to authenticated;
grant select on public.order_status_history to authenticated;
grant select, insert on public.pdf_exports to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant select on public.order_journal to authenticated;
grant select on public.warehouse_order_journal to authenticated;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.has_any_role(text[]) to authenticated;
grant execute on function public.compose_raw_material_code(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.compose_finished_product_code(text, text, text, text, text, text) to authenticated;
