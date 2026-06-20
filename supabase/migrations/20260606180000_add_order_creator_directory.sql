create or replace function public.get_order_creator_directory()
returns table (
  id uuid,
  full_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select distinct
    profile.id,
    profile.full_name
  from public.profiles profile
  join public.orders order_row on order_row.created_by = profile.id
  where auth.uid() is not null;
$$;

revoke all on function public.get_order_creator_directory() from public;
grant execute on function public.get_order_creator_directory() to authenticated;
