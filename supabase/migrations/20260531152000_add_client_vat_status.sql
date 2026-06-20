alter table public.clients
add column if not exists is_vat_payer boolean,
add column if not exists rs_lookup_checked_at timestamptz;
