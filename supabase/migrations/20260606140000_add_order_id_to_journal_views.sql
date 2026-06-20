create or replace view public.order_journal
with (security_invoker = true)
as
select
  o.order_number,
  o.status::text as status,
  o.client_name,
  o.client_identification_number,
  l.line_no,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  l.same_code_total_quantity,
  l.unit_price,
  l.amount,
  l.side,
  l.note,
  l.profile,
  l.length_cm,
  l.width_cm,
  l.thickness_cm,
  l.pieces,
  creator.full_name as created_by_name,
  approver.full_name as approved_by_name,
  o.created_at as created_at,
  o.approved_at,
  o.delivered_at,
  o.project_name,
  coalesce(l.note, o.comment) as comment,
  o.id as order_id
from public.orders o
join public.order_lines l on l.order_id = o.id
left join public.profiles creator on creator.id = o.created_by
left join public.profiles approver on approver.id = o.approved_by;

create or replace view public.warehouse_order_journal
as
select
  o.order_number,
  o.status::text as status,
  o.client_name,
  l.line_no,
  l.code as product_code,
  l.name as item_name,
  l.unit,
  l.quantity,
  l.same_code_total_quantity,
  l.side,
  l.note,
  l.profile,
  l.length_cm,
  l.width_cm,
  l.thickness_cm,
  l.pieces,
  o.project_name,
  coalesce(l.note, o.comment) as comment,
  o.id as order_id,
  o.created_at as created_at
from public.orders o
join public.order_lines l on l.order_id = o.id;

grant select on public.order_journal to authenticated;
grant select on public.warehouse_order_journal to authenticated;
