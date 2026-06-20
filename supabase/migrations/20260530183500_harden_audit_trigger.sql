create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data jsonb;
  old_data jsonb;
  entity_uuid uuid;
  entity_code text;
begin
  if tg_op = 'DELETE' then
    row_data = to_jsonb(old);
    old_data = row_data;
    entity_uuid = old.id;
  else
    row_data = to_jsonb(new);
    old_data = case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
    entity_uuid = new.id;
  end if;

  entity_code = coalesce(
    row_data ->> 'order_number',
    row_data ->> 'code',
    row_data ->> 'name',
    row_data ->> 'full_name',
    row_data ->> 'id'
  );

  insert into public.audit_logs (action, entity_type, entity_id, entity_code, user_id, old_values, new_values, comment)
  values (
    lower(tg_op),
    tg_table_name,
    entity_uuid,
    entity_code,
    auth.uid(),
    old_data,
    case when tg_op = 'DELETE' then null else row_data end,
    'automatic audit trigger'
  );

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;
