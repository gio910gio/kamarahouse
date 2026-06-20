create or replace function public.decide_payroll_reopen(
  request_id_input uuid,
  decision_input text,
  comment_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  request_value public.payroll_reopen_requests%rowtype;
  month_value public.payroll_months%rowtype;
begin
  if auth.uid() is null or not public.has_any_role(array['admin', 'director']) then
    raise exception using errcode = '42501', message = 'PAYROLL_APPROVER_REQUIRED';
  end if;

  if decision_input not in ('approve', 'reject') then
    raise exception using errcode = '22023', message = 'PAYROLL_DECISION_INVALID';
  end if;

  if decision_input = 'reject' and length(trim(coalesce(comment_input, ''))) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_REJECTION_COMMENT_REQUIRED';
  end if;

  select * into request_value
  from public.payroll_reopen_requests
  where id = request_id_input
  for update;

  if request_value.status <> 'pending' then
    raise exception using errcode = '55000', message = 'PAYROLL_REQUEST_NOT_PENDING';
  end if;

  if request_value.requester_id = auth.uid() then
    raise exception using errcode = '42501', message = 'PAYROLL_SELF_APPROVAL_FORBIDDEN';
  end if;

  select * into month_value
  from public.payroll_months
  where id = request_value.payroll_month_id
  for update;

  if month_value.status <> 'reopen_requested' then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_STATE_CHANGED';
  end if;

  update public.payroll_reopen_requests
  set
    status = case
      when decision_input = 'approve' then 'approved'::public.payroll_reopen_status
      else 'rejected'::public.payroll_reopen_status
    end,
    approver_id = auth.uid(),
    decision_comment = nullif(trim(comment_input), ''),
    decided_at = now(),
    updated_at = now()
  where id = request_id_input
  returning * into request_value;

  update public.payroll_months
  set
    status = case
      when decision_input = 'approve' then 'reopened'::public.payroll_month_status
      else 'closed'::public.payroll_month_status
    end,
    lock_version = lock_version + 1,
    updated_at = now()
  where id = month_value.id;

  return to_jsonb(request_value);
end;
$$;

revoke all on function public.decide_payroll_reopen(uuid, text, text) from public;
grant execute on function public.decide_payroll_reopen(uuid, text, text) to authenticated;
