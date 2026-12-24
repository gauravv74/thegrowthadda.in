-- Site analytics (page views, clicks, payment steps) for the Admin → Analytics tab.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run. Safe to re-run.
-- Only the server (/api/beacon and /api/admin with the service-role key) reads or writes it. No IP address is stored.
create table if not exists public.site_events (
  id      bigserial primary key,
  ts      timestamptz not null default now(),
  day     date not null,                 -- IST date
  vid     text not null,                 -- random visitor id (browser localStorage)
  sid     text not null,                 -- random id per tab/visit
  email   text,                          -- only when that browser is logged in
  kind    text not null,                 -- view | click | buy | whatsapp | video | scroll | order | paid | leave
  page    text,
  target  text,
  src     text,                          -- where the visitor came from (views only)
  camp    text,                          -- utm_campaign / utm_content (views only)
  ref     text,
  device  text
);
create index if not exists site_events_day_idx on public.site_events(day);

alter table public.site_events enable row level security;  -- no policies: browsers cannot read or write it
grant all on public.site_events to service_role;
grant usage, select on sequence public.site_events_id_seq to service_role;
