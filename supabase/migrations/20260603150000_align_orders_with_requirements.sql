create or replace function public.upsert_finished_product_from_order(
  source_raw_material_id uuid,
  selected_processing_option_ids uuid[],
  product_name text default null,
  product_unit text default 'sqm',
  product_price numeric default null
)
returns public.finished_products
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_row record;
  process_count integer;
  has_standalone_product boolean;
  process_codes text;
  process_names text;
  generated_code text;
  generated_name text;
  product_row public.finished_products;
begin
  if not public.has_any_role(array['admin', 'accountant', 'operator']) then
    raise exception 'ამ როლს მზა პროდუქტის გენერაციის უფლება არ აქვს.';
  end if;

  select
    rm.*,
    dimension.code as dimension_code,
    stone.code as stone_code,
    stone.name as stone_name,
    thickness.code as thickness_code,
    thickness.name as thickness_name,
    color.code as color_code,
    color.name as color_name,
    surface.code as surface_code
  into raw_row
  from public.raw_materials rm
  left join public.dictionary_items dimension on dimension.id = rm.dimension_id
  left join public.dictionary_items stone on stone.id = rm.stone_id
  left join public.dictionary_items thickness on thickness.id = rm.thickness_id
  left join public.dictionary_items color on color.id = rm.color_id
  left join public.dictionary_items surface on surface.id = rm.surface_id
  where rm.id = source_raw_material_id
    and rm.is_active = true;

  if not found then
    raise exception 'ნედლეული ვერ მოიძებნა.';
  end if;

  select
    count(*)::integer,
    coalesce(bool_or(po.code = 1), false),
    string_agg(po.code::text, '' order by selected_options.ordinality),
    string_agg(po.name, ' + ' order by selected_options.ordinality)
  into process_count, has_standalone_product, process_codes, process_names
  from unnest(coalesce(selected_processing_option_ids, array[]::uuid[])) with ordinality as selected_options(id, ordinality)
  join public.processing_options po on po.id = selected_options.id
  where po.is_active = true;

  if coalesce(process_count, 0) = 0 then
    raise exception 'აირჩიე მინიმუმ ერთი დამუშავება.';
  end if;

  if has_standalone_product and process_count > 1 then
    raise exception 'კოდი 1 დამოუკიდებელია და სხვა დამუშავებასთან ერთად ვერ დაემატება.';
  end if;

  generated_code = public.compose_finished_product_code(
    raw_row.dimension_code,
    raw_row.stone_code,
    raw_row.surface_code,
    raw_row.thickness_code,
    raw_row.color_code,
    process_codes
  );

  generated_name = coalesce(
    nullif(trim(product_name), ''),
    nullif(concat_ws(' ', raw_row.stone_name, raw_row.thickness_name, raw_row.color_name, process_names), ''),
    generated_code
  );

  insert into public.finished_products (
    code,
    name,
    unit,
    base_price,
    source,
    raw_material_id,
    created_by
  )
  values (
    generated_code,
    generated_name,
    coalesce(nullif(trim(product_unit), ''), 'sqm'),
    product_price,
    'generated',
    source_raw_material_id,
    auth.uid()
  )
  on conflict (code) do update
  set code = excluded.code
  returning * into product_row;

  insert into public.finished_product_processes (
    finished_product_id,
    processing_option_id,
    sort_order
  )
  select
    product_row.id,
    selected_options.id,
    selected_options.ordinality::integer
  from unnest(coalesce(selected_processing_option_ids, array[]::uuid[])) with ordinality as selected_options(id, ordinality)
  join public.processing_options po on po.id = selected_options.id
  where po.is_active = true
  on conflict (finished_product_id, processing_option_id) do update
  set sort_order = excluded.sort_order;

  return product_row;
end;
$$;

create or replace function public.refresh_order_line_same_code_totals(target_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.order_lines line
  set same_code_total_quantity = totals.total_quantity
  from (
    select code, sum(quantity) as total_quantity
    from public.order_lines
    where order_id = target_order_id
      and line_type = 'product'
    group by code
  ) totals
  where line.order_id = target_order_id
    and line.line_type = 'product'
    and line.code = totals.code;

  update public.order_lines
  set same_code_total_quantity = null
  where order_id = target_order_id
    and line_type = 'service';
end;
$$;

create or replace function public.refresh_order_line_same_code_totals_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_order_line_same_code_totals(old.order_id);
    return old;
  end if;

  perform public.refresh_order_line_same_code_totals(new.order_id);

  if tg_op = 'UPDATE' and old.order_id is distinct from new.order_id then
    perform public.refresh_order_line_same_code_totals(old.order_id);
  end if;

  return new;
end;
$$;

drop trigger if exists order_lines_refresh_same_code_totals on public.order_lines;
create trigger order_lines_refresh_same_code_totals
after insert or update or delete on public.order_lines
for each row execute function public.refresh_order_line_same_code_totals_trigger();

select public.refresh_order_line_same_code_totals(order_id)
from (
  select distinct order_id
  from public.order_lines
) orders_with_lines;

drop view if exists public.warehouse_order_journal;
drop view if exists public.order_journal;

create or replace view public.order_journal
with (security_invoker = true)
as
select
  o.order_number,
  o.status::text as status,
  o.client_name,
  o.client_identification_number,
  l.line_no,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  l.same_code_total_quantity,
  l.unit_price,
  l.amount,
  l.side,
  l.note,
  l.profile,
  l.length_cm,
  l.width_cm,
  l.thickness_cm,
  l.pieces,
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
  l.line_no,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  l.same_code_total_quantity,
  l.side,
  l.note,
  l.profile,
  l.length_cm,
  l.width_cm,
  l.thickness_cm,
  l.pieces,
  o.project_name,
  coalesce(l.note, o.comment) as comment
from public.orders o
join public.order_lines l on l.order_id = o.id;

grant select on public.order_journal to authenticated;
grant select on public.warehouse_order_journal to authenticated;

drop policy if exists order_lines_insert_creator_before_approval on public.order_lines;
create policy order_lines_insert_creator_before_approval on public.order_lines
for insert to authenticated
with check (
  public.has_any_role(array['admin'])
  or exists (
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
  public.has_any_role(array['admin'])
  or exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
)
with check (
  public.has_any_role(array['admin'])
  or exists (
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
  public.has_any_role(array['admin'])
  or exists (
    select 1
    from public.orders o
    where o.id = order_id
      and o.created_by = auth.uid()
      and o.status in ('draft', 'pending_approval')
  )
);

grant execute on function public.upsert_finished_product_from_order(uuid, uuid[], text, text, numeric) to authenticated;
grant execute on function public.refresh_order_line_same_code_totals(uuid) to authenticated;
