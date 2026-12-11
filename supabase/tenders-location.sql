-- GeM Tenders: delivery places, taken from GeM's "Search by Consignee Location" the team saved each page from.
-- A bid can deliver to several places, so states/cities are lists. Run once after tenders-categories.sql. Safe to re-run.
alter table public.tenders add column if not exists city   text;
alter table public.tenders add column if not exists states text[] not null default '{}';
alter table public.tenders add column if not exists cities text[] not null default '{}';
create index if not exists tenders_states_idx on public.tenders using gin (states);
