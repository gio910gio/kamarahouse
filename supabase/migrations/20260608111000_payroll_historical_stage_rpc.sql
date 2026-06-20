-- Excel-ის ნორმალიზებული მონაცემების staging RPC.
-- დოკ. v1.2, თავი 31: მიგრაცია preview → mapping → reconciliation → commit.
-- ფაილს ხსნის ფრონტი (XLSX library), სერვერი იღებს მზა jsonb-ს.

create or replace function public.stage_payroll_historical_import(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  import_value public.payroll_historical_imports%rowtype;
  employee_record jsonb;
  work_record jsonb;
  journal_record jsonb;
  month_record jsonb;
  employee_id_value uuid;
  work_type_id_value uuid;
  staged_journal integer := 0;
  staged_months integer := 0;
  staged_employees integer := 0;
  staged_work_types integer := 0;
begin
  if auth.uid() is null or not public.has_any_role(array['admin']) then
    raise exception using errcode = '42501', message = 'PAYROLL_HISTORICAL_ADMIN_REQUIRED';
  end if;

  if jsonb_typeof(coalesce(payload, '{}'::jsonb)) <> 'object' then
    raise exception using errcode = '22023', message = 'PAYROLL_HISTORICAL_PAYLOAD_INVALID';
  end if;

  insert into public.payroll_historical_imports (
    file_name,
    file_hash,
    created_by
  )
  values (
    coalesce(nullif(trim(payload ->> 'file_name'), ''), 'historical-import.xlsx'),
    nullif(trim(payload ->> 'file_hash'), ''),
    auth.uid()
  )
  returning * into import_value;

  -- 1. Staging: employees
  for employee_record in
    select value
    from jsonb_array_elements(coalesce(payload -> 'employees', '[]'::jsonb))
  loop
    insert into public.payroll_historical_employees (
      import_id,
      excel_personal_number,
      excel_full_name
    )
    values (
      import_value.id,
      nullif(trim(employee_record ->> 'personal_number'), ''),
      coalesce(nullif(trim(employee_record ->> 'full_name'), ''), '—')
    )
    on conflict on constraint payroll_historical_employees_unique do nothing;

    staged_employees := staged_employees + 1;
  end loop;

  -- ავტომატური mapping personal_number-ით
  update public.payroll_historical_employees historical
  set
    resolved_profile_id = profile.id,
    status = 'mapped',
    updated_at = now()
  from public.profiles profile
  where historical.import_id = import_value.id
    and historical.excel_personal_number is not null
    and profile.personal_number = historical.excel_personal_number;

  -- დარჩენილი არასწორი mapping → 'unknown'
  update public.payroll_historical_employees
  set status = 'unknown', updated_at = now()
  where import_id = import_value.id
    and resolved_profile_id is null;

  -- exception ჩანაწერი არასწორი mapping-ისთვის
  insert into public.payroll_historical_exceptions (
    import_id, row_type, category, message, raw_payload
  )
  select
    import_value.id,
    'employee',
    'UNKNOWN_EMPLOYEE',
    'Excel-ში ნაპოვნი თანამშრომელი სისტემაში ვერ ხდება mapping-ი: '
      || coalesce(employee.excel_full_name, '?')
      || coalesce(' (პნ: ' || employee.excel_personal_number || ')', ''),
    jsonb_build_object(
      'historical_employee_id', employee.id,
      'excel_personal_number', employee.excel_personal_number,
      'excel_full_name', employee.excel_full_name
    )
  from public.payroll_historical_employees employee
  where employee.import_id = import_value.id
    and employee.status = 'unknown';

  -- 2. Staging: work_types
  for work_record in
    select value
    from jsonb_array_elements(coalesce(payload -> 'work_types', '[]'::jsonb))
  loop
    insert into public.payroll_historical_work_types (
      import_id,
      excel_description,
      excel_unit
    )
    values (
      import_value.id,
      coalesce(nullif(trim(work_record ->> 'description'), ''), '—'),
      nullif(trim(work_record ->> 'unit'), '')
    )
    on conflict on constraint payroll_historical_work_types_unique do nothing;

    staged_work_types := staged_work_types + 1;
  end loop;

  -- ავტომატური mapping work_types.name-ით (case-insensitive)
  update public.payroll_historical_work_types historical
  set
    resolved_work_type_id = work.id,
    resolved_unit_id = work.unit_id,
    status = 'mapped',
    create_as_new = false,
    updated_at = now()
  from public.work_types work
  where historical.import_id = import_value.id
    and lower(trim(work.name)) = lower(trim(historical.excel_description));

  -- ერთეულის mapping unit code-ით (Excel-ის unit სტრინგი)
  update public.payroll_historical_work_types historical
  set
    resolved_unit_id = unit.id,
    updated_at = now()
  from public.measurement_units unit
  where historical.import_id = import_value.id
    and historical.resolved_unit_id is null
    and historical.excel_unit is not null
    and (
      lower(trim(unit.code)) = lower(trim(historical.excel_unit))
      or lower(trim(unit.name)) = lower(trim(historical.excel_unit))
    );

  update public.payroll_historical_work_types
  set status = 'will_create', updated_at = now()
  where import_id = import_value.id
    and resolved_work_type_id is null
    and resolved_unit_id is not null;

  insert into public.payroll_historical_exceptions (
    import_id, row_type, category, message, raw_payload
  )
  select
    import_value.id,
    'work_type',
    'UNRESOLVED_UNIT',
    'სამუშაოს „' || work_type.excel_description || '" ერთეული Excel-ში არ ემთხვევა სისტემურს: ' || coalesce(work_type.excel_unit, '—'),
    to_jsonb(work_type)
  from public.payroll_historical_work_types work_type
  where work_type.import_id = import_value.id
    and work_type.resolved_unit_id is null;

  -- 3. Staging: journal rows
  for journal_record in
    select value
    from jsonb_array_elements(coalesce(payload -> 'journal_rows', '[]'::jsonb))
  loop
    select id into employee_id_value
    from public.payroll_historical_employees
    where import_id = import_value.id
      and coalesce(excel_personal_number, '')
          = coalesce(nullif(trim(journal_record ->> 'personal_number'), ''), '')
      and excel_full_name
          = coalesce(nullif(trim(journal_record ->> 'full_name'), ''), '—');

    select id into work_type_id_value
    from public.payroll_historical_work_types
    where import_id = import_value.id
      and excel_description
          = coalesce(nullif(trim(journal_record ->> 'work_description'), ''), '—');

    if employee_id_value is null or work_type_id_value is null then
      insert into public.payroll_historical_exceptions (
        import_id, row_type, row_number, category, message, raw_payload
      )
      values (
        import_value.id,
        'journal',
        (journal_record ->> 'row_number')::integer,
        'STAGING_MAPPING_FAILED',
        'ჟურნალის რიგი ვერ მიება employee/work staging-ის ჩანაწერს',
        journal_record
      );
      continue;
    end if;

    if (journal_record ->> 'quantity')::numeric is null
       or (journal_record ->> 'quantity')::numeric <= 0 then
      insert into public.payroll_historical_exceptions (
        import_id, row_type, row_number, category, message, raw_payload
      )
      values (
        import_value.id,
        'journal',
        (journal_record ->> 'row_number')::integer,
        'INVALID_QUANTITY',
        'რაოდენობა <= 0 ან არ არის',
        journal_record
      );
      continue;
    end if;

    insert into public.payroll_historical_journal_rows (
      import_id,
      excel_row_number,
      work_date,
      excel_employee_id,
      excel_work_type_id,
      quantity,
      unit_snapshot,
      unit_price,
      individual_price,
      total_amount,
      note
    )
    values (
      import_value.id,
      (journal_record ->> 'row_number')::integer,
      (journal_record ->> 'work_date')::date,
      employee_id_value,
      work_type_id_value,
      (journal_record ->> 'quantity')::numeric,
      coalesce(nullif(trim(journal_record ->> 'unit'), ''), '—'),
      coalesce((journal_record ->> 'unit_price')::numeric, 0),
      coalesce((journal_record ->> 'individual_price')::numeric, 0),
      coalesce((journal_record ->> 'total')::numeric, 0),
      nullif(trim(journal_record ->> 'note'), '')
    );

    staged_journal := staged_journal + 1;
  end loop;

  -- 4. Staging: month rows (ჯამური ხელფასი)
  for month_record in
    select value
    from jsonb_array_elements(coalesce(payload -> 'month_rows', '[]'::jsonb))
  loop
    select id into employee_id_value
    from public.payroll_historical_employees
    where import_id = import_value.id
      and coalesce(excel_personal_number, '')
          = coalesce(nullif(trim(month_record ->> 'personal_number'), ''), '')
      and excel_full_name
          = coalesce(nullif(trim(month_record ->> 'full_name'), ''), '—');

    if employee_id_value is null then
      insert into public.payroll_historical_exceptions (
        import_id, row_type, category, message, raw_payload
      )
      values (
        import_value.id,
        'month',
        'STAGING_MAPPING_FAILED',
        'თვის რიგი ვერ მიება employee staging-ის ჩანაწერს',
        month_record
      );
      continue;
    end if;

    insert into public.payroll_historical_month_rows (
      import_id,
      excel_employee_id,
      year,
      month,
      fixed_salary,
      earned_amount_excel,
      insurance_net,
      meal_net,
      bonus,
      note
    )
    values (
      import_value.id,
      employee_id_value,
      (month_record ->> 'year')::integer,
      (month_record ->> 'month')::integer,
      coalesce((month_record ->> 'fixed_salary')::numeric, 0),
      coalesce((month_record ->> 'earned_excel')::numeric, 0),
      coalesce((month_record ->> 'insurance_net')::numeric, 0),
      coalesce((month_record ->> 'meal_net')::numeric, 0),
      coalesce((month_record ->> 'bonus')::numeric, 0),
      nullif(trim(month_record ->> 'note'), '')
    )
    on conflict on constraint payroll_historical_month_rows_unique do update
    set
      fixed_salary = excluded.fixed_salary,
      earned_amount_excel = excluded.earned_amount_excel,
      insurance_net = excluded.insurance_net,
      meal_net = excluded.meal_net,
      bonus = excluded.bonus,
      note = excluded.note;

    staged_months := staged_months + 1;
  end loop;

  -- ბაჩის ჯამები
  update public.payroll_historical_imports
  set
    totals = jsonb_build_object(
      'employees', staged_employees,
      'work_types', staged_work_types,
      'journal_rows', staged_journal,
      'month_rows', staged_months
    ),
    exceptions_count = (
      select count(*) from public.payroll_historical_exceptions
      where import_id = import_value.id
    ),
    status = 'staged',
    updated_at = now()
  where id = import_value.id;

  return jsonb_build_object(
    'import_id', import_value.id,
    'totals', (select totals from public.payroll_historical_imports where id = import_value.id),
    'exceptions_count', (select exceptions_count from public.payroll_historical_imports where id = import_value.id),
    'status', 'staged'
  );
end;
$$;

revoke all on function public.stage_payroll_historical_import(jsonb) from public;
grant execute on function public.stage_payroll_historical_import(jsonb) to authenticated;
