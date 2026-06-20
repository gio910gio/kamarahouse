create or replace function public.refresh_order_line_same_code_totals_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;

    return new;
  end if;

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
