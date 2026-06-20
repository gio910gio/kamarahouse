-- Drop the old constraint
alter table public.clients drop constraint if exists clients_vat_status_check;

-- Add new columns
alter table public.clients add column if not exists is_ie text default 'არა';
alter table public.clients add column if not exists small_business text default 'არა';
alter table public.clients add column if not exists small_business_date text;
alter table public.clients add column if not exists status text default 'არა აქტიური';

-- Set default for vat_status to 'განთავისუფლებული'
alter table public.clients alter column vat_status set default 'განთავისუფლებული';

-- Migrate existing data to new statuses
update public.clients
set vat_status = case
  when vat_status = 'vat' or is_vat_payer is true then 'დღგ'
  else 'განთავისუფლებული'
end;

-- Sync is_vat_payer boolean with new vat_status
update public.clients
set is_vat_payer = case
  when vat_status = 'დღგ' then true
  else false
end;

-- Add check constraints to enforce valid values
alter table public.clients add constraint clients_is_ie_check check (is_ie in ('ი/მ', 'არა'));
alter table public.clients add constraint clients_small_business_check check (small_business in ('მცირე', 'არა'));
alter table public.clients add constraint clients_vat_status_check check (vat_status in ('დღგ', 'განთავისუფლებული'));
