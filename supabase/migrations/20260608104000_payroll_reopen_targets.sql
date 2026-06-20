-- request_payroll_reopen-ში target_employee/target_journal_entry-ის ჩაყოლება.
-- დოკ. v1.2, თავი 20.3: „სავარაუდო ჩანაწერები: არასავალდებულო კონკრეტული თანამშრომელი/Journal ID."

drop function if exists public.request_payroll_reopen(uuid, text);

create or replace function public.request_payroll_reopen(
  month_id_input uuid,
  reason_input text,
  target_employee_id_input uuid default null,
  target_journal_entry_id_input uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  request_value public.payroll_reopen_requests%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['accountant']) then
    raise exception using errcode = '42501', message = 'PAYROLL_ACCOUNTANT_REQUIRED';
  end if;

  if length(trim(coalesce(reason_input, ''))) not between 10 and 2000 then
    raise exception using errcode = '22023', message = 'PAYROLL_REOPEN_REASON_INVALID';
  end if;

  if target_journal_entry_id_input is not null
     and not exists (
       select 1
       from public.payroll_journal_entries entry
       where entry.id = target_journal_entry_id_input
         and extract(year from entry.work_date)::integer
             = (select year from public.payroll_months where id = month_id_input)
         and extract(month from entry.work_date)::integer
             = (select month from public.payroll_months where id = month_id_input)
     ) then
    raise exception using errcode = '23514', message = 'PAYROLL_REOPEN_TARGET_INVALID';
  end if;

  if target_employee_id_input is not null
     and not exists (select 1 from public.profiles where id = target_employee_id_input) then
    raise exception using errcode = '23514', message = 'PAYROLL_REOPEN_EMPLOYEE_INVALID';
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  if month_value.status <> 'closed' then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_CLOSED';
  end if;

  insert into public.payroll_reopen_requests (
    payroll_month_id,
    requester_id,
    reason,
    target_employee_id,
    target_journal_entry_id
  )
  values (
    month_id_input,
    auth.uid(),
    trim(reason_input),
    target_employee_id_input,
    target_journal_entry_id_input
  )
  returning * into request_value;

  update public.payroll_months
  set
    status = 'reopen_requested',
    lock_version = lock_version + 1,
    updated_at = now()
  where id = month_id_input;

  return to_jsonb(request_value);
end;
$$;

revoke all on function public.request_payroll_reopen(uuid, text, uuid, uuid) from public;
grant execute on function public.request_payroll_reopen(uuid, text, uuid, uuid) to authenticated;
