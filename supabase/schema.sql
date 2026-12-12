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
  rejection_reason text,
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
  food_preparation_type text,
  constraint food_listings_preparation_type_check
    check (food_preparation_type in ('raw', 'cooked')),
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

-- Additive migration support: old rows stay NULL until a provider classifies them.
alter table public.food_listings
  add column if not exists food_preparation_type text;

do $$ begin
  alter table public.food_listings
    add constraint food_listings_preparation_type_check
    check (food_preparation_type in ('raw', 'cooked'));
exception when duplicate_object then null; end $$;

create or replace function public.require_food_preparation_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_preparation_type is null then
    if tg_op = 'INSERT' then
      raise exception using
        errcode = '23514',
        message = 'Food preparation type must be selected (raw or cooked).';
    elsif old.food_preparation_type is not null then
      raise exception using
        errcode = '23514',
        message = 'Food preparation type must be selected (raw or cooked).';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_food_listings_require_preparation_type on public.food_listings;
create trigger trg_food_listings_require_preparation_type
  before insert or update on public.food_listings
  for each row execute function public.require_food_preparation_type();

create index if not exists idx_food_listings_status on public.food_listings(status);
create index if not exists idx_food_listings_provider on public.food_listings(provider_id);
create index if not exists idx_food_listings_expires on public.food_listings(expires_at);
create index if not exists idx_food_listings_preparation_type_status
  on public.food_listings(food_preparation_type, status);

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
-- 6. PLATFORM SETTINGS (CENTRALIZED CONFIGURATION SOURCE OF TRUTH)
-- =============================================================================
create table if not exists public.platform_settings (
  key text primary key,
  numeric_value numeric(10, 4) not null check (numeric_value >= 0),
  description text,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (key, numeric_value, description)
values (
  'co2_factor_per_meal',
  1.15,
  'Configurable platform estimation assumption (kg CO2e per rescued meal/serving); not independently validated.'
)
on conflict (key) do nothing;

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

drop trigger if exists trg_platform_settings_updated_at on public.platform_settings;
create trigger trg_platform_settings_updated_at
  before update on public.platform_settings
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

create or replace function public.current_user_verification_status()
returns public.verification_status
language sql
stable
security definer
set search_path = public
as $$
  select verification_status from public.profiles where id = auth.uid();
$$;

create or replace function public.current_user_rejection_reason()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rejection_reason from public.profiles where id = auth.uid();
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
-- CAPABILITY ACTIVATION & LISTING INTEGRITY TRIGGERS
-- =============================================================================
create or replace function public.handle_capability_activation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  user_primary_role public.user_role;
begin
  select role into user_primary_role
  from public.profiles
  where id = new.user_id;

  if new.capability = 'provider' and user_primary_role = 'volunteer' then
    update public.profiles
    set verification_status = 'pending',
        rejection_reason = null
    where id = new.user_id
      and verification_status <> 'rejected';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_user_capabilities_after_insert on public.user_capabilities;
create trigger trg_user_capabilities_after_insert
  after insert on public.user_capabilities
  for each row execute function public.handle_capability_activation();

create or replace function public.enforce_food_listing_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;

  if auth.uid() = old.provider_id then
    if new.provider_id <> old.provider_id then
      raise exception 'Ownership of a food listing cannot be transferred.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.provider_id <> old.provider_id
     or new.title <> old.title
     or new.description <> old.description
     or new.category <> old.category
     or new.dietary_tags is distinct from old.dietary_tags
     or new.quantity_value <> old.quantity_value
     or new.quantity_unit <> old.quantity_unit
     or new.servings_estimate <> old.servings_estimate
     or new.prepared_at is distinct from old.prepared_at
     or new.expires_at <> old.expires_at
     or new.pickup_address <> old.pickup_address
     or new.latitude <> old.latitude
     or new.longitude <> old.longitude
     or new.pickup_instructions is distinct from old.pickup_instructions
     or new.image_url is distinct from old.image_url then
    raise exception 'Only the listing owner or an administrator can edit listing details.'
      using errcode = '42501';
  end if;

  if new.status not in ('requested', 'in_transit', 'completed') then
    raise exception 'Invalid listing status transition for non-owner.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_food_listings_enforce_update on public.food_listings;
create trigger trg_food_listings_enforce_update
  before update on public.food_listings
  for each row execute function public.enforce_food_listing_update();

-- =============================================================================
-- TRUSTED BACKEND RPCs
-- =============================================================================
create or replace function public.admin_verify_user(
  target_user_id uuid,
  new_status public.verification_status,
  reason text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  updated_profile public.profiles;
  clean_reason text := nullif(trim(coalesce(reason, '')), '');
begin
  if caller_id is null or not public.is_admin() then
    raise exception 'Only authorized administrators can verify or reject accounts.'
      using errcode = '42501';
  end if;

  if target_user_id is null then
    raise exception 'Target user ID is required.'
      using errcode = '22023';
  end if;

  if target_user_id = caller_id then
    raise exception 'Administrators cannot modify their own verification status.'
      using errcode = '42501';
  end if;

  if new_status = 'rejected' and clean_reason is null then
    raise exception 'Please provide a rejection reason when declining an account.'
      using errcode = '22023';
  end if;

  update public.profiles
  set
    verification_status = new_status,
    rejection_reason = case
      when new_status = 'rejected' then clean_reason
      else null
    end
  where id = target_user_id
    and role <> 'admin'
  returning * into updated_profile;

  if updated_profile.id is null then
    raise exception 'Target non-admin account not found.'
      using errcode = 'P0002';
  end if;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'user_verification_updated',
    'profile',
    target_user_id,
    case
      when new_status = 'rejected' and clean_reason is not null then
        format(
          'Admin marked %s as %s. Reason: %s',
          coalesce(updated_profile.organization_name, updated_profile.full_name),
          new_status::text,
          clean_reason
        )
      else
        format(
          'Admin marked %s as %s.',
          coalesce(updated_profile.organization_name, updated_profile.full_name),
          new_status::text
        )
    end
  );

  return updated_profile;
end;
$$;

create or replace function public.activate_user_capability(target_capability public.user_role)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_profile public.profiles;
  inserted_row boolean := false;
begin
  if caller_id is null then
    raise exception 'Authentication required to activate a capability.'
      using errcode = '42501';
  end if;

  select * into caller_profile
  from public.profiles
  where id = caller_id;

  if caller_profile.id is null then
    raise exception 'Profile not found.'
      using errcode = 'P0002';
  end if;

  if caller_profile.role not in ('provider', 'volunteer') then
    raise exception 'Dual-role switching is only available for Food Providers and Riding Saviors.'
      using errcode = '42501';
  end if;

  if target_capability not in ('provider', 'volunteer') then
    raise exception 'Invalid capability requested.'
      using errcode = '22023';
  end if;

  if caller_profile.verification_status = 'rejected' then
    raise exception 'Rejected accounts cannot activate additional capabilities.'
      using errcode = '42501';
  end if;

  insert into public.user_capabilities (user_id, capability)
  values (caller_id, target_capability)
  on conflict (user_id, capability) do nothing;

  get diagnostics inserted_row = row_count;

  if inserted_row then
    insert into public.activity_logs (
      actor_id,
      action,
      entity_type,
      entity_id,
      summary
    ) values (
      caller_id,
      'capability_activated',
      'profile',
      caller_id,
      format(
        '%s activated %s capability.',
        coalesce(caller_profile.organization_name, caller_profile.full_name),
        case when target_capability = 'provider' then 'Food Provider' else 'Riding Savior' end
      )
    );
  end if;

  select * into caller_profile
  from public.profiles
  where id = caller_id;

  return caller_profile;
end;
$$;

create or replace function public.get_public_org_summaries(org_ids uuid[])
returns table (
  id uuid,
  organization_name text,
  full_name text,
  role public.user_role,
  verification_status public.verification_status
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.organization_name,
    p.full_name,
    p.role,
    p.verification_status
  from public.profiles p
  where p.id = any(coalesce(org_ids, '{}'::uuid[]))
    and (
      p.verification_status = 'verified'
      or p.id = auth.uid()
      or public.is_admin()
    );
$$;

create or replace function public.get_participant_profiles(target_ids uuid[])
returns table (
  id uuid,
  full_name text,
  organization_name text,
  registration_number text,
  role public.user_role,
  verification_status public.verification_status,
  phone text,
  address text,
  latitude double precision,
  longitude double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.full_name,
    p.organization_name,
    p.registration_number,
    p.role,
    p.verification_status,
    p.phone,
    p.address,
    p.latitude,
    p.longitude
  from public.profiles p
  where auth.uid() is not null
    and p.id = any(coalesce(target_ids, '{}'::uuid[]))
    and (
      p.id = auth.uid()
      or public.is_admin()
      or exists (
        select 1
        from public.food_requests r
        join public.food_listings l on l.id = r.listing_id
        where (r.ngo_id = auth.uid() and l.provider_id = p.id)
           or (l.provider_id = auth.uid() and r.ngo_id = p.id)
      )
      or exists (
        select 1
        from public.delivery_tasks d
        where (
          d.volunteer_id = auth.uid()
          or d.provider_id = auth.uid()
          or d.ngo_id = auth.uid()
          or (d.status = 'awaiting_volunteer' and public.has_capability('volunteer'))
        )
        and p.id in (d.provider_id, d.ngo_id, d.volunteer_id)
      )
    );
$$;

-- Platform impact stats RPC (Live Mode excludes the Demo Mode 1,240-meal baseline).
-- Reads co2_factor_per_meal from public.platform_settings (falling back to 1.15
-- only if the setting row is missing) and returns co2FactorPerMeal so the client UI
-- always reflects the exact factor used by the database calculation.
-- The 1.15 default is a platform estimation assumption and has not been
-- independently validated.
create or replace function public.get_platform_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with completed_meals as (
    select coalesce(sum(servings_estimate), 0)::bigint as total_meals
    from public.food_listings
    where status = 'completed'
  ),
  co2_factor as (
    select coalesce(
      (select numeric_value from public.platform_settings where key = 'co2_factor_per_meal'),
      1.15
    )::numeric as factor_per_meal
  ),
  active_batches as (
    select count(*)::bigint as active_count
    from public.food_listings
    where status in ('available', 'requested')
  ),
  verified_orgs as (
    select
      count(*) filter (where role = 'ngo' and verification_status = 'verified')::bigint as verified_ngos,
      count(*) filter (
        where verification_status = 'verified'
          and (
            role = 'provider'
            or exists (
              select 1 from public.user_capabilities uc
              where uc.user_id = profiles.id and uc.capability = 'provider'
            )
          )
      )::bigint as verified_providers
    from public.profiles
  ),
  delivered_tasks as (
    select count(*)::bigint as completed_deliveries
    from public.delivery_tasks
    where status = 'delivered'
  )
  select jsonb_build_object(
    'totalMealsRescued', (select total_meals from completed_meals),
    'activeListingsCount', (select active_count from active_batches),
    'verifiedNgos', (select verified_ngos from verified_orgs),
    'verifiedProviders', (select verified_providers from verified_orgs),
    'completedDeliveries', (select completed_deliveries from delivered_tasks),
    'co2PreventedKg', round((select total_meals from completed_meals) * (select factor_per_meal from co2_factor))::bigint,
    'co2FactorPerMeal', (select factor_per_meal from co2_factor)::double precision
  );
$$;

-- =============================================================================
-- TABLE PRIVILEGES & ENABLE ROW LEVEL SECURITY
-- =============================================================================
grant usage on schema public to anon, authenticated, service_role;

grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

grant select, insert on public.user_capabilities to authenticated;
grant all on public.user_capabilities to service_role;

grant select on public.food_listings to anon;
grant select, insert, update, delete on public.food_listings to authenticated;
grant all on public.food_listings to service_role;

grant select, insert, update on public.food_requests to authenticated;
grant all on public.food_requests to service_role;

grant select, insert, update on public.delivery_tasks to authenticated;
grant all on public.delivery_tasks to service_role;

grant select, insert on public.activity_logs to authenticated;
grant all on public.activity_logs to service_role;

grant select on public.platform_settings to anon, authenticated;
grant insert, update, delete on public.platform_settings to authenticated;
grant all on public.platform_settings to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.current_user_verification_status() to authenticated;
grant execute on function public.current_user_rejection_reason() to authenticated;
grant execute on function public.is_verified_user() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.has_capability(public.user_role) to authenticated;
grant execute on function public.admin_verify_user(uuid, public.verification_status, text) to authenticated;
grant execute on function public.activate_user_capability(public.user_role) to authenticated;
grant execute on function public.get_public_org_summaries(uuid[]) to anon, authenticated;
grant execute on function public.get_participant_profiles(uuid[]) to authenticated;
grant execute on function public.get_platform_stats() to anon, authenticated;

alter table public.profiles enable row level security;
alter table public.user_capabilities enable row level security;
alter table public.food_listings enable row level security;
alter table public.food_requests enable row level security;
alter table public.delivery_tasks enable row level security;
alter table public.activity_logs enable row level security;
alter table public.platform_settings enable row level security;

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
      and role = public.current_user_role()
      and verification_status = public.current_user_verification_status()
      and rejection_reason is not distinct from public.current_user_rejection_reason()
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
    and public.current_user_verification_status() <> 'rejected'
  );

-- FOOD LISTINGS POLICIES
drop policy if exists "Public can view available or active listings" on public.food_listings;
create policy "Public can view available or active listings"
  on public.food_listings for select
  using (
    status in ('available', 'requested', 'completed')
    or provider_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.food_requests r
      where r.listing_id = id and r.ngo_id = auth.uid()
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.listing_id = id
        and (
          d.volunteer_id = auth.uid()
          or (d.status = 'awaiting_volunteer' and public.has_capability('volunteer'))
        )
    )
  );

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
    public.is_admin()
    or (
      provider_id = auth.uid()
      and public.has_capability('provider')
      and public.is_verified_user()
    )
    or exists (
      select 1 from public.food_requests r
      where r.listing_id = id
        and r.ngo_id = auth.uid()
        and r.status in ('pending', 'approved', 'completed')
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.listing_id = id
        and d.volunteer_id = auth.uid()
        and d.status in ('claimed', 'picked_up', 'delivered')
    )
  )
  with check (
    public.is_admin()
    or (
      provider_id = auth.uid()
      and public.has_capability('provider')
      and public.is_verified_user()
    )
    or exists (
      select 1 from public.food_requests r
      where r.listing_id = id
        and r.ngo_id = auth.uid()
        and r.status in ('pending', 'approved', 'completed')
    )
    or exists (
      select 1 from public.delivery_tasks d
      where d.listing_id = id
        and d.volunteer_id = auth.uid()
        and d.status in ('claimed', 'picked_up', 'delivered')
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
      and (
        public.is_verified_user()
        or (
          public.current_user_role() = 'volunteer'
          and public.current_user_verification_status() <> 'rejected'
        )
      )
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

-- PLATFORM SETTINGS POLICIES
drop policy if exists "Public can read platform settings" on public.platform_settings;
create policy "Public can read platform settings"
  on public.platform_settings for select
  using (true);

drop policy if exists "Only admins can modify platform settings" on public.platform_settings;
create policy "Only admins can modify platform settings"
  on public.platform_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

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
