create extension if not exists pg_trgm with schema extensions;

create index if not exists clients_name_trgm_idx
on public.clients using gin (name extensions.gin_trgm_ops);
