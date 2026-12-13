-- =====================================================================
-- ABHEE PRODUCTS - upgrade 6: "Live now" in the admin panel.
-- Counts shop visitors who are on the site right now, and remembers
-- when each team member was last online.
-- Safe to run more than once. Run it once in Supabase > SQL Editor.
-- (schema.sql already includes everything below for new installs.)
-- =====================================================================

-- One row per browser that visited the shop (a random id, no personal data).
create table if not exists public.site_visitors (
  visitor_id text primary key,
  path text not null default '/',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists idx_site_visitors_seen on public.site_visitors (last_seen_at desc);

-- When each team member was last active in the admin panel.
alter table public.admin_users add column if not exists last_seen_at timestamptz;

-- Helps "who is online" look up recent sessions quickly.
create index if not exists idx_admin_sessions_seen on public.admin_sessions (last_seen_at desc);

-- Lock it down: only the website's server can read or write it.
alter table public.site_visitors enable row level security;
revoke all on public.site_visitors from anon, authenticated;
