-- GeM Tenders: our own groups (Furniture, CCTV, …) and each member's chosen groups and area.
-- Run once in Supabase SQL Editor after tenders.sql. Safe to re-run.
alter table public.tenders         add column if not exists category text not null default 'other';
create index if not exists tenders_category_idx on public.tenders(category);

alter table public.tender_profiles add column if not exists alert_categories text[] not null default '{}';
alter table public.tender_profiles add column if not exists alert_states     text[] not null default '{}';
alter table public.tender_profiles add column if not exists alert_cities     text[] not null default '{}';
