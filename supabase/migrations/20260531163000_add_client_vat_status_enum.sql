alter table public.clients
add column if not exists vat_status text;

update public.clients
set vat_status = case
  when is_vat_payer is true then 'vat'
  when is_vat_payer is false then 'exempt'
  else vat_status
end
where vat_status is null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clients_vat_status_check'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
    add constraint clients_vat_status_check
    check (vat_status is null or vat_status in ('vat', 'exempt', 'zero'));
  end if;
end $$;
