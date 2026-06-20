-- Rename is_ie column to legal_form
alter table public.clients drop constraint if exists clients_is_ie_check;
alter table public.clients rename column is_ie to legal_form;

-- Set default for legal_form to 'ფიზიკური პირი'
alter table public.clients alter column legal_form set default 'ფიზიკური პირი';

-- Migrate existing 'არა' values to 'ფიზიკური პირი'
update public.clients
set legal_form = 'ფიზიკური პირი'
where legal_form = 'არა';
