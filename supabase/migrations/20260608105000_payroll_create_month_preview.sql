-- ახალი თვის შექმნამდე preview: წინა თვის სტატუსი, აქტიური თანამშრომელთა სია,
-- ახალი დაქირავებულები, გათავისუფლებულები. დოკ. v1.2, თავი 20.1.

create or replace function public.preview_payroll_month(
  year_input integer,
  month_input integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  month_start_value date;
  month_end_value date;
  previous_start date;
  previous_end date;
  previous_month public.payroll_months%rowtype;
  previous_version_id uuid;
  active_employees jsonb;
  new_hires jsonb;
  departed jsonb;
  already_exists boolean;
begin
  perform public.payroll_assert_management_role();

  if year_input not between 2000 and 2200 or month_input not between 1 and 12 then
    raise exception using errcode = '22023', message = 'PAYROLL_INVALID_PERIOD';
  end if;

  month_start_value := public.payroll_month_start(year_input, month_input);
  month_end_value := public.payroll_month_end(year_input, month_input);
  previous_start := (month_start_value - interval '1 month')::date;
  previous_end := (month_start_value - interval '1 day')::date;

  select exists (
    select 1 from public.payroll_months
    where year = year_input and month = month_input
  )
  into already_exists;

  select *
  into previous_month
  from public.payroll_months
  where year = extract(year from previous_start)::integer
    and month = extract(month from previous_start)::integer;

  if previous_month.id is not null then
    select id
    into previous_version_id
    from public.payroll_report_versions
    where payroll_month_id = previous_month.id
    order by version_number desc
    limit 1;
  end if;

  -- აქტიური თანამშრომელი მიმდინარე თვისთვის (გადაკვეთის წესით)
  with eligible as (
    select profile.id, profile.full_name, profile.personal_number, profile.pension_enrolled,
      coalesce(snapshot.fixed_salary_base, 0) as fixed_salary,
      coalesce(snapshot.insurance_net, 0) as insurance_net,
      coalesce(snapshot.meal_net, 0) as meal_net,
      snapshot.id as previous_snapshot_id
    from public.profiles profile
    left join public.payroll_report_line_snapshots snapshot
      on snapshot.report_version_id = previous_version_id
     and snapshot.employee_id = profile.id
    where exists (
      select 1
      from public.employee_employment_periods period
      where period.employee_id = profile.id
        and period.start_date <= month_end_value
        and (period.end_date is null or period.end_date >= month_start_value)
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id', e.id,
    'full_name', e.full_name,
    'personal_number', case
      when public.payroll_can_view_personal_number(e.id) then e.personal_number
      else public.payroll_mask_personal_number(e.personal_number)
    end,
    'pension_enrolled', e.pension_enrolled,
    'fixed_salary', e.fixed_salary,
    'insurance_net', e.insurance_net,
    'meal_net', e.meal_net,
    'is_new_hire', e.previous_snapshot_id is null
  ) order by e.full_name), '[]'::jsonb)
  into active_employees
  from eligible e;

  -- ახალი დაქირავებულები (პროფილი არ ფიგურირებდა წინა snapshot-ში)
  select coalesce(jsonb_agg(line order by line ->> 'full_name'), '[]'::jsonb)
  into new_hires
  from jsonb_array_elements(active_employees) as line
  where (line ->> 'is_new_hire')::boolean = true;

  -- გათავისუფლებული თანამშრომელი: წინა თვის snapshot-ში იყო, ახალ პერიოდში არააქტიური
  if previous_version_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'employee_id', snapshot.employee_id,
      'full_name', snapshot.employee_name,
      'fixed_salary_base', snapshot.fixed_salary_base
    ) order by snapshot.employee_name), '[]'::jsonb)
    into departed
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = previous_version_id
      and not exists (
        select 1
        from public.employee_employment_periods period
        where period.employee_id = snapshot.employee_id
          and period.start_date <= month_end_value
          and (period.end_date is null or period.end_date >= month_start_value)
      );
  else
    departed := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'year', year_input,
    'month', month_input,
    'already_exists', already_exists,
    'previous_month', case
      when previous_month.id is null then null
      else jsonb_build_object(
        'id', previous_month.id,
        'year', previous_month.year,
        'month', previous_month.month,
        'status', previous_month.status,
        'version', previous_month.version
      )
    end,
    'can_create', not already_exists
      and (previous_month.id is null or previous_month.status = 'closed'),
    'active_employees', active_employees,
    'new_hires', new_hires,
    'departed', departed,
    'totals', jsonb_build_object(
      'active', jsonb_array_length(active_employees),
      'new_hires', jsonb_array_length(new_hires),
      'departed', jsonb_array_length(departed)
    )
  );
end;
$$;

revoke all on function public.preview_payroll_month(integer, integer) from public;
grant execute on function public.preview_payroll_month(integer, integer) to authenticated;
