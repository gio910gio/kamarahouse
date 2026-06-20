create index if not exists clients_created_at_idx on public.clients using btree (created_at desc);
create index if not exists clients_identification_number_idx on public.clients using btree (identification_number);
create index if not exists clients_legal_form_idx on public.clients using btree (legal_form);
create index if not exists clients_vat_status_idx on public.clients using btree (vat_status);
create index if not exists clients_small_business_idx on public.clients using btree (small_business);
