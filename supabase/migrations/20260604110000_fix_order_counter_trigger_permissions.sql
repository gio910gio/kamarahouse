create or replace function public.assign_order_number()
returns trigger
language plpgsql
security definer
set search_path = public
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

revoke all on function public.assign_order_number() from public;
grant execute on function public.assign_order_number() to authenticated;
