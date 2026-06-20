-- ხელით ჩაწერილი (manual_name) ქვე-ჩანაწერების მერგი ერთი journal_entry-ის ფარგლებში
-- (დოკ. v1.2, თავი 10.4: „ერთ დღიურ ჩანაწერში ერთი და იგივე სამუშაო ორჯერ ვერ ჩაიწერება;
-- რაოდენობები ერთ ჩანაწერში ერთიანდება."). მანამდე work_type_id-ისთვის ON CONFLICT
-- ეშველებოდა, ხოლო manual_name-ის შემთხვევაში უნიკალური ინდექსი თხრიდა.

create or replace function public.upsert_payroll_daily_entry(payload jsonb, subentries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  entry_id_value uuid := nullif(payload ->> 'id', '')::uuid;
  work_date_value date := (payload ->> 'work_date')::date;
  employee_id_value uuid := (payload ->> 'employee_id')::uuid;
  order_id_value uuid := nullif(payload ->> 'order_id', '')::uuid;
  daily_type_id_value uuid := (payload ->> 'daily_rate_type_id')::uuid;
  note_value text := nullif(trim(payload ->> 'note'), '');
  override_value numeric(14, 2) := nullif(payload ->> 'amount_override', '')::numeric;
  override_reason_value text := nullif(trim(payload ->> 'amount_override_reason'), '');
  expected_lock integer := coalesce(nullif(payload ->> 'expected_lock_version', '')::integer, 0);
  month_value public.payroll_months%rowtype;
  tariff_value public.daily_rate_tariffs%rowtype;
  individual_value public.employee_individual_tariffs%rowtype;
  calculated_value numeric(14, 2);
  final_rate numeric(14, 4);
  reopen_id uuid;
  result_row public.payroll_journal_entries%rowtype;
  subentry jsonb;
  sub_work_id uuid;
  sub_unit public.measurement_units%rowtype;
  sub_quantity numeric(14, 4);
  sub_name text;
  sub_existing_id uuid;
begin
  perform public.payroll_assert_management_role();

  if jsonb_typeof(coalesce(subentries, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(subentries, '[]'::jsonb)) = 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_DAILY_SUBENTRY_REQUIRED';
  end if;

  if work_date_value > current_date then
    raise exception using errcode = '22023', message = 'PAYROLL_FUTURE_DATE';
  end if;

  if not public.payroll_employee_active(employee_id_value, work_date_value) then
    raise exception using errcode = '23514', message = 'PAYROLL_EMPLOYEE_NOT_ACTIVE';
  end if;

  select *
  into month_value
  from public.payroll_months
  where year = extract(year from work_date_value)::integer
    and month = extract(month from work_date_value)::integer
  for update;

  if month_value.id is null or month_value.status not in ('draft', 'reopened') then
    raise exception using errcode = '55000', message = 'PAYROLL_MONTH_NOT_EDITABLE';
  end if;

  if month_value.status = 'reopened' then
    select id into reopen_id
    from public.payroll_reopen_requests
    where payroll_month_id = month_value.id and status = 'approved'
    order by created_at desc
    limit 1;
  end if;

  if exists (
    select 1
    from public.payroll_journal_entries entry
    where entry.employee_id = employee_id_value
      and entry.work_date = work_date_value
      and entry.deleted_at is null
      and entry.id is distinct from entry_id_value
  ) then
    raise exception using errcode = '23505', message = 'PAYROLL_PAID_ENTRY_CONFLICT';
  end if;

  select tariff.*
  into tariff_value
  from public.daily_rate_tariffs tariff
  join public.daily_rate_types type on type.id = tariff.daily_rate_type_id
  where tariff.daily_rate_type_id = daily_type_id_value
    and type.is_active
    and tariff.effective_from <= work_date_value
    and (tariff.effective_to is null or work_date_value < tariff.effective_to)
  order by tariff.effective_from desc
  limit 1;

  if tariff_value.id is null then
    raise exception using errcode = '23514', message = 'PAYROLL_DAILY_TARIFF_NOT_FOUND';
  end if;

  select *
  into individual_value
  from public.employee_individual_tariffs individual
  where individual.employee_id = employee_id_value
    and individual.daily_rate_type_id = daily_type_id_value
    and individual.effective_from <= work_date_value
    and (individual.effective_to is null or work_date_value < individual.effective_to)
  order by individual.effective_from desc
  limit 1;

  final_rate := tariff_value.rate + coalesce(individual_value.rate_delta, 0);

  if final_rate <= 0 then
    raise exception using errcode = '23514', message = 'PAYROLL_FINAL_RATE_NOT_POSITIVE';
  end if;

  calculated_value := round(final_rate, 2);

  if override_value is not null and override_reason_value is null then
    raise exception using errcode = '23514', message = 'PAYROLL_OVERRIDE_REASON_REQUIRED';
  end if;

  if entry_id_value is null then
    insert into public.payroll_journal_entries (
      work_date,
      employee_id,
      order_id,
      entry_kind,
      daily_rate_type_id,
      quantity,
      unit_snapshot,
      tariff_id,
      tariff_rate_snapshot,
      individual_tariff_id,
      individual_rate_snapshot,
      calculated_amount,
      amount_override,
      amount_override_reason,
      amount,
      note,
      reopen_request_id,
      created_by,
      updated_by
    )
    values (
      work_date_value,
      employee_id_value,
      order_id_value,
      'daily',
      daily_type_id_value,
      1,
      'day',
      tariff_value.id,
      tariff_value.rate,
      individual_value.id,
      coalesce(individual_value.rate_delta, 0),
      calculated_value,
      override_value,
      override_reason_value,
      coalesce(override_value, calculated_value),
      note_value,
      reopen_id,
      auth.uid(),
      auth.uid()
    )
    returning * into result_row;
  else
    update public.payroll_journal_entries
    set
      work_date = work_date_value,
      employee_id = employee_id_value,
      order_id = order_id_value,
      daily_rate_type_id = daily_type_id_value,
      quantity = 1,
      unit_snapshot = 'day',
      tariff_id = tariff_value.id,
      tariff_rate_snapshot = tariff_value.rate,
      individual_tariff_id = individual_value.id,
      individual_rate_snapshot = coalesce(individual_value.rate_delta, 0),
      calculated_amount = calculated_value,
      amount_override = override_value,
      amount_override_reason = override_reason_value,
      amount = coalesce(override_value, calculated_value),
      note = note_value,
      reopen_request_id = reopen_id,
      lock_version = lock_version + 1,
      updated_by = auth.uid(),
      updated_at = now()
    where id = entry_id_value
      and entry_kind = 'daily'
      and deleted_at is null
      and (expected_lock = 0 or lock_version = expected_lock)
    returning * into result_row;

    if result_row.id is null then
      raise exception using errcode = '40001', message = 'PAYROLL_CONCURRENCY_CONFLICT';
    end if;

    delete from public.payroll_daily_subentries
    where journal_entry_id = result_row.id;
  end if;

  for subentry in select value from jsonb_array_elements(subentries)
  loop
    sub_work_id := nullif(subentry ->> 'work_type_id', '')::uuid;
    sub_name := nullif(trim(subentry ->> 'manual_name'), '');
    sub_quantity := (subentry ->> 'quantity')::numeric;

    if sub_quantity <= 0 then
      raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_MUST_BE_POSITIVE';
    end if;

    if sub_work_id is not null then
      select unit.*
      into sub_unit
      from public.work_types work
      join public.measurement_units unit on unit.id = work.unit_id
      where work.id = sub_work_id;
    else
      select *
      into sub_unit
      from public.measurement_units
      where id = nullif(subentry ->> 'unit_id', '')::uuid
        and is_active;

      if sub_name is null or sub_unit.id is null then
        raise exception using errcode = '23514', message = 'PAYROLL_DAILY_SUBENTRY_INVALID';
      end if;

      if coalesce((subentry ->> 'add_to_common_list')::boolean, false) then
        insert into public.work_types (name, unit_id, created_by)
        values (sub_name, sub_unit.id, auth.uid())
        on conflict do nothing;
      end if;
    end if;

    if sub_unit.id is null or round(sub_quantity, sub_unit.decimal_places) <> sub_quantity then
      raise exception using errcode = '22023', message = 'PAYROLL_QUANTITY_SCALE_INVALID';
    end if;

    if sub_work_id is not null then
      insert into public.payroll_daily_subentries (
        journal_entry_id,
        work_type_id,
        manual_name,
        quantity,
        unit_snapshot,
        created_by
      )
      values (
        result_row.id,
        sub_work_id,
        null,
        sub_quantity,
        sub_unit.code,
        auth.uid()
      )
      on conflict (journal_entry_id, work_type_id)
        where work_type_id is not null
      do update set quantity = public.payroll_daily_subentries.quantity + excluded.quantity;
    else
      -- manual_name: lookup case-insensitive duplicate, merge quantity if exists
      select id into sub_existing_id
      from public.payroll_daily_subentries
      where journal_entry_id = result_row.id
        and manual_name is not null
        and lower(trim(manual_name)) = lower(sub_name);

      if sub_existing_id is not null then
        update public.payroll_daily_subentries
        set quantity = quantity + sub_quantity
        where id = sub_existing_id;
      else
        insert into public.payroll_daily_subentries (
          journal_entry_id,
          work_type_id,
          manual_name,
          quantity,
          unit_snapshot,
          created_by
        )
        values (
          result_row.id,
          null,
          sub_name,
          sub_quantity,
          sub_unit.code,
          auth.uid()
        );
      end if;
    end if;
  end loop;

  update public.payroll_months
  set lock_version = lock_version + 1, updated_at = now()
  where id = month_value.id;

  return to_jsonb(result_row) || jsonb_build_object(
    'subentries',
    (
      select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at), '[]'::jsonb)
      from public.payroll_daily_subentries item
      where item.journal_entry_id = result_row.id
    )
  );
end;
$$;

revoke all on function public.upsert_payroll_daily_entry(jsonb, jsonb) from public;
grant execute on function public.upsert_payroll_daily_entry(jsonb, jsonb) to authenticated;
