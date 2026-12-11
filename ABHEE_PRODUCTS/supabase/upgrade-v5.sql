-- =====================================================================
-- ABHEE PRODUCTS - upgrades 4 and 5: costing, expenses, package labels,
-- delivery labels and a second customer phone number.
-- Safe to run more than once. Run it once in Supabase > SQL Editor.
-- (schema.sql already includes everything below for new installs.)
-- =====================================================================

-- Ingredients and packing materials you buy.
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null default 'kg' check (unit in ('kg', 'g', 'l', 'ml', 'pcs')),
  cost_per_unit_lkr numeric(14, 4) not null default 0 check (cost_per_unit_lkr >= 0),
  supplier text not null default '',
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ux_ingredients_name on public.ingredients (lower(name));

-- Each purchase. The newest purchase sets the ingredient's current cost.
create table if not exists public.ingredient_purchases (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  purchased_on date not null default current_date,
  quantity numeric(14, 3) not null check (quantity > 0),
  total_cost_lkr numeric(14, 2) not null check (total_cost_lkr >= 0),
  supplier text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_purchases_ingredient on public.ingredient_purchases (ingredient_id, purchased_on desc, created_at desc);
create index if not exists idx_purchases_date on public.ingredient_purchases (purchased_on);

-- Other business expenses: rent, electricity, transport, grinding, wages...
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default current_date,
  category text not null,
  description text not null default '',
  amount_lkr numeric(14, 2) not null check (amount_lkr >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_expenses_date on public.expenses (spent_on);

-- Batch recipes / costing sheets. items and packs are JSON lists:
--   items: [{ "ingredientId": uuid, "quantity": number }]
--   packs: [{ "label": "100 g", "weightGrams": 100, "packagingCostLkr": 18, "variantId": uuid|null }]
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  product_id uuid references public.products(id) on delete set null,
  output_kg numeric(12, 3) not null check (output_kg > 0),
  wastage_percent numeric(5, 2) not null default 0 check (wastage_percent >= 0 and wastage_percent < 90),
  labour_cost_lkr numeric(14, 2) not null default 0 check (labour_cost_lkr >= 0),
  overhead_cost_lkr numeric(14, 2) not null default 0 check (overhead_cost_lkr >= 0),
  other_cost_lkr numeric(14, 2) not null default 0 check (other_cost_lkr >= 0),
  pricing_mode text not null default 'markup' check (pricing_mode in ('markup', 'margin')),
  pricing_percent numeric(7, 2) not null default 40 check (pricing_percent >= 0),
  round_to integer not null default 10 check (round_to >= 1),
  items jsonb not null default '[]'::jsonb,
  packs jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_recipes_product on public.recipes (product_id);

-- Small key/value store for admin preferences (e.g. the package label layout).
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['ingredients','expenses','recipes','app_config'] loop
    execute format('drop trigger if exists trg_%1$s_updated on public.%1$s', t);
    execute format('create trigger trg_%1$s_updated before update on public.%1$s for each row execute function public.set_updated_at()', t);
  end loop;
  foreach t in array array['ingredients','ingredient_purchases','expenses','recipes','app_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Upgrade 5: second customer number (the courier calls this one).
alter table public.orders add column if not exists customer_call_phone text not null default '';
