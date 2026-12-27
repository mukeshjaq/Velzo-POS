create extension if not exists "pgcrypto";

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  plan_code text not null default 'basic' check (plan_code in ('basic', 'mid', 'top_end')),
  daily_scan_limit int default 200,
  brand_name text,
  logo_url text,
  bill_bg_url text,
  primary_color text not null default '#111827',
  accent_color text not null default '#F59E0B',
  gstin text,
  special_banner text not null default 'Cutting Chai + Bun Maska Combo',
  offer_banner text not null default '15% off pre-orders between 4–6 PM',
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  title text not null,
  price_inr numeric(10,2) not null,
  image_url text,
  is_special boolean not null default false
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_phone text not null,
  items jsonb not null,
  total_inr numeric(10,2) not null,
  status text not null default 'ACCEPTED'
    check (status in ('ACCEPTED', 'STARTED_PREPARING', 'READY_TO_TAKE', 'COMPLETED')),
  check_prep_started boolean not null default false,
  check_ready_verified boolean not null default false,
  check_handed_over boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.vendor_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  vendor_name text not null,
  vendor_gstin text,
  vendor_phone text not null,
  vendor_email text not null,
  amount_inr numeric(10,2) not null,
  channel_status text not null default 'QUEUED_WA_EMAIL',
  created_at timestamptz not null default now()
);

create table if not exists public.daily_scan_usage (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day_ist date not null default ((now() at time zone 'Asia/Kolkata')::date),
  scan_count int not null default 0,
  primary key (tenant_id, day_ist)
);

-- Trial Seed: 1 Shop
insert into public.tenants (id, slug, name, plan_code, daily_scan_limit, brand_name, gstin)
values (
  '11111111-1111-1111-1111-111111111111',
  '0mini-chai',
  '#0mini Tea & Bites',
  'basic',
  200,
  '#0mini Tea & Bites',
  '29ABCDE1234F1Z5'
) on conflict (slug) do nothing;

insert into public.menu_items (tenant_id, title, price_inr, is_special)
values
  ('11111111-1111-1111-1111-111111111111', 'Masala Cutting Chai', 25, true),
  ('11111111-1111-1111-1111-111111111111', 'Bun Maska', 45, false)
on conflict do nothing;

-- Enable RLS (for trial demo, add role/tenant policies before public launch)
alter table public.tenants enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.vendor_invoices enable row level security;
alter table public.daily_scan_usage enable row level security;

create policy "trial_read_tenants" on public.tenants for select using (true);
create policy "trial_write_tenants" on public.tenants for all using (true) with check (true);
create policy "trial_menu" on public.menu_items for all using (true) with check (true);
create policy "trial_orders" on public.orders for all using (true) with check (true);
create policy "trial_vendors" on public.vendor_invoices for all using (true) with check (true);
create policy "trial_usage" on public.daily_scan_usage for all using (true) with check (true);
