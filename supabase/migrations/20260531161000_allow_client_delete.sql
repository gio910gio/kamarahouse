drop policy if exists clients_delete on public.clients;
create policy clients_delete on public.clients
for delete to authenticated
using (
  not exists (
    select 1
    from public.orders
    where orders.client_id = clients.id
  )
);

grant delete on public.clients to authenticated;
