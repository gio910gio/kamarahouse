alter table public.clients
add column if not exists phones jsonb not null default '[]'::jsonb;

update public.clients
set phones = jsonb_build_array(phone)
where phone is not null
  and trim(phone) <> ''
  and (phones is null or jsonb_array_length(phones) = 0);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clients_phones_is_array_check'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
    add constraint clients_phones_is_array_check
    check (jsonb_typeof(phones) = 'array' and jsonb_array_length(phones) <= 5);
  end if;
end $$;
