-- RPC structured logging.
-- დოკ. v1.2, თავი 34: „RPC შეცდომების structured logging; reopen/close failure alert".

do $$
begin
  create type public.payroll_rpc_status as enum ('started', 'success', 'failed');
exception when duplicate_object then null;
end $$;

create table if not exists public.payroll_rpc_logs (
  id uuid primary key default gen_random_uuid(),
  operation text not null,
  payroll_month_id uuid references public.payroll_months(id) on delete set null,
  status public.payroll_rpc_status not null,
  error_code text,
  error_message text,
  payload_hash text,
  duration_ms integer,
  user_id uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists payroll_rpc_logs_operation_idx
on public.payroll_rpc_logs (operation, created_at desc);

create index if not exists payroll_rpc_logs_status_idx
on public.payroll_rpc_logs (status, created_at desc);

alter table public.payroll_rpc_logs enable row level security;

drop policy if exists payroll_rpc_logs_management_select on public.payroll_rpc_logs;
create policy payroll_rpc_logs_management_select on public.payroll_rpc_logs
for select to authenticated
using (public.has_any_role(array['admin', 'director', 'accountant']));

grant select on public.payroll_rpc_logs to authenticated;
revoke insert, update, delete on public.payroll_rpc_logs from authenticated;

create or replace function public.payroll_log_rpc(
  operation_input text,
  status_input public.payroll_rpc_status,
  payroll_month_id_input uuid default null,
  error_code_input text default null,
  error_message_input text default null,
  duration_ms_input integer default null,
  payload_hash_input text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  log_id uuid;
begin
  insert into public.payroll_rpc_logs (
    operation, payroll_month_id, status,
    error_code, error_message, duration_ms, payload_hash, user_id
  )
  values (
    operation_input, payroll_month_id_input, status_input,
    error_code_input, error_message_input, duration_ms_input, payload_hash_input, auth.uid()
  )
  returning id into log_id;

  return log_id;
end;
$$;

revoke all on function public.payroll_log_rpc(text, public.payroll_rpc_status, uuid, text, text, integer, text) from public;
grant execute on function public.payroll_log_rpc(text, public.payroll_rpc_status, uuid, text, text, integer, text) to authenticated;

-- Wrap close_payroll_month / reclose_payroll_month / decide_payroll_reopen with logging
create or replace function public.close_payroll_month(
  month_id_input uuid,
  expected_lock_version_input integer,
  idempotency_key_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_result jsonb;
  month_value public.payroll_months%rowtype;
  result_value jsonb;
  started_at timestamptz := clock_timestamp();
begin
  perform public.payroll_assert_management_role();

  perform public.payroll_log_rpc(
    'close_payroll_month',
    'started'::public.payroll_rpc_status,
    month_id_input,
    null, null, null, idempotency_key_input
  );

  if length(trim(coalesce(idempotency_key_input, ''))) = 0 then
    perform public.payroll_log_rpc(
      'close_payroll_month',
      'failed'::public.payroll_rpc_status,
      month_id_input,
      '22023', 'PAYROLL_IDEMPOTENCY_KEY_REQUIRED',
      extract(milliseconds from clock_timestamp() - started_at)::integer,
      idempotency_key_input
    );
    raise exception using errcode = '22023', message = 'PAYROLL_IDEMPOTENCY_KEY_REQUIRED';
  end if;

  select result into existing_result
  from public.payroll_idempotency_keys
  where operation = 'close'
    and payroll_month_id = month_id_input
    and idempotency_key = idempotency_key_input;

  if existing_result is not null then
    perform public.payroll_log_rpc(
      'close_payroll_month',
      'success'::public.payroll_rpc_status,
      month_id_input,
      'IDEMPOTENT_REPLAY', null,
      extract(milliseconds from clock_timestamp() - started_at)::integer,
      idempotency_key_input
    );
    return existing_result;
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input
  for update;

  if month_value.status <> 'draft' then
    perform public.payroll_log_rpc(
      'close_payroll_month',
      'failed'::public.payroll_rpc_status,
      month_id_input,
      '55000', 'PAYROLL_MONTH_NOT_DRAFT',
      extract(milliseconds from clock_timestamp() - started_at)::integer,
      idempotency_key_input
    );
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_DRAFT';
  end if;

  if month_value.lock_version <> expected_lock_version_input then
    perform public.payroll_log_rpc(
      'close_payroll_month',
      'failed'::public.payroll_rpc_status,
      month_id_input,
      '40001', 'PAYROLL_CONCURRENCY_CONFLICT',
      extract(milliseconds from clock_timestamp() - started_at)::integer,
      idempotency_key_input
    );
    raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
  end if;

  begin
    result_value := public.payroll_create_snapshot(month_id_input, null);
  exception when others then
    perform public.payroll_log_rpc(
      'close_payroll_month',
      'failed'::public.payroll_rpc_status,
      month_id_input,
      sqlstate, sqlerrm,
      extract(milliseconds from clock_timestamp() - started_at)::integer,
      idempotency_key_input
    );
    raise;
  end;

  insert into public.payroll_idempotency_keys (
    operation, payroll_month_id, idempotency_key, result, created_by
  )
  values ('close', month_id_input, idempotency_key_input, result_value, auth.uid());

  insert into public.audit_logs (
    action, entity_type, entity_id, entity_code,
    user_id, new_values, comment
  )
  values (
    'close', 'payroll_months', month_id_input,
    result_value ->> 'version_number',
    auth.uid(), result_value, 'Payroll month closed'
  );

  perform public.payroll_log_rpc(
    'close_payroll_month',
    'success'::public.payroll_rpc_status,
    month_id_input,
    null, null,
    extract(milliseconds from clock_timestamp() - started_at)::integer,
    idempotency_key_input
  );

  return result_value;
end;
$$;

revoke all on function public.close_payroll_month(uuid, integer, text) from public;
grant execute on function public.close_payroll_month(uuid, integer, text) to authenticated;
