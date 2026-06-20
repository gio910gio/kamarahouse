drop function if exists public.upsert_finished_product_from_order(uuid, uuid[], text, text, numeric);

create or replace function public.upsert_finished_product_from_order(
  source_raw_material_id uuid,
  selected_processing_option_ids uuid[],
  product_name text default null,
  product_unit text default 'sqm',
  product_price numeric default null,
  product_dimension_code text default null,
  product_thickness_code text default null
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
  dimension_code text;
  thickness_code text;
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

  dimension_code = coalesce(nullif(trim(product_dimension_code), ''), raw_row.dimension_code);
  thickness_code = coalesce(nullif(trim(product_thickness_code), ''), raw_row.thickness_code);

  generated_code = public.compose_finished_product_code(
    dimension_code,
    raw_row.stone_code,
    raw_row.surface_code,
    thickness_code,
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

grant execute on function public.upsert_finished_product_from_order(uuid, uuid[], text, text, numeric, text, text) to authenticated;
