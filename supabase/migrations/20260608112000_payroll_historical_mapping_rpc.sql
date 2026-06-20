-- ისტორიული მიგრაციის mapping RPC-ები: admin ხელით აკავშირებს Excel-ის
-- თანამშრომელს profile-თან, Excel-ის სამუშაოს — work_type-თან.

create or replace function public.map_payroll_historical_employee(
  historical_employee_id_input uuid,
  profile_id_input uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.payroll_historical_employees%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'PAYROLL_HISTORICAL_ADMIN_REQUIRED';
  end if;

  if profile_id_input is not null
     and not exists (select 1 from public.profiles where id = profile_id_input) then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_PROFILE_NOT_FOUND';
  end if;

  update public.payroll_historical_employees
  set
    resolved_profile_id = profile_id_input,
    status = case
      when profile_id_input is null then 'unknown'
      else 'mapped'
    end,
    updated_at = now()
  where id = historical_employee_id_input
  returning * into row_value;

  if row_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_EMPLOYEE_NOT_FOUND';
  end if;

  return to_jsonb(row_value);
end;
$$;

create or replace function public.map_payroll_historical_work_type(
  historical_work_type_id_input uuid,
  work_type_id_input uuid,
  unit_id_input uuid,
  create_as_new_input boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.payroll_historical_work_types%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'PAYROLL_HISTORICAL_ADMIN_REQUIRED';
  end if;

  if work_type_id_input is not null
     and not exists (select 1 from public.work_types where id = work_type_id_input) then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_WORK_TYPE_NOT_FOUND';
  end if;

  if unit_id_input is null then
    raise exception using errcode = '23514', message = 'PAYROLL_HISTORICAL_UNIT_REQUIRED';
  end if;

  if not exists (select 1 from public.measurement_units where id = unit_id_input) then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_UNIT_NOT_FOUND';
  end if;

  update public.payroll_historical_work_types
  set
    resolved_work_type_id = work_type_id_input,
    resolved_unit_id = unit_id_input,
    create_as_new = coalesce(create_as_new_input, work_type_id_input is null),
    status = case
      when work_type_id_input is not null then 'mapped'
      when coalesce(create_as_new_input, true) then 'will_create'
      else 'skipped'
    end,
    updated_at = now()
  where id = historical_work_type_id_input
  returning * into row_value;

  if row_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_WORK_TYPE_NOT_FOUND';
  end if;

  return to_jsonb(row_value);
end;
$$;

create or replace function public.recompute_payroll_historical_reconciliation(import_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  diff_count integer;
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'PAYROLL_HISTORICAL_ADMIN_REQUIRED';
  end if;

  delete from public.payroll_historical_reconciliation
  where import_id = import_id_input;

  delete from public.payroll_historical_exceptions
  where import_id = import_id_input and row_type = 'reconciliation';

  insert into public.payroll_historical_reconciliation (
    import_id,
    excel_employee_id,
    year,
    month,
    excel_earned,
    system_earned,
    difference,
    within_tolerance
  )
  select
    month_row.import_id,
    month_row.excel_employee_id,
    month_row.year,
    month_row.month,
    month_row.earned_amount_excel,
    coalesce(round(sum(journal_row.total_amount), 2), 0) as system_earned,
    round(coalesce(sum(journal_row.total_amount), 0) - month_row.earned_amount_excel, 2) as difference,
    abs(coalesce(round(sum(journal_row.total_amount) - month_row.earned_amount_excel, 2), 0)) <= 0.01
  from public.payroll_historical_month_rows month_row
  left join public.payroll_historical_journal_rows journal_row
    on journal_row.import_id = month_row.import_id
   and journal_row.excel_employee_id = month_row.excel_employee_id
   and extract(year from journal_row.work_date)::integer = month_row.year
   and extract(month from journal_row.work_date)::integer = month_row.month
  where month_row.import_id = import_id_input
  group by
    month_row.import_id, month_row.excel_employee_id, month_row.year, month_row.month,
    month_row.earned_amount_excel;

  insert into public.payroll_historical_exceptions (
    import_id, row_type, category, message, raw_payload
  )
  select
    rec.import_id,
    'reconciliation',
    'RECONCILIATION_OUT_OF_TOLERANCE',
    format(
      'Excel-სა და სისტემას შორის სხვაობა > 0.01₾: %s/%s, Excel %s, სისტემა %s, diff %s',
      rec.year, rec.month, rec.excel_earned, rec.system_earned, rec.difference
    ),
    to_jsonb(rec)
  from public.payroll_historical_reconciliation rec
  where rec.import_id = import_id_input
    and not rec.within_tolerance;

  select count(*) into diff_count
  from public.payroll_historical_reconciliation
  where import_id = import_id_input and not within_tolerance;

  update public.payroll_historical_imports
  set
    status = case
      when (select bool_and(within_tolerance) from public.payroll_historical_reconciliation where import_id = import_id_input)
       and not exists (
         select 1 from public.payroll_historical_employees
         where import_id = import_id_input and status = 'unknown'
       )
       and not exists (
         select 1 from public.payroll_historical_work_types
         where import_id = import_id_input and resolved_unit_id is null
       )
      then 'reconciled'::public.payroll_historical_status
      else 'mapped'::public.payroll_historical_status
    end,
    exceptions_count = (
      select count(*) from public.payroll_historical_exceptions
      where import_id = import_id_input
    ),
    updated_at = now()
  where id = import_id_input;

  return jsonb_build_object(
    'import_id', import_id_input,
    'reconciliation_rows', (select count(*) from public.payroll_historical_reconciliation where import_id = import_id_input),
    'out_of_tolerance', diff_count,
    'status', (select status from public.payroll_historical_imports where id = import_id_input)
  );
end;
$$;

create or replace function public.signoff_payroll_historical_import(import_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  import_value public.payroll_historical_imports%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'PAYROLL_HISTORICAL_ADMIN_REQUIRED';
  end if;

  select * into import_value
  from public.payroll_historical_imports
  where id = import_id_input
  for update;

  if import_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_HISTORICAL_IMPORT_NOT_FOUND';
  end if;

  if import_value.status <> 'reconciled' then
    raise exception using errcode = '55000', message = 'PAYROLL_HISTORICAL_NOT_RECONCILED';
  end if;

  update public.payroll_historical_imports
  set
    signed_off = true,
    signed_off_by = auth.uid(),
    signed_off_at = now(),
    updated_at = now()
  where id = import_id_input
  returning * into import_value;

  return to_jsonb(import_value);
end;
$$;

revoke all on function public.map_payroll_historical_employee(uuid, uuid) from public;
revoke all on function public.map_payroll_historical_work_type(uuid, uuid, uuid, boolean) from public;
revoke all on function public.recompute_payroll_historical_reconciliation(uuid) from public;
revoke all on function public.signoff_payroll_historical_import(uuid) from public;

grant execute on function public.map_payroll_historical_employee(uuid, uuid) to authenticated;
grant execute on function public.map_payroll_historical_work_type(uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.recompute_payroll_historical_reconciliation(uuid) to authenticated;
grant execute on function public.signoff_payroll_historical_import(uuid) to authenticated;
