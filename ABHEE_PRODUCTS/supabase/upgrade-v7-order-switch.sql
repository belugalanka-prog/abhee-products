-- =====================================================================
-- ABHEE PRODUCTS - upgrade 7: "Taking orders" on/off switch.
-- Adds a short note customers see while orders are paused, and an
-- optional time when orders switch back on by themselves.
-- Safe to run more than once. Run it once in Supabase > SQL Editor.
-- (schema.sql already includes everything below for new installs.)
-- =====================================================================

alter table public.site_settings add column if not exists orders_enabled boolean not null default true;
alter table public.site_settings add column if not exists orders_paused_message text not null default '';
alter table public.site_settings add column if not exists orders_paused_until timestamptz;
