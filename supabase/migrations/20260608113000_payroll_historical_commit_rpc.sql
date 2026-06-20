-- ისტორიული მიგრაციის commit RPC.
-- ერთ transaction-ში ქმნის: work_types (create_as_new), work_tariffs (price-change-დან),
-- employee_individual_tariffs (individual_price-დან), payroll_months (CLOSED, v1),
-- payroll_month_lines, payroll_journal_entries (snapshot-ით), payroll_report_versions
-- და payroll_report_line_snapshots. ერთი rows-ის ჩავარდნაც წყვეტს მთლიან commit-ს.

create or replace function public.commit_payroll_historical_import(import_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  import_value public.payroll_historical_imports%rowtype;
  work_record record;
  tariff_record record;
  individual_record record;
  month_record record;
  journal_record record;
  fact_record record;
  new_work_type_id uuid;
  new_month_id uuid;
  new_version_id uuid;
  policy_id_value uuid;
  created_work_types integer := 0;
  created_tariffs integer := 0;
  created_individuals integer := 0;
  created_months integer := 0;
  created_lines integer := 0;
  created_entries integer := 0;
  created_versions integer := 0;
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

  if import_value.status <> 'reconciled' or not import_value.signed_off then
    raise exception using errcode = '55000', message = 'PAYROLL_HISTORICAL_NOT_READY';
  end if;

  if exists (
    select 1 from public.payroll_historical_employees
    where import_id = import_id_input and status <> 'mapped'
  ) then
    raise exception using errcode = '23514', message = 'PAYROLL_HISTORICAL_EMPLOYEE_UNMAPPED';
  end if;

  if exists (
    select 1 from public.payroll_historical_work_types
    where import_id = import_id_input
      and status not in ('mapped', 'will_create')
  ) then
    raise exception using errcode = '23514', message = 'PAYROLL_HISTORICAL_WORK_TYPE_UNRESOLVED';
  end if;

  update public.payroll_historical_imports
  set status = 'committing', updated_at = now()
  where id = import_id_input;

  -- 1. Create new work_types (where create_as_new = true and resolved_work_type_id is null)
  for work_record in
    select id, excel_description, resolved_unit_id
    from public.payroll_historical_work_types
    where import_id = import_id_input
      and status = 'will_create'
      and resolved_work_type_id is null
  loop
    insert into public.work_types (name, unit_id, created_by)
    values (work_record.excel_description, work_record.resolved_unit_id, auth.uid())
    returning id into new_work_type_id;

    update public.payroll_historical_work_types
    set
      resolved_work_type_id = new_work_type_id,
      status = 'mapped',
      updated_at = now()
    where id = work_record.id;

    created_work_types := created_work_types + 1;
  end loop;

  -- 2. Create work_tariffs (each distinct unit_price = one version)
  for tariff_record in
    with price_dates as (
      select
        historical_work.resolved_work_type_id as work_type_id,
        journal.unit_price as rate,
        min(journal.work_date) as effective_from
      from public.payroll_historical_journal_rows journal
      join public.payroll_historical_work_types historical_work
        on historical_work.id = journal.excel_work_type_id
      where journal.import_id = import_id_input
        and journal.unit_price > 0
      group by historical_work.resolved_work_type_id, journal.unit_price
    )
    select
      work_type_id,
      rate,
      effective_from,
      lead(effective_from) over (partition by work_type_id order by effective_from) as effective_to
    from price_dates
    order by work_type_id, effective_from
  loop
    if exists (
      select 1
      from public.work_tariffs
      where work_type_id = tariff_record.work_type_id
        and rate = tariff_record.rate
        and effective_from = tariff_record.effective_from
    ) then
      continue;
    end if;

    -- შემოწმება overlap-ისთვის (კონფლიქტი არსებულ ცოცხალ ტარიფთან)
    if exists (
      select 1
      from public.work_tariffs existing
      where existing.work_type_id = tariff_record.work_type_id
        and daterange(existing.effective_from, coalesce(existing.effective_to, 'infinity'::date), '[)')
            && daterange(tariff_record.effective_from, coalesce(tariff_record.effective_to, 'infinity'::date), '[)')
    ) then
      insert into public.payroll_historical_exceptions (
        import_id, row_type, category, message, raw_payload
      )
      values (
        import_id_input, 'tariff', 'TARIFF_OVERLAP_EXISTING',
        format('არსებული ტარიფი ფარავს იმპორტირებულ პერიოდს: work_type %s, %s', tariff_record.work_type_id, tariff_record.effective_from),
        to_jsonb(tariff_record)
      );
      raise exception using
        errcode = '23P01',
        message = 'PAYROLL_HISTORICAL_TARIFF_OVERLAP',
        detail = format('work_type %s overlaps existing tariff at %s', tariff_record.work_type_id, tariff_record.effective_from);
    end if;

    insert into public.work_tariffs (
      work_type_id, rate, effective_from, effective_to, reason, created_by
    )
    values (
      tariff_record.work_type_id,
      tariff_record.rate,
      tariff_record.effective_from,
      tariff_record.effective_to,
      'Historical import',
      auth.uid()
    );

    created_tariffs := created_tariffs + 1;
  end loop;

  -- 3. Create employee_individual_tariffs (per employee/work_type from individual_price)
  for individual_record in
    with deltas as (
      select
        historical_emp.resolved_profile_id as employee_id,
        historical_work.resolved_work_type_id as work_type_id,
        journal.individual_price as rate_delta,
        min(journal.work_date) as effective_from
      from public.payroll_historical_journal_rows journal
      join public.payroll_historical_employees historical_emp
        on historical_emp.id = journal.excel_employee_id
      join public.payroll_historical_work_types historical_work
        on historical_work.id = journal.excel_work_type_id
      where journal.import_id = import_id_input
        and journal.individual_price <> 0
      group by historical_emp.resolved_profile_id, historical_work.resolved_work_type_id, journal.individual_price
    )
    select
      employee_id, work_type_id, rate_delta, effective_from,
      lead(effective_from) over (
        partition by employee_id, work_type_id
        order by effective_from
      ) as effective_to
    from deltas
    order by employee_id, work_type_id, effective_from
  loop
    if exists (
      select 1
      from public.employee_individual_tariffs
      where employee_id = individual_record.employee_id
        and work_type_id = individual_record.work_type_id
        and rate_delta = individual_record.rate_delta
        and effective_from = individual_record.effective_from
    ) then
      continue;
    end if;

    insert into public.employee_individual_tariffs (
      employee_id, work_type_id, rate_delta,
      effective_from, effective_to, reason, created_by
    )
    values (
      individual_record.employee_id,
      individual_record.work_type_id,
      individual_record.rate_delta,
      individual_record.effective_from,
      individual_record.effective_to,
      case
        when individual_record.rate_delta < 0 then 'Historical import (negative delta)'
        else 'Historical import'
      end,
      auth.uid()
    );

    created_individuals := created_individuals + 1;
  end loop;

  -- 4. Iterate months chronologically
  for month_record in
    select distinct year, month
    from public.payroll_historical_month_rows
    where import_id = import_id_input
    order by year, month
  loop
    -- შემოწმება არსებული თვისთვის
    if exists (
      select 1 from public.payroll_months
      where year = month_record.year and month = month_record.month
    ) then
      raise exception using
        errcode = '23505',
        message = 'PAYROLL_HISTORICAL_MONTH_EXISTS',
        detail = format('%s-%s already exists', month_record.year, lpad(month_record.month::text, 2, '0'));
    end if;

    -- 4a. Create payroll_months
    insert into public.payroll_months (
      year, month, status, version, lock_version, created_by, closed_by, closed_at
    )
    values (
      month_record.year, month_record.month,
      'closed'::public.payroll_month_status, 1, 1,
      auth.uid(), auth.uid(), now()
    )
    returning id into new_month_id;

    created_months := created_months + 1;

    -- 4b. Insert payroll_month_lines for employees with month_rows
    for fact_record in
      select
        month_row.id as month_row_id,
        historical_emp.resolved_profile_id as employee_id,
        month_row.fixed_salary,
        month_row.insurance_net,
        month_row.meal_net,
        month_row.bonus,
        month_row.note
      from public.payroll_historical_month_rows month_row
      join public.payroll_historical_employees historical_emp
        on historical_emp.id = month_row.excel_employee_id
      where month_row.import_id = import_id_input
        and month_row.year = month_record.year
        and month_row.month = month_record.month
    loop
      insert into public.payroll_month_lines (
        payroll_month_id, employee_id,
        fixed_salary, insurance_net, meal_net, bonus, note,
        last_edited_by, last_edited_at
      )
      values (
        new_month_id, fact_record.employee_id,
        fact_record.fixed_salary,
        fact_record.insurance_net,
        fact_record.meal_net,
        fact_record.bonus,
        fact_record.note,
        auth.uid(),
        now()
      )
      on conflict on constraint payroll_month_lines_employee_unique do nothing;

      created_lines := created_lines + 1;
    end loop;

    -- 4c. Insert journal entries for this month
    for journal_record in
      select
        journal.id as historical_id,
        journal.work_date,
        journal.quantity,
        journal.unit_snapshot,
        journal.unit_price,
        journal.individual_price,
        journal.total_amount,
        journal.note,
        historical_emp.resolved_profile_id as employee_id,
        historical_work.resolved_work_type_id as work_type_id
      from public.payroll_historical_journal_rows journal
      join public.payroll_historical_employees historical_emp
        on historical_emp.id = journal.excel_employee_id
      join public.payroll_historical_work_types historical_work
        on historical_work.id = journal.excel_work_type_id
      where journal.import_id = import_id_input
        and extract(year from journal.work_date)::integer = month_record.year
        and extract(month from journal.work_date)::integer = month_record.month
    loop
      insert into public.payroll_journal_entries (
        work_date, employee_id, entry_kind, work_type_id,
        quantity, unit_snapshot,
        tariff_id,
        tariff_rate_snapshot, individual_rate_snapshot,
        calculated_amount, amount,
        note, created_by, updated_by
      )
      select
        journal_record.work_date,
        journal_record.employee_id,
        'work'::public.payroll_entry_kind,
        journal_record.work_type_id,
        journal_record.quantity,
        journal_record.unit_snapshot,
        tariff.id,
        journal_record.unit_price,
        journal_record.individual_price,
        journal_record.total_amount,
        journal_record.total_amount,
        journal_record.note,
        auth.uid(),
        auth.uid()
      from public.work_tariffs tariff
      where tariff.work_type_id = journal_record.work_type_id
        and tariff.effective_from <= journal_record.work_date
        and (tariff.effective_to is null or journal_record.work_date < tariff.effective_to)
      order by tariff.effective_from desc
      limit 1
      returning id into new_work_type_id;

      update public.payroll_historical_journal_rows
      set status = 'imported', resolved_journal_entry_id = new_work_type_id
      where id = journal_record.historical_id;

      created_entries := created_entries + 1;
    end loop;

    -- 4d. Create snapshot (uses payroll_calculate_line for each line)
    select policy.id
    into policy_id_value
    from public.payroll_policy_for_month(
      public.payroll_month_start(month_record.year, month_record.month)
    ) policy;

    insert into public.payroll_report_versions (
      payroll_month_id, version_number, policy_version_id,
      totals, validation_result, closed_by, closed_at
    )
    select
      new_month_id, 1, policy_id_value,
      jsonb_build_object(
        'employees', count(*),
        'fixed_amount', coalesce(round(sum(calc.fixed_amount), 2), 0),
        'earned_amount', coalesce(round(sum(calc.earned_amount), 2), 0),
        'insurance_net', coalesce(round(sum(calc.insurance_net), 2), 0),
        'meal_net', coalesce(round(sum(calc.meal_net), 2), 0),
        'bonus', coalesce(round(sum(calc.bonus), 2), 0),
        'gross_accrued', coalesce(round(sum(calc.gross_accrued), 2), 0),
        'net_cash', coalesce(round(sum(calc.net_cash), 2), 0)
      ),
      jsonb_build_object('ok', true, 'checks', '[]'::jsonb, 'source', 'historical_import'),
      auth.uid(),
      now()
    from public.payroll_month_lines line
    cross join lateral public.payroll_calculate_line(line.id) calc
    where line.payroll_month_id = new_month_id
    returning id into new_version_id;

    insert into public.payroll_report_line_snapshots (
      report_version_id, payroll_month_line_id, employee_id, employee_name,
      personal_number, pension_enrolled, employed_days, calendar_days,
      fixed_salary_base, fixed_amount, earned_amount,
      insurance_net, insurance_gross, meal_net, meal_gross,
      bonus, bonus_reason, gross_accrued, net_cash, note
    )
    select
      new_version_id, line.id, calc.employee_id, calc.employee_name,
      calc.personal_number, calc.pension_enrolled, calc.employed_days, calc.calendar_days,
      calc.fixed_salary_base, calc.fixed_amount, calc.earned_amount,
      calc.insurance_net, calc.insurance_gross, calc.meal_net, calc.meal_gross,
      calc.bonus, calc.bonus_reason, calc.gross_accrued, calc.net_cash, calc.note
    from public.payroll_month_lines line
    cross join lateral public.payroll_calculate_line(line.id) calc
    where line.payroll_month_id = new_month_id;

    update public.payroll_months
    set version = 1, lock_version = lock_version + 1, updated_at = now()
    where id = new_month_id;

    created_versions := created_versions + 1;
  end loop;

  update public.payroll_historical_imports
  set
    status = 'committed',
    committed_by = auth.uid(),
    committed_at = now(),
    totals = totals || jsonb_build_object(
      'created_work_types', created_work_types,
      'created_tariffs', created_tariffs,
      'created_individuals', created_individuals,
      'created_months', created_months,
      'created_lines', created_lines,
      'created_entries', created_entries,
      'created_versions', created_versions
    ),
    updated_at = now()
  where id = import_id_input;

  return jsonb_build_object(
    'import_id', import_id_input,
    'status', 'committed',
    'totals', (select totals from public.payroll_historical_imports where id = import_id_input)
  );
exception
  when others then
    update public.payroll_historical_imports
    set status = 'failed', updated_at = now()
    where id = import_id_input;
    raise;
end;
$$;

revoke all on function public.commit_payroll_historical_import(uuid) from public;
grant execute on function public.commit_payroll_historical_import(uuid) to authenticated;
