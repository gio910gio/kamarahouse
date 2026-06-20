-- დახურული თვის კონკრეტული ვერსიის snapshot-ის წაკითხვა (PDF/Excel ექსპორტისთვის,
-- version-ების შედარებისთვის). დოკ. v1.2, თავი 23 და 34: ექსპორტი snapshot-იდან.

create or replace function public.get_payroll_report_version(version_id_input uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  version_value public.payroll_report_versions%rowtype;
  month_value public.payroll_months%rowtype;
  lines_value jsonb;
  role_value text := public.current_user_role()::text;
begin
  select * into version_value
  from public.payroll_report_versions
  where id = version_id_input;

  if version_value.id is null then
    raise exception using errcode = 'P0002', message = 'PAYROLL_VERSION_NOT_FOUND';
  end if;

  select * into month_value
  from public.payroll_months
  where id = version_value.payroll_month_id;

  if role_value = 'employee' then
    if not exists (
      select 1
      from public.payroll_report_line_snapshots
      where report_version_id = version_value.id
        and employee_id = auth.uid()
    ) then
      raise exception using errcode = '42501', message = 'PAYROLL_FORBIDDEN';
    end if;

    select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
    into lines_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = version_value.id
      and snapshot.employee_id = auth.uid();
  elsif public.payroll_has_management_role() then
    select coalesce(jsonb_agg(to_jsonb(snapshot) order by snapshot.employee_name), '[]'::jsonb)
    into lines_value
    from public.payroll_report_line_snapshots snapshot
    where snapshot.report_version_id = version_value.id;
  else
    raise exception using errcode = '42501', message = 'PAYROLL_FORBIDDEN';
  end if;

  return jsonb_build_object(
    'month', to_jsonb(month_value),
    'report_version_id', version_value.id,
    'version_number', version_value.version_number,
    'totals', version_value.totals,
    'validation', version_value.validation_result,
    'closed_at', version_value.closed_at,
    'closed_by', version_value.closed_by,
    'lines', coalesce(lines_value, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_payroll_report_version(uuid) from public;
grant execute on function public.get_payroll_report_version(uuid) to authenticated;

-- ექსპორტის log-ი ცალკე ვერსიის id-ით (snapshot-დან)
create or replace function public.log_payroll_export(
  month_id_input uuid,
  format_input text,
  version_id_input uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_value public.payroll_months%rowtype;
  version_id_value uuid := version_id_input;
  log_value public.payroll_export_logs%rowtype;
begin
  perform public.payroll_assert_management_role();

  if format_input not in ('pdf', 'excel') then
    raise exception using errcode = '22023', message = 'PAYROLL_EXPORT_FORMAT_INVALID';
  end if;

  select * into month_value
  from public.payroll_months
  where id = month_id_input;

  if version_id_value is null and month_value.status = 'closed' then
    select id into version_id_value
    from public.payroll_report_versions
    where payroll_month_id = month_value.id
    order by version_number desc
    limit 1;
  end if;

  if version_id_value is not null then
    if not exists (
      select 1
      from public.payroll_report_versions
      where id = version_id_value
        and payroll_month_id = month_value.id
    ) then
      raise exception using errcode = '22023', message = 'PAYROLL_EXPORT_VERSION_INVALID';
    end if;
  end if;

  insert into public.payroll_export_logs (
    payroll_month_id,
    report_version_id,
    format,
    export_state,
    exported_by
  )
  values (
    month_value.id,
    version_id_value,
    format_input::public.payroll_export_format,
    case
      when version_id_value is not null then 'closed'::public.payroll_export_state
      else 'draft'::public.payroll_export_state
    end,
    auth.uid()
  )
  returning * into log_value;

  return to_jsonb(log_value);
end;
$$;

revoke all on function public.log_payroll_export(uuid, text, uuid) from public;
grant execute on function public.log_payroll_export(uuid, text, uuid) to authenticated;

-- Drop the old 2-arg signature so PostgREST exposes only the new one.
do $$
begin
  if exists (
    select 1
    from pg_proc proc
    join pg_namespace ns on ns.oid = proc.pronamespace
    where ns.nspname = 'public'
      and proc.proname = 'log_payroll_export'
      and pg_get_function_identity_arguments(proc.oid) = 'month_id_input uuid, format_input text'
  ) then
    drop function public.log_payroll_export(uuid, text);
  end if;
end $$;
