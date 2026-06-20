-- პირადი ნომრის ხილვადობის ცენტრალიზებული შემოწმება.
-- დოკ. v1.2, თავი 28: სრული პნ ხილულია მხოლოდ accountant/admin/director-ისთვის
-- და თვით თანამშრომლისთვის. ცხრილების RLS უკვე ფარავს row-დონის წვდომას;
-- ეს helper-ი დარჩა მომავალი views/RPC-ებისთვის (export, audit, search).

create or replace function public.payroll_can_view_personal_number(target_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.payroll_has_management_role()
    or auth.uid() = target_employee_id;
$$;

create or replace function public.payroll_mask_personal_number(value text)
returns text
language sql
immutable
as $$
  select case
    when value is null or length(value) = 0 then null
    when length(value) <= 4 then repeat('*', length(value))
    else repeat('*', length(value) - 4) || substring(value from length(value) - 3)
  end;
$$;

grant execute on function public.payroll_can_view_personal_number(uuid) to authenticated;
grant execute on function public.payroll_mask_personal_number(text) to authenticated;
