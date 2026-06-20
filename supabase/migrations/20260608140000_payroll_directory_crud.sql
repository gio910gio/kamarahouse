create or replace function public.update_payroll_directory_item(
  item_kind_input text,
  item_id_input uuid,
  payload_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  unit_value public.measurement_units%rowtype;
  work_value public.work_types%rowtype;
  daily_value public.daily_rate_types%rowtype;
  individual_value public.employee_individual_tariffs%rowtype;
  policy_value public.payroll_policy_versions%rowtype;
  employee_id_value uuid;
  work_type_id_value uuid;
  daily_rate_type_id_value uuid;
  effective_from_value date;
  effective_to_value date;
  rate_delta_value numeric(14, 4);
  reason_value text;
begin
  perform public.payroll_assert_management_role();

  if item_kind_input = 'unit' then
    if length(trim(coalesce(payload_input ->> 'code', ''))) = 0
       or length(trim(coalesce(payload_input ->> 'name', ''))) = 0 then
      raise exception using errcode = '23514', message = 'PAYROLL_DIRECTORY_REQUIRED_FIELDS';
    end if;

    update public.measurement_units
    set
      code = trim(payload_input ->> 'code'),
      name = trim(payload_input ->> 'name'),
      decimal_places = (payload_input ->> 'decimal_places')::smallint
    where id = item_id_input
    returning * into unit_value;

    if unit_value.id is null then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    return to_jsonb(unit_value);
  end if;

  if item_kind_input = 'work' then
    select *
    into work_value
    from public.work_types
    where id = item_id_input
    for update;

    if work_value.id is null then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if length(trim(coalesce(payload_input ->> 'name', ''))) = 0
       or nullif(payload_input ->> 'unit_id', '') is null then
      raise exception using errcode = '23514', message = 'PAYROLL_DIRECTORY_REQUIRED_FIELDS';
    end if;

    if work_value.unit_id <> (payload_input ->> 'unit_id')::uuid
       and (
         exists (
           select 1
           from public.payroll_journal_entries
           where work_type_id = item_id_input
         )
         or exists (
           select 1
           from public.payroll_daily_subentries
           where work_type_id = item_id_input
         )
       ) then
      raise exception using errcode = '23503', message = 'PAYROLL_WORK_TYPE_UNIT_LOCKED';
    end if;

    update public.work_types
    set
      name = trim(payload_input ->> 'name'),
      unit_id = (payload_input ->> 'unit_id')::uuid
    where id = item_id_input
    returning * into work_value;

    return to_jsonb(work_value);
  end if;

  if item_kind_input = 'daily' then
    if length(trim(coalesce(payload_input ->> 'name', ''))) = 0 then
      raise exception using errcode = '23514', message = 'PAYROLL_DIRECTORY_REQUIRED_FIELDS';
    end if;

    update public.daily_rate_types
    set name = trim(payload_input ->> 'name')
    where id = item_id_input
    returning * into daily_value;

    if daily_value.id is null then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    return to_jsonb(daily_value);
  end if;

  if item_kind_input = 'individual' then
    select *
    into individual_value
    from public.employee_individual_tariffs
    where id = item_id_input
    for update;

    if individual_value.id is null then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (
      select 1
      from public.payroll_journal_entries
      where individual_tariff_id = item_id_input
    ) then
      raise exception using errcode = '23503', message = 'PAYROLL_INDIVIDUAL_TARIFF_IN_USE';
    end if;

    employee_id_value := nullif(payload_input ->> 'employee_id', '')::uuid;
    work_type_id_value := nullif(payload_input ->> 'work_type_id', '')::uuid;
    daily_rate_type_id_value := nullif(payload_input ->> 'daily_rate_type_id', '')::uuid;
    effective_from_value := nullif(payload_input ->> 'effective_from', '')::date;
    effective_to_value := nullif(payload_input ->> 'effective_to', '')::date;
    rate_delta_value := (payload_input ->> 'rate_delta')::numeric;
    reason_value := nullif(trim(payload_input ->> 'reason'), '');

    if employee_id_value is null
       or effective_from_value is null
       or (work_type_id_value is null) = (daily_rate_type_id_value is null) then
      raise exception using errcode = '23514', message = 'PAYROLL_DIRECTORY_REQUIRED_FIELDS';
    end if;

    if effective_to_value is not null and effective_to_value <= effective_from_value then
      raise exception using errcode = '23514', message = 'PAYROLL_TARIFF_DATES_INVALID';
    end if;

    if rate_delta_value < 0 and reason_value is null then
      raise exception using errcode = '23514', message = 'PAYROLL_NEGATIVE_TARIFF_REASON_REQUIRED';
    end if;

    if exists (
      select 1
      from public.employee_individual_tariffs tariff
      where tariff.id <> item_id_input
        and tariff.employee_id = employee_id_value
        and tariff.work_type_id is not distinct from work_type_id_value
        and tariff.daily_rate_type_id is not distinct from daily_rate_type_id_value
        and daterange(
          tariff.effective_from,
          coalesce(tariff.effective_to, 'infinity'::date),
          '[)'
        ) && daterange(
          effective_from_value,
          coalesce(effective_to_value, 'infinity'::date),
          '[)'
        )
    ) then
      raise exception using errcode = '23P01', message = 'PAYROLL_TARIFF_PERIOD_OVERLAP';
    end if;

    update public.employee_individual_tariffs
    set
      employee_id = employee_id_value,
      work_type_id = work_type_id_value,
      daily_rate_type_id = daily_rate_type_id_value,
      rate_delta = rate_delta_value,
      effective_from = effective_from_value,
      effective_to = effective_to_value,
      reason = reason_value
    where id = item_id_input
    returning * into individual_value;

    return to_jsonb(individual_value);
  end if;

  if item_kind_input = 'policy' then
    if not public.has_any_role(array['admin', 'director']) then
      raise exception using errcode = '42501', message = 'PAYROLL_POLICY_ADMIN_REQUIRED';
    end if;

    if exists (
      select 1
      from public.payroll_report_versions
      where policy_version_id = item_id_input
    ) then
      raise exception using errcode = '23503', message = 'PAYROLL_POLICY_VERSION_IN_USE';
    end if;

    if nullif(payload_input ->> 'effective_month', '') is null
       or length(trim(coalesce(payload_input ->> 'reason', ''))) = 0 then
      raise exception using errcode = '23514', message = 'PAYROLL_DIRECTORY_REQUIRED_FIELDS';
    end if;

    if exists (
      select 1
      from public.payroll_policy_versions
      where id <> item_id_input
        and effective_month = (payload_input ->> 'effective_month')::date
    ) then
      raise exception using errcode = '23505', message = 'PAYROLL_POLICY_MONTH_EXISTS';
    end if;

    update public.payroll_policy_versions
    set
      income_tax_rate = (payload_input ->> 'income_tax_rate')::numeric,
      pension_rate = (payload_input ->> 'pension_rate')::numeric,
      effective_month = (payload_input ->> 'effective_month')::date,
      reason = trim(payload_input ->> 'reason'),
      changed_by = auth.uid()
    where id = item_id_input
    returning * into policy_value;

    if policy_value.id is null then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    return to_jsonb(policy_value);
  end if;

  raise exception using errcode = '22023', message = 'PAYROLL_DIRECTORY_KIND_INVALID';
end;
$$;

create or replace function public.delete_payroll_directory_item(
  item_kind_input text,
  item_id_input uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  historical_in_use boolean := false;
begin
  perform public.payroll_assert_management_role();

  if item_kind_input = 'unit' then
    if not exists (select 1 from public.measurement_units where id = item_id_input) then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (select 1 from public.work_types where unit_id = item_id_input) then
      raise exception using errcode = '23503', message = 'PAYROLL_UNIT_IN_USE';
    end if;

    if to_regclass('public.payroll_historical_work_types') is not null then
      execute
        'select exists (
           select 1
           from public.payroll_historical_work_types
           where resolved_unit_id = $1
         )'
      into historical_in_use
      using item_id_input;
    end if;

    if historical_in_use then
      raise exception using errcode = '23503', message = 'PAYROLL_UNIT_IN_USE';
    end if;

    delete from public.measurement_units where id = item_id_input;
    return;
  end if;

  if item_kind_input = 'work' then
    if not exists (select 1 from public.work_types where id = item_id_input) then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (
         select 1 from public.payroll_journal_entries where work_type_id = item_id_input
       )
       or exists (
         select 1 from public.payroll_daily_subentries where work_type_id = item_id_input
       )
       or exists (
         select 1 from public.employee_individual_tariffs where work_type_id = item_id_input
       )
       then
      raise exception using errcode = '23503', message = 'PAYROLL_WORK_TYPE_IN_USE';
    end if;

    historical_in_use := false;
    if to_regclass('public.payroll_historical_work_types') is not null then
      execute
        'select exists (
           select 1
           from public.payroll_historical_work_types
           where resolved_work_type_id = $1
         )'
      into historical_in_use
      using item_id_input;
    end if;

    if historical_in_use then
      raise exception using errcode = '23503', message = 'PAYROLL_WORK_TYPE_IN_USE';
    end if;

    delete from public.work_tariffs where work_type_id = item_id_input;
    delete from public.work_types where id = item_id_input;
    return;
  end if;

  if item_kind_input = 'daily' then
    if not exists (select 1 from public.daily_rate_types where id = item_id_input) then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (
         select 1
         from public.payroll_journal_entries
         where daily_rate_type_id = item_id_input
       )
       or exists (
         select 1
         from public.employee_individual_tariffs
         where daily_rate_type_id = item_id_input
       ) then
      raise exception using errcode = '23503', message = 'PAYROLL_DAILY_TYPE_IN_USE';
    end if;

    delete from public.daily_rate_tariffs where daily_rate_type_id = item_id_input;
    delete from public.daily_rate_types where id = item_id_input;
    return;
  end if;

  if item_kind_input = 'individual' then
    if not exists (
      select 1
      from public.employee_individual_tariffs
      where id = item_id_input
    ) then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (
      select 1
      from public.payroll_journal_entries
      where individual_tariff_id = item_id_input
    ) then
      raise exception using errcode = '23503', message = 'PAYROLL_INDIVIDUAL_TARIFF_IN_USE';
    end if;

    delete from public.employee_individual_tariffs where id = item_id_input;
    return;
  end if;

  if item_kind_input = 'policy' then
    if not public.has_any_role(array['admin', 'director']) then
      raise exception using errcode = '42501', message = 'PAYROLL_POLICY_ADMIN_REQUIRED';
    end if;

    if not exists (
      select 1
      from public.payroll_policy_versions
      where id = item_id_input
    ) then
      raise exception using errcode = 'P0002', message = 'PAYROLL_DIRECTORY_ITEM_NOT_FOUND';
    end if;

    if exists (
      select 1
      from public.payroll_report_versions
      where policy_version_id = item_id_input
    ) then
      raise exception using errcode = '23503', message = 'PAYROLL_POLICY_VERSION_IN_USE';
    end if;

    delete from public.payroll_policy_versions where id = item_id_input;
    return;
  end if;

  raise exception using errcode = '22023', message = 'PAYROLL_DIRECTORY_KIND_INVALID';
end;
$$;

revoke all on function public.update_payroll_directory_item(text, uuid, jsonb) from public;
revoke all on function public.delete_payroll_directory_item(text, uuid) from public;

grant execute on function public.update_payroll_directory_item(text, uuid, jsonb) to authenticated;
grant execute on function public.delete_payroll_directory_item(text, uuid) to authenticated;
