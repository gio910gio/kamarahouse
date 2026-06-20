-- Dashboard-ისთვის ერთი row-ის revenue ჯამი
-- Reports-ისთვის server-side aggregation by client
-- RLS შენარჩუნებულია (security_invoker = true)

create or replace view public.dashboard_revenue_summary
with (security_invoker = true)
as
select
  coalesce(sum(amount), 0)::numeric as revenue,
  count(*)::integer as row_count
from public.order_journal;

create or replace view public.report_journal_by_client
with (security_invoker = true)
as
select
  coalesce(client_name, 'უცნობი') as client_name,
  coalesce(sum(quantity), 0)::numeric as quantity,
  coalesce(sum(amount), 0)::numeric as amount,
  count(*)::integer as row_count
from public.order_journal
group by coalesce(client_name, 'უცნობი');

create or replace view public.report_warehouse_journal_by_client
with (security_invoker = true)
as
select
  coalesce(client_name, 'უცნობი') as client_name,
  coalesce(sum(quantity), 0)::numeric as quantity,
  count(*)::integer as row_count
from public.warehouse_order_journal
group by coalesce(client_name, 'უცნობი');

grant select on public.dashboard_revenue_summary to authenticated;
grant select on public.report_journal_by_client to authenticated;
grant select on public.report_warehouse_journal_by_client to authenticated;
