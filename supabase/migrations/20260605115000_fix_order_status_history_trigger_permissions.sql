create or replace function public.capture_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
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

revoke all on function public.capture_order_status_change() from public;
grant execute on function public.capture_order_status_change() to authenticated;
