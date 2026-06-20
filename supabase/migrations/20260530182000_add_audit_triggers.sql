create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  entity_uuid uuid;
  entity_code text;
begin
  if tg_op = 'DELETE' then
    entity_uuid = old.id;
    entity_code = coalesce(old.order_number, old.code, old.name, old.full_name, old.id::text);

    insert into public.audit_logs (action, entity_type, entity_id, entity_code, user_id, old_values, comment)
    values (lower(tg_op), tg_table_name, entity_uuid, entity_code, auth.uid(), to_jsonb(old), 'automatic audit trigger');

    return old;
  end if;

  entity_uuid = new.id;
  entity_code = coalesce(new.order_number, new.code, new.name, new.full_name, new.id::text);

  insert into public.audit_logs (action, entity_type, entity_id, entity_code, user_id, old_values, new_values, comment)
  values (
    lower(tg_op),
    tg_table_name,
    entity_uuid,
    entity_code,
    auth.uid(),
    case when tg_op = 'UPDATE' then to_jsonb(old) else null end,
    to_jsonb(new),
    'automatic audit trigger'
  );

  return new;
end;
$$;

drop trigger if exists clients_audit_changes on public.clients;
create trigger clients_audit_changes
after insert or update or delete on public.clients
for each row execute function public.audit_row_change();

drop trigger if exists dictionary_items_audit_changes on public.dictionary_items;
create trigger dictionary_items_audit_changes
after insert or update or delete on public.dictionary_items
for each row execute function public.audit_row_change();

drop trigger if exists raw_materials_audit_changes on public.raw_materials;
create trigger raw_materials_audit_changes
after insert or update or delete on public.raw_materials
for each row execute function public.audit_row_change();

drop trigger if exists processing_options_audit_changes on public.processing_options;
create trigger processing_options_audit_changes
after insert or update or delete on public.processing_options
for each row execute function public.audit_row_change();

drop trigger if exists finished_products_audit_changes on public.finished_products;
create trigger finished_products_audit_changes
after insert or update or delete on public.finished_products
for each row execute function public.audit_row_change();

drop trigger if exists services_audit_changes on public.services;
create trigger services_audit_changes
after insert or update or delete on public.services
for each row execute function public.audit_row_change();

drop trigger if exists orders_audit_changes on public.orders;
create trigger orders_audit_changes
after insert or update or delete on public.orders
for each row execute function public.audit_row_change();

drop trigger if exists order_lines_audit_changes on public.order_lines;
create trigger order_lines_audit_changes
after insert or update or delete on public.order_lines
for each row execute function public.audit_row_change();

drop trigger if exists profiles_audit_changes on public.profiles;
create trigger profiles_audit_changes
after insert or update or delete on public.profiles
for each row execute function public.audit_row_change();

grant execute on function public.audit_row_change() to authenticated;
