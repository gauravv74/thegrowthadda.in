-- The Growth Adda — GeM Tenders section (/tenders).
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run. Safe to re-run.
--
-- Tenders are saved by the TGA team with the "Save to TGA" Chrome extension while they browse GeM
-- (bidplus.gem.gov.in) in their own browser. Nothing here scrapes GeM from a server.
-- Browsers never read these tables directly: /api/tenders (service-role key) decides what each visitor sees.

create table if not exists public.tenders (
  bid_id        bigint primary key,                 -- GeM internal id (showbidDocument/<bid_id>)
  bid_number    text not null unique,               -- GEM/2026/B/1234567
  title         text not null default '',           -- GeM item category text
  quantity      integer,
  ministry      text,
  department    text,
  bid_type      integer,
  is_high_value boolean not null default false,
  start_at      timestamptz,
  end_at        timestamptz,
  raw           jsonb,                              -- the listing row as GeM's page returned it
  pdf_key       text,                               -- Oracle object key of our copy of the bid PDF
  pdf_pages     integer,
  ai            jsonb,                              -- AI reading (summary, eligibility, documents, ...)
  ai_status     text not null default 'pending',    -- pending | done | failed | nopdf
  ai_error      text,
  state         text,                               -- consignee state (from the PDF)
  value_inr     numeric,                            -- estimated value (from the PDF, when given)
  emd_inr       numeric,
  saved_by      text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists tenders_end_idx     on public.tenders(end_at);
create index if not exists tenders_created_idx on public.tenders(created_at desc);
create index if not exists tenders_state_idx   on public.tenders(state);
create index if not exists tenders_ministry_idx on public.tenders(ministry);

-- Paid plan (monthly / yearly). One row per email; each payment extends valid_until.
create table if not exists public.tender_subs (
  email           text primary key check (email = lower(email)),
  plan            text not null,                    -- monthly | yearly
  valid_until     timestamptz not null,
  last_payment_id text,
  payments        jsonb not null default '[]',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- A member's company (for the fit check) and their daily email alert keywords.
create table if not exists public.tender_profiles (
  email          text primary key check (email = lower(email)),
  company        jsonb not null default '{}',       -- {name, turnover_lakh, years, mse, startup, oem, states[]}
  alert_keywords text[] not null default '{}',
  alerts_on      boolean not null default true,
  last_alert_at  timestamptz,
  updated_at     timestamptz not null default now()
);

-- Tokens for the "Save to TGA" extension (only the SHA-256 hash is stored).
create table if not exists public.tender_tokens (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,
  label        text not null default '',
  created_by   text,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked      boolean not null default false
);

alter table public.tenders         enable row level security;
alter table public.tender_subs     enable row level security;
alter table public.tender_profiles enable row level security;
alter table public.tender_tokens   enable row level security;
-- No policies: only the server (service-role key) reads or writes these tables.
-- Groups and member areas: see tenders-categories.sql (run it after this file).
grant all on public.tenders, public.tender_subs, public.tender_profiles, public.tender_tokens to service_role;
