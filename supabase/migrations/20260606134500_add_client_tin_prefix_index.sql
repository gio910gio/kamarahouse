create index if not exists clients_identification_number_pattern_idx
on public.clients using btree (identification_number text_pattern_ops);
