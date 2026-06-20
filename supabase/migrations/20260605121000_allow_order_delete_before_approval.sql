drop policy if exists orders_delete_creator_before_approval on public.orders;

create policy orders_delete_creator_before_approval on public.orders
for delete to authenticated
using (
  public.has_any_role(array['admin'])
  or (
    created_by = auth.uid()
    and status in ('draft', 'pending_approval')
  )
);

grant delete on public.orders to authenticated;
