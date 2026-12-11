-- =============================================================================
-- FoodBridge — Smart Surplus Food Redistribution Platform
-- PostgreSQL Schema, Triggers, Storage & Row Level Security (RLS)
-- =============================================================================

-- Enable required extensions
create extension if not exists "pgcrypto";

-- Custom enums
do $$ begin
  create type public.user_role as enum ('provider', 'ngo', 'volunteer', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.verification_status as enum ('pending', 'verified', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.listing_status as enum (
    'available',
    'requested',
    'reserved',
    'in_transit',
    'completed',
    'expired',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.request_status as enum (
    'pending',
    'approved',
    'rejected',
    'in_transit',
    'completed',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.delivery_status as enum (
    'awaiting_volunteer',
    'claimed',
    'picked_up',
    'delivered',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

-- =============================================================================
-- 1. PROFILES
-- =============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  organization_name text,
  registration_number text,
  role public.user_role not null default 'ngo',
  verification_status public.verification_status not null default 'pending',
  phone text,
  address text,
  latitude double precision default 12.9716,
  longitude double precision default 77.5946,
  capacity_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- 2. FOOD LISTINGS
-- =============================================================================
create table if not exists public.food_listings (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null check (category in ('Cooked Meals', 'Bakery & Bread', 'Produce & Groceries', 'Packaged / Dry')),
  dietary_tags text[] not null default '{}',
  quantity_value numeric(10, 2) not null check (quantity_value > 0),
  quantity_unit text not null default 'meals',
  servings_estimate integer not null check (servings_estimate > 0),
  prepared_at timestamptz default now(),
  expires_at timestamptz not null,
  pickup_address text not null,
  latitude double precision not null,
  longitude double precision not null,
  pickup_instructions text,
  image_url text,
  status public.listing_status not null default 'available',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_food_listings_status on public.food_listings(status);
create index if not exists idx_food_listings_provider on public.food_listings(provider_id);
create index if not exists idx_food_listings_expires on public.food_listings(expires_at);

-- =============================================================================
-- 3. FOOD REQUESTS
-- =============================================================================
create table if not exists public.food_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.food_listings(id) on delete cascade,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  requested_servings integer not null check (requested_servings > 0),
  delivery_preference text not null default 'volunteer' check (delivery_preference in ('volunteer', 'self_pickup')),
  status public.request_status not null default 'pending',
  ngo_notes text,
  provider_response_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_food_requests_listing on public.food_requests(listing_id);
create index if not exists idx_food_requests_ngo on public.food_requests(ngo_id);

-- =============================================================================
-- 4. DELIVERY TASKS (VOLUNTEER LOGISTICS)
-- =============================================================================
create table if not exists public.delivery_tasks (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.food_listings(id) on delete cascade,
  request_id uuid not null unique references public.food_requests(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid references public.profiles(id) on delete set null,
  status public.delivery_status not null default 'awaiting_volunteer',
  claimed_at timestamptz,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  delivery_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_delivery_tasks_status on public.delivery_tasks(status);
create index if not exists idx_delivery_tasks_volunteer on public.delivery_tasks(volunteer_id);

alter table public.delivery_tasks
  drop constraint if exists chk_delivery_volunteer_not_provider;
alter table public.delivery_tasks
  add constraint chk_delivery_volunteer_not_provider
  check (volunteer_id is null or volunteer_id <> provider_id);

-- =============================================================================
-- 4B. USER CAPABILITIES (DUAL-ROLE PROVIDER <-> VOLUNTEER MAPPING)
-- =============================================================================
create table if not exists public.user_capabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  capability public.user_role not null check (capability in ('provider', 'volunteer')),
  activated_at timestamptz not null default now(),
  unique (user_id, capability)
);

create index if not exists idx_user_capabilities_user on public.user_capabilities(user_id);

-- =============================================================================
-- 5. ACTIVITY LOGS (ADMIN AUDIT & IMPACT STREAM)
-- =============================================================================
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- UPDATED_AT TRIGGERS
-- =============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_listings_updated_at on public.food_listings;
create trigger trg_listings_updated_at
  before update on public.food_listings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_requests_updated_at on public.food_requests;
create trigger trg_requests_updated_at
  before update on public.food_requests
  for each row execute function public.set_updated_at();

drop trigger if exists trg_deliveries_updated_at on public.delivery_tasks;
create trigger trg_deliveries_updated_at
  before update on public.delivery_tasks
  for each row execute function public.set_updated_at();

-- =============================================================================
-- AUTO-CREATE PROFILE ON SIGNUP
-- =============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'ngo');
  safe_role public.user_role := 'ngo';
begin
  -- Prevent self-escalation to admin on signup
  if requested_role in ('provider', 'ngo', 'volunteer') then
    safe_role := requested_role::public.user_role;
  end if;

  insert into public.profiles (
    id,
    email,
    full_name,
    organization_name,
    registration_number,
    role,
    verification_status,
    phone,
    address,
    latitude,
    longitude
  ) values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'organization_name',
    new.raw_user_meta_data ->> 'registration_number',
    safe_role,
    case when safe_role = 'volunteer' then 'verified'::public.verification_status else 'pending'::public.verification_status end,
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'address',
    coalesce((new.raw_user_meta_data ->> 'latitude')::double precision, 12.9716),
    coalesce((new.raw_user_meta_data ->> 'longitude')::double precision, 77.5946)
  );

  if safe_role in ('provider', 'volunteer') then
    insert into public.user_capabilities (user_id, capability)
    values (new.id, safe_role)
    on conflict (user_id, capability) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- RLS HELPER FUNCTIONS
-- =============================================================================
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_verified_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and verification_status = 'verified'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.has_capability(target_capability public.user_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = target_capability
  )
  or exists (
    select 1 from public.user_capabilities uc
    where uc.user_id = auth.uid() and uc.capability = target_capability
  );
$$;

-- =============================================================================
-- ENABLE ROW LEVEL SECURITY
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.user_capabilities enable row level security;
grant select, insert on public.user_capabilities to authenticated;
grant all on public.user_capabilities to service_role;
alter table public.food_listings enable row level security;
alter table public.food_requests enable row level security;
alter table public.delivery_tasks enable row level security;
alter table public.activity_logs enable row level security;

-- PROFILES POLICIES
drop policy if exists
"Profiles readable by authenticated users or public org info"
on public.profiles;

create policy "Users can read own profile or admin can read all"
on public.profiles
for select
to authenticated
using (
    id = auth.uid()
    OR public.is_admin()
);

drop policy if exists "Users can update own profile non-privileged fields" on public.profiles;
create policy "Users can update own profile non-privileged fields"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id or public.is_admin())
  with check (
    public.is_admin()
    or (
      auth.uid() = id
      and role = (select role from public.profiles where id = auth.uid())
      and verification_status = (select verification_status from public.profiles where id = auth.uid())
    )
  );

-- USER CAPABILITIES POLICIES
drop policy if exists "Users can read own capabilities or admin can read all" on public.user_capabilities;
create policy "Users can read own capabilities or admin can read all"
  on public.user_capabilities for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Providers and volunteers can activate dual capabilities" on public.user_capabilities;
create policy "Providers and volunteers can activate dual capabilities"
  on public.user_capabilities for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and capability in ('provider', 'volunteer')
    and public.current_user_role() in ('provider', 'volunteer')
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.verification_status <> 'rejected'
    )
  );

-- FOOD LISTINGS POLICIES
drop policy if exists "Public can view available or active listings" on public.food_listings;
create policy "Public can view available or active listings"
  on public.food_listings for select
  using (true);

drop policy if exists "Verified providers can insert listings" on public.food_listings;
create policy "Verified providers can insert listings"
  on public.food_listings for insert
  to authenticated
  with check (
    provider_id = auth.uid()
    and public.has_capability('provider')
    and public.is_verified_user()
  );

drop policy if exists "Provider owner, involved NGO/volunteer, or admin can update listings" on public.food_listings;
create policy "Provider owner, involved NGO/volunteer, or admin can update listings"
  on public.food_listings for update
  to authenticated
  using (
    provider_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.food_requests r
      where r.listing_id = id and r.ngo_id = auth.uid()
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.listing_id = id and d.volunteer_id = auth.uid()
    )
  )
  with check (
    provider_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.food_requests r
      where r.listing_id = id and r.ngo_id = auth.uid()
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.listing_id = id and d.volunteer_id = auth.uid()
    )
  );

drop policy if exists "Provider owner or admin can delete listings" on public.food_listings;
create policy "Provider owner or admin can delete listings"
  on public.food_listings for delete
  to authenticated
  using (provider_id = auth.uid() or public.is_admin());

-- FOOD REQUESTS POLICIES
drop policy if exists "Involved NGO, provider, volunteer or admin can read requests" on public.food_requests;
create policy "Involved NGO, provider, volunteer or admin can read requests"
  on public.food_requests for select
  to authenticated
  using (
    ngo_id = auth.uid()
    or public.is_admin()
    or public.has_capability('volunteer')
    or exists (
      select 1 from public.food_listings l
      where l.id = listing_id and l.provider_id = auth.uid()
    )
  );

drop policy if exists "Verified NGOs can create requests" on public.food_requests;
create policy "Verified NGOs can create requests"
  on public.food_requests for insert
  to authenticated
  with check (
    ngo_id = auth.uid()
    and public.current_user_role() = 'ngo'
    and public.is_verified_user()
  );

drop policy if exists "Provider, NGO owner, volunteer or admin can update requests" on public.food_requests;
create policy "Provider, NGO owner, volunteer or admin can update requests"
  on public.food_requests for update
  to authenticated
  using (
    ngo_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.food_listings l
      where l.id = listing_id and l.provider_id = auth.uid()
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.request_id = id and d.volunteer_id = auth.uid()
    )
  );

-- DELIVERY TASKS POLICIES
drop policy if exists "Authenticated participants can view delivery tasks" on public.delivery_tasks;
create policy "Authenticated participants can view delivery tasks"
  on public.delivery_tasks for select
  to authenticated
  using (
    provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
    or public.has_capability('volunteer')
    or public.is_admin()
  );

drop policy if exists "Provider or admin can create delivery task on approval" on public.delivery_tasks;
create policy "Provider or admin can create delivery task on approval"
  on public.delivery_tasks for insert
  to authenticated
  with check (provider_id = auth.uid() or public.is_admin());

drop policy if exists "Volunteers can claim unassigned tasks or update own tasks" on public.delivery_tasks;
create policy "Volunteers can claim unassigned tasks or update own tasks"
  on public.delivery_tasks for update
  to authenticated
  using (
    public.is_admin()
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
    or (
      volunteer_id is null
      and status = 'awaiting_volunteer'
      and provider_id <> auth.uid()
      and public.has_capability('volunteer')
      and public.is_verified_user()
    )
  )
  with check (
    public.is_admin()
    or (
      (volunteer_id is null or volunteer_id <> provider_id)
      and (
        provider_id = auth.uid()
        or ngo_id = auth.uid()
        or volunteer_id = auth.uid()
      )
    )
  );

-- ACTIVITY LOGS POLICIES
drop policy if exists
"Authenticated users can read activity logs"
on public.activity_logs;

create policy "Only admins can read activity logs"
on public.activity_logs
for select
to authenticated
using (
    public.is_admin()
);

drop policy if exists "Authenticated users can append activity logs" on public.activity_logs;
create policy "Authenticated users can append activity logs"
  on public.activity_logs for insert
  to authenticated
  with check (actor_id = auth.uid() or public.is_admin());

-- =============================================================================
-- SUPABASE STORAGE: FOOD IMAGES BUCKET
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('food-images', 'food-images', true)
on conflict (id) do nothing;

drop policy if exists "Public can view food images" on storage.objects;
create policy "Public can view food images"
  on storage.objects for select
  using (bucket_id = 'food-images');

drop policy if exists "Authenticated users can upload food images" on storage.objects;
create policy "Authenticated users can upload food images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'food-images');

drop policy if exists "Owners can delete their food images" on storage.objects;
create policy "Owners can delete their food images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'food-images' and owner = auth.uid());

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
