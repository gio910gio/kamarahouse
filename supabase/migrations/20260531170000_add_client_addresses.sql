alter table public.clients
add column if not exists addresses jsonb not null default '[]'::jsonb;

update public.clients
set addresses = jsonb_build_array(address)
where address is not null
  and trim(address) <> ''
  and (addresses is null or jsonb_array_length(addresses) = 0);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clients_addresses_is_array_check'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
    add constraint clients_addresses_is_array_check
    check (jsonb_typeof(addresses) = 'array' and jsonb_array_length(addresses) <= 10);
  end if;
end $$;
