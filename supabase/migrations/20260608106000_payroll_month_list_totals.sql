-- payroll_month_list-ში earned/net_cash ჯამები (snapshot-დან თუ დახურულია,
-- ცოცხალი ჟურნალიდან თუ ღია). დოკ. v1.2, თავი 18.

create or replace view public.payroll_month_list
with (security_invoker = true)
as
with latest_version as (
  select distinct on (payroll_month_id)
    payroll_month_id,
    id as version_id,
    version_number,
    totals,
    closed_at
  from public.payroll_report_versions
  order by payroll_month_id, version_number desc
),
live_totals as (
  select
    month.id as month_id,
    coalesce(round(sum(entry.amount), 2), 0)::numeric as earned_amount
  from public.payroll_months month
  left join public.payroll_journal_entries entry
    on entry.deleted_at is null
   and extract(year from entry.work_date)::integer = month.year
   and extract(month from entry.work_date)::integer = month.month
  where month.status <> 'closed'
  group by month.id
)
select
  month.id,
  month.year,
  month.month,
  month.status::text as status,
  month.version,
  month.lock_version,
  month.closed_by,
  closer.full_name as closed_by_name,
  month.closed_at,
  month.created_at,
  count(line.id)::integer as employee_count,
  case
    when month.status = 'closed' then coalesce((latest_version.totals ->> 'earned_amount')::numeric, 0)
    else coalesce(live_totals.earned_amount, 0)
  end as earned_amount,
  case
    when month.status = 'closed' then coalesce((latest_version.totals ->> 'net_cash')::numeric, 0)
    else coalesce((latest_version.totals ->> 'net_cash')::numeric, 0)
  end as net_cash,
  case
    when month.status = 'closed' then coalesce((latest_version.totals ->> 'gross_accrued')::numeric, 0)
    else coalesce((latest_version.totals ->> 'gross_accrued')::numeric, 0)
  end as gross_accrued,
  case
    when month.status = 'closed' then coalesce((latest_version.totals ->> 'fixed_amount')::numeric, 0)
    else coalesce((latest_version.totals ->> 'fixed_amount')::numeric, 0)
  end as fixed_amount
from public.payroll_months month
left join public.payroll_month_lines line on line.payroll_month_id = month.id
left join public.profiles closer on closer.id = month.closed_by
left join latest_version on latest_version.payroll_month_id = month.id
left join live_totals on live_totals.month_id = month.id
group by
  month.id, closer.full_name,
  latest_version.totals, latest_version.version_number, latest_version.closed_at,
  live_totals.earned_amount;

grant select on public.payroll_month_list to authenticated;
