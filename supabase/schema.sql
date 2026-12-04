-- The Growth Adda — course portal schema.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Safe to re-run (uses IF NOT EXISTS / OR REPLACE).
--
-- Access is keyed by EMAIL, not user id, so:
--   * admin can grant a course to someone who has not logged in yet;
--   * whoever logs in with that email (email OTP) gets the course.
-- Only the server (Vercel /api with the service-role key) writes enrollments.

create table if not exists public.courses (
  id           text primary key,                 -- slug, e.g. 'gem-recorded'
  title        text not null,
  description  text not null default '',
  price_paise  integer not null check (price_paise >= 100),  -- ₹999 = 99900
  thumbnail    text,
  published    boolean not null default false,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.lessons (
  id          uuid primary key default gen_random_uuid(),
  course_id   text not null references public.courses(id) on delete cascade,
  position    integer not null default 0,
  title       text not null,
  -- Object name inside the private Oracle bucket (e.g. 'gem-recorded/01-intro.mp4'),
  -- or a full https URL for testing / YouTube-style embeds.
  video_key   text not null default '',
  duration    text,
  created_at  timestamptz not null default now()
);
create index if not exists lessons_course_idx on public.lessons(course_id, position);

create table if not exists public.enrollments (
  email       text not null check (email = lower(email)),
  course_id   text not null references public.courses(id) on delete cascade,
  source      text not null default 'manual',     -- 'razorpay' | 'manual'
  payment_id  text,
  amount_paise integer,
  granted_by  text,
  created_at  timestamptz not null default now(),
  primary key (email, course_id)
);

-- Every Razorpay order/payment the server sees. status: created | paid | unmatched
create table if not exists public.orders (
  id          text primary key,                   -- Razorpay order id, or payment id for unmatched
  email       text,
  course_id   text references public.courses(id) on delete set null,
  amount_paise integer,
  status      text not null default 'created',
  payment_id  text,
  raw         jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ─── Row Level Security ───
alter table public.courses     enable row level security;
alter table public.lessons     enable row level security;
alter table public.enrollments enable row level security;
alter table public.orders      enable row level security;

create or replace function public.jwt_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

drop policy if exists "courses: anyone reads published" on public.courses;
create policy "courses: anyone reads published" on public.courses
  for select using (published);

-- Lesson list (titles) only for people enrolled in that course.
-- The video itself is never public: /api/video signs a 2-hour link after checking enrollment.
drop policy if exists "lessons: enrolled read" on public.lessons;
create policy "lessons: enrolled read" on public.lessons
  for select to authenticated using (
    exists (select 1 from public.enrollments e
            where e.course_id = lessons.course_id and e.email = public.jwt_email())
  );

drop policy if exists "enrollments: read own" on public.enrollments;
create policy "enrollments: read own" on public.enrollments
  for select to authenticated using (email = public.jwt_email());

drop policy if exists "orders: read own" on public.orders;
create policy "orders: read own" on public.orders
  for select to authenticated using (email = public.jwt_email());

-- No insert/update/delete policies: browsers cannot write anything.
-- The service-role key (server only) bypasses RLS.

-- Table privileges for the Data API (needed when "grant API access to new tables" is off).
-- RLS above still decides which rows each user sees.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.courses to anon, authenticated;
grant select on public.lessons, public.enrollments, public.orders to authenticated;
grant all on public.courses, public.lessons, public.enrollments, public.orders to service_role;
grant execute on function public.jwt_email() to anon, authenticated, service_role;

-- ─── Starter courses (edit prices/titles in /admin.html later) ───
insert into public.courses (id, title, description, price_paise, published, sort) values
  ('gem-recorded', 'GeM Recorded Course', 'GeM registration se le kar bid submit karne tak — recorded videos, Hindi mein.', 99900, true, 1)
on conflict (id) do nothing;
