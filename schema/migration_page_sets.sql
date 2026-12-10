-- One-off replacement pages for a special order (e.g. a company order):
-- an order with page_set = 'company' gets the files in Storage
-- custom-pages/company/ (front_endpaper.pdf, ending.pdf) instead of the
-- normal front endpaper and ending spread. See service/assembly/page_sets.py.
alter table public.orders add column if not exists page_set text;

-- Private bucket: only the generation service (service key) reads it.
insert into storage.buckets (id, name, public)
values ('custom-pages', 'custom-pages', false)
on conflict (id) do nothing;
