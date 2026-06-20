alter table public.profiles
add column if not exists first_name text,
add column if not exists last_name text,
add column if not exists phone text,
add column if not exists email text,
add column if not exists personal_number text;

update public.profiles
set
  first_name = coalesce(
    nullif(first_name, ''),
    nullif(split_part(full_name, ' ', 1), '')
  ),
  last_name = coalesce(
    nullif(last_name, ''),
    nullif(trim(substring(full_name from length(split_part(full_name, ' ', 1)) + 1)), '')
  ),
  email = coalesce(
    nullif(email, ''),
    case when position('@' in coalesce(username, '')) > 0 then username else null end
  )
where full_name is not null;

create unique index if not exists profiles_email_unique
on public.profiles (lower(email))
where email is not null and trim(email) <> '';

create unique index if not exists profiles_personal_number_unique
on public.profiles (personal_number)
where personal_number is not null and trim(personal_number) <> '';

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_value text;
  profile_full_name text;
begin
  role_value = coalesce(new.raw_user_meta_data ->> 'role', 'operator');
  profile_full_name = coalesce(new.raw_user_meta_data ->> 'full_name', new.email, 'User');

  if role_value not in ('admin', 'director', 'manager', 'accountant', 'operator', 'warehouse_manager') then
    role_value = 'operator';
  end if;

  insert into public.profiles (
    id,
    username,
    full_name,
    first_name,
    last_name,
    phone,
    email,
    personal_number,
    role
  )
  values (
    new.id,
    new.email,
    profile_full_name,
    nullif(new.raw_user_meta_data ->> 'first_name', ''),
    nullif(new.raw_user_meta_data ->> 'last_name', ''),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    new.email,
    nullif(new.raw_user_meta_data ->> 'personal_number', ''),
    role_value::public.app_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;
