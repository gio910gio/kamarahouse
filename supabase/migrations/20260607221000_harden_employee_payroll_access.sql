create or replace function public.get_payroll_month_report(month_id_input uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  role_value text := public.current_user_role()::text;
  latest_version_id uuid;
  lines_value jsonb;
  totals_value jsonb;
begin
  select * into month_value
  from public.payroll_months
  where id = month_id_input;

  if month_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_MONTH_NOT_FOUND';
  end if;

  if role_value = 'employee' then
    if month_value.status <> 'closed' then
      raise exception using errcode = '42501', message = 'PAYROLL_EMPLOYEE_CLOSED_ONLY';
    end if;

    select id into latest_version_id
    from public.payroll_report_versions
    where payroll_month_id = month_value.id
    order by version_number desc
    limit 1;

    select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
    into lines_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = latest_version_id
      and snapshot.employee_id = auth.uid();

    select jsonb_build_object(
      'employees', count(*),
      'fixed_amount', coalesce(round(sum(snapshot.fixed_amount), 2), 0),
      'earned_amount', coalesce(round(sum(snapshot.earned_amount), 2), 0),
      'insurance_net', coalesce(round(sum(snapshot.insurance_net), 2), 0),
      'meal_net', coalesce(round(sum(snapshot.meal_net), 2), 0),
      'bonus', coalesce(round(sum(snapshot.bonus), 2), 0),
      'gross_accrued', coalesce(round(sum(snapshot.gross_accrued), 2), 0),
      'net_cash', coalesce(round(sum(snapshot.net_cash), 2), 0)
    )
    into totals_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = latest_version_id
      and snapshot.employee_id = auth.uid();
  elsif public.payroll_has_management_role() then
    if month_value.status = 'closed' then
      select id, totals
      into latest_version_id, totals_value
      from public.payroll_report_versions
      where payroll_month_id = month_value.id
      order by version_number desc
      limit 1;

      select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
      into lines_value
      from public.payroll_report_line_snapshots snapshot
      where snapshot.report_version_id = latest_version_id;
    else
      select coalesce(
        jsonb_agg(
          to_jsonb(calc)
          || jsonb_build_object(
            'month_line_id', line.id,
            'lock_version', line.lock_version,
            'source_previous_snapshot_id', line.source_previous_snapshot_id
          )
          order by calc.employee_name
        ),
        '[]'::jsonb
      )
      into lines_value
      from public.payroll_month_lines line
      cross join lateral public.payroll_calculate_line(line.id) calc
      where line.payroll_month_id = month_value.id;

      select jsonb_build_object(
        'employees', count(*),
        'fixed_amount', coalesce(round(sum(calc.fixed_amount), 2), 0),
        'earned_amount', coalesce(round(sum(calc.earned_amount), 2), 0),
        'insurance_net', coalesce(round(sum(calc.insurance_net), 2), 0),
        'meal_net', coalesce(round(sum(calc.meal_net), 2), 0),
        'bonus', coalesce(round(sum(calc.bonus), 2), 0),
        'gross_accrued', coalesce(round(sum(calc.gross_accrued), 2), 0),
        'net_cash', coalesce(round(sum(calc.net_cash), 2), 0)
      )
      into totals_value
      from public.payroll_month_lines line
      cross join lateral public.payroll_calculate_line(line.id) calc
      where line.payroll_month_id = month_value.id;
    end if;
  else
    raise exception using errcode = '42501', message = 'PAYROLL_FORBIDDEN';
  end if;

  return jsonb_build_object(
    'month', to_jsonb(month_value),
    'report_version_id', latest_version_id,
    'lines', coalesce(lines_value, '[]'::jsonb),
    'totals', coalesce(totals_value, '{}'::jsonb)
  );
end;
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
for select to authenticated
using (
  public.current_user_role()::text <> 'employee'
  or id = auth.uid()
);

revoke all on function public.get_payroll_month_report(uuid) from public;
grant execute on function public.get_payroll_month_report(uuid) to authenticated;
