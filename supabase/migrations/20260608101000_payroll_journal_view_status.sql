-- payroll_journal_view-ში თვის სტატუსის (open/closed/reopened) ჩვენება.
-- დოკ. v1.2, თავი 17.1: ჟურნალის სიაში სვეტი „სტატუსი".

create or replace view public.payroll_journal_view
with (security_invoker = true)
as
select
  entry.id,
  entry.work_date,
  entry.employee_id,
  profile.full_name as employee_name,
  entry.order_id,
  orders.order_number,
  entry.entry_kind::text as entry_kind,
  entry.work_type_id,
  work.name as work_name,
  entry.daily_rate_type_id,
  daily.name as daily_rate_name,
  entry.quantity,
  entry.unit_snapshot,
  entry.tariff_rate_snapshot,
  entry.individual_rate_snapshot,
  entry.calculated_amount,
  entry.amount_override,
  entry.amount_override_reason,
  entry.amount,
  entry.note,
  entry.reopen_request_id,
  entry.lock_version,
  entry.created_by,
  entry.updated_by,
  entry.created_at,
  entry.updated_at,
  coalesce(month.status::text, 'draft') as month_status,
  month.id as payroll_month_id,
  month.version as month_version
from public.payroll_journal_entries entry
join public.profiles profile on profile.id = entry.employee_id
left join public.orders orders on orders.id = entry.order_id
left join public.work_types work on work.id = entry.work_type_id
left join public.daily_rate_types daily on daily.id = entry.daily_rate_type_id
left join public.payroll_months month
  on month.year = extract(year from entry.work_date)::integer
 and month.month = extract(month from entry.work_date)::integer
where entry.deleted_at is null;

grant select on public.payroll_journal_view to authenticated;
