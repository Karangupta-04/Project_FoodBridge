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
    'verified',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

alter type public.delivery_status add value if not exists 'verified';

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

alter table public.profiles
  add column if not exists rejection_reason text;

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

alter table public.food_listings
  add column if not exists prepared_at timestamptz default now();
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
  ngo_pickup_image_url text,
  image_verification_status text not null default 'pending',
  pickup_status text,
  verified_at timestamptz,
  verification_result jsonb,
  admin_reviewed_by uuid references public.profiles(id) on delete set null,
  admin_reviewed_at timestamptz,
  admin_review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.food_requests
  add column if not exists ngo_pickup_image_url text,
  add column if not exists image_verification_status text not null default 'pending',
  add column if not exists pickup_status text,
  add column if not exists verified_at timestamptz,
  add column if not exists verification_result jsonb,
  add column if not exists admin_reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists admin_reviewed_at timestamptz,
  add column if not exists admin_review_notes text;

alter table public.food_requests
  drop constraint if exists chk_food_requests_image_verification_status;
alter table public.food_requests
  add constraint chk_food_requests_image_verification_status
  check (
    image_verification_status in (
      'pending',
      'processing',
      'verified',
      'failed',
      'review_required',
      'manually_approved',
      'rejected'
    )
  );

alter table public.food_requests
  drop constraint if exists chk_food_requests_pickup_status;
alter table public.food_requests
  add constraint chk_food_requests_pickup_status
  check (
    pickup_status is null
    or pickup_status in ('pending_pickup', 'completed', 'cancelled')
  );

create index if not exists idx_food_requests_listing on public.food_requests(listing_id);
create index if not exists idx_food_requests_ngo on public.food_requests(ngo_id);
create index if not exists idx_food_requests_pickup_status on public.food_requests(pickup_status);
create index if not exists idx_food_requests_image_verification_status on public.food_requests(image_verification_status);

-- =============================================================================
-- 4. DELIVERY TASKS (VOLUNTEER LOGISTICS & TWO-STAGE CAMERA VERIFICATION)
-- =============================================================================
create sequence if not exists public.delivery_code_seq start with 1 increment by 1;

create table if not exists public.delivery_tasks (
  id uuid primary key default gen_random_uuid(),
  delivery_code text,
  listing_id uuid not null references public.food_listings(id) on delete cascade,
  request_id uuid not null unique references public.food_requests(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid references public.profiles(id) on delete set null,
  status public.delivery_status not null default 'awaiting_volunteer',
  delivery_status text not null default 'Pending'
    check (delivery_status in ('Pending', 'Picked Up', 'Delivered', 'Verified', 'Cancelled')),
  image_comparison_status text not null default 'Pending'
    check (image_comparison_status in ('Pending', 'Processing', 'Matched', 'Review Required', 'Manually Approved', 'Rejected')),
  rider_photo_path text,
  ngo_photo_path text,
  rider_verified_at timestamptz,
  ngo_verified_at timestamptz,
  ngo_verified_by uuid references public.profiles(id) on delete set null,
  similarity_score numeric(5, 2),
  comparison_details jsonb,
  comparison_completed_at timestamptz,
  admin_reviewed_by uuid references public.profiles(id) on delete set null,
  admin_reviewed_at timestamptz,
  admin_review_notes text,
  claimed_at timestamptz,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  delivery_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure columns & constraints exist when applying schema.sql to an existing database
alter table public.delivery_tasks
  add column if not exists delivery_code text,
  add column if not exists delivery_status text not null default 'Pending',
  add column if not exists image_comparison_status text not null default 'Pending',
  add column if not exists rider_photo_path text,
  add column if not exists ngo_photo_path text,
  add column if not exists rider_verified_at timestamptz,
  add column if not exists ngo_verified_at timestamptz,
  add column if not exists ngo_verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists similarity_score numeric(5, 2),
  add column if not exists comparison_details jsonb,
  add column if not exists comparison_completed_at timestamptz,
  add column if not exists admin_reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists admin_reviewed_at timestamptz,
  add column if not exists admin_review_notes text;

alter table public.delivery_tasks
  drop constraint if exists chk_delivery_tasks_delivery_status;
alter table public.delivery_tasks
  add constraint chk_delivery_tasks_delivery_status
  check (delivery_status in ('Pending', 'Picked Up', 'Delivered', 'Verified', 'Cancelled'));

alter table public.delivery_tasks
  drop constraint if exists chk_delivery_tasks_image_comparison_status;
alter table public.delivery_tasks
  add constraint chk_delivery_tasks_image_comparison_status
  check (
    image_comparison_status in (
      'Pending',
      'Processing',
      'Matched',
      'Not Matched',
      'Review Required',
      'Comparison Failed',
      'Manually Approved',
      'Rejected'
    )
  );

do $$
begin
  perform set_config('app.trusted_delivery_op', 'true', true);
  update public.delivery_tasks
  set
    delivery_status = case status::text
      when 'awaiting_volunteer' then 'Pending'
      when 'claimed' then 'Pending'
      when 'picked_up' then 'Picked Up'
      when 'delivered' then 'Delivered'
      when 'verified' then 'Verified'
      when 'cancelled' then 'Cancelled'
      else 'Pending'
    end,
    delivery_code = coalesce(
      delivery_code,
      'FB-DEL-' || lpad(nextval('public.delivery_code_seq')::text, 3, '0')
    )
  where delivery_code is null
     or delivery_status not in ('Pending', 'Picked Up', 'Delivered', 'Verified', 'Cancelled');
end $$;

create index if not exists idx_delivery_tasks_status on public.delivery_tasks(status);
create index if not exists idx_delivery_tasks_volunteer on public.delivery_tasks(volunteer_id);
create unique index if not exists idx_delivery_tasks_delivery_code
  on public.delivery_tasks(delivery_code)
  where delivery_code is not null;
create index if not exists idx_delivery_tasks_delivery_status
  on public.delivery_tasks(delivery_status);
create index if not exists idx_delivery_tasks_image_comparison_status
  on public.delivery_tasks(image_comparison_status);

-- Self-delivery is allowed for dual-role Provider/Riding Saviour accounts.

-- =============================================================================
-- 4A. VERIFICATION SETTINGS, AUDIT EVENTS & NOTIFICATIONS
-- =============================================================================
create table if not exists public.verification_settings (
  id integer primary key default 1 check (id = 1),
  similarity_threshold numeric(5, 2) not null default 70.00
    check (similarity_threshold >= 10 and similarity_threshold <= 99),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.verification_settings (id, similarity_threshold)
values (1, 70.00)
on conflict (id) do nothing;

create table if not exists public.delivery_verification_events (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.delivery_tasks(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  delivery_status_after text not null,
  image_comparison_status_after text not null,
  similarity_score numeric(5, 2),
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_delivery_verification_events_delivery
  on public.delivery_verification_events(delivery_id, created_at desc);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  delivery_id uuid references public.delivery_tasks(id) on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient
  on public.notifications(recipient_id, created_at desc);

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
  if public.is_admin()
     or (current_setting('app.trusted_journey_op', true) = 'true' and pg_trigger_depth() > 1) then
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
    where delivery_status in ('Delivered', 'Verified')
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
        and d.delivery_status in ('Pending', 'Picked Up', 'Delivered', 'Verified')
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
        and d.delivery_status in ('Pending', 'Picked Up', 'Delivered', 'Verified')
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
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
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
-- TWO-STAGE CAMERA VERIFICATION TRIGGERS, RPCs, RLS & PRIVATE STORAGE
-- =============================================================================
create or replace function public.handle_delivery_task_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.delivery_code is null or trim(new.delivery_code) = '' then
    new.delivery_code := 'FB-DEL-' || lpad(nextval('public.delivery_code_seq')::text, 3, '0');
  end if;

  if new.delivery_status is null then
    new.delivery_status := case new.status::text
      when 'picked_up' then 'Picked Up'
      when 'delivered' then 'Delivered'
      when 'verified' then 'Verified'
      when 'cancelled' then 'Cancelled'
      else 'Pending'
    end;
  end if;

  if new.image_comparison_status is null then
    new.image_comparison_status := 'Pending';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_delivery_tasks_before_insert on public.delivery_tasks;
create trigger trg_delivery_tasks_before_insert
  before insert on public.delivery_tasks
  for each row execute function public.handle_delivery_task_insert();

create or replace function public.enforce_delivery_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_trusted_op boolean := current_setting('app.trusted_delivery_op', true) = 'true'
    or auth.role() = 'service_role'
    or current_user in ('postgres', 'supabase_admin');
begin
  if is_trusted_op then
    return new;
  end if;

  if new.delivery_code is distinct from old.delivery_code
     or new.image_comparison_status is distinct from old.image_comparison_status
     or new.rider_photo_path is distinct from old.rider_photo_path
     or new.ngo_photo_path is distinct from old.ngo_photo_path
     or new.rider_verified_at is distinct from old.rider_verified_at
     or new.ngo_verified_at is distinct from old.ngo_verified_at
     or new.ngo_verified_by is distinct from old.ngo_verified_by
     or new.similarity_score is distinct from old.similarity_score
     or new.comparison_details is distinct from old.comparison_details
     or new.comparison_completed_at is distinct from old.comparison_completed_at
     or new.admin_reviewed_by is distinct from old.admin_reviewed_by
     or new.admin_reviewed_at is distinct from old.admin_reviewed_at
     or new.admin_review_notes is distinct from old.admin_review_notes then
    raise exception 'Verification and image comparison statuses can only be modified by authorized verification workflows.'
      using errcode = '42501';
  end if;

  if old.delivery_status = 'Verified' and not public.is_admin() then
    raise exception 'Verified deliveries cannot be modified.'
      using errcode = '42501';
  end if;

  if (new.delivery_status = 'Verified' or new.status::text = 'verified') then
    raise exception 'Deliveries cannot be marked Verified before backend image comparison or Admin approval.'
      using errcode = '42501';
  end if;

  if (new.delivery_status = 'Delivered' or new.status::text = 'delivered')
     and old.delivery_status <> 'Delivered' then
    raise exception 'Submit handover proof photograph via camera verification before marking a delivery Delivered.'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    new.delivery_status := case new.status::text
      when 'awaiting_volunteer' then 'Pending'
      when 'claimed' then 'Pending'
      when 'picked_up' then 'Picked Up'
      when 'cancelled' then 'Cancelled'
      else old.delivery_status
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_delivery_tasks_enforce_update on public.delivery_tasks;
create trigger trg_delivery_tasks_enforce_update
  before update on public.delivery_tasks
  for each row execute function public.enforce_delivery_task_update();

create or replace function public.submit_rider_handover_proof(
  p_delivery_id uuid,
  p_photo_path text,
  p_delivery_notes text default null
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
  clean_path text := trim(coalesce(p_photo_path, ''));
  clean_notes text := nullif(trim(coalesce(p_delivery_notes, '')), '');
  expected_prefix text;
  rider_name text;
  ngo_org text;
  listing_title text;
  servings_count integer;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.volunteer_id is distinct from caller_id then
    raise exception 'Only the assigned Riding Saviour can submit handover proof.'
      using errcode = '42501';
  end if;

  if task_row.delivery_status <> 'Picked Up' and task_row.status::text <> 'picked_up' then
    raise exception 'Food must be in Picked Up status before submitting handover proof.'
      using errcode = '22023';
  end if;

  expected_prefix := p_delivery_id::text || '/rider/';
  if clean_path = '' or left(clean_path, length(expected_prefix)) <> expected_prefix then
    raise exception 'Invalid handover photograph path.' using errcode = '22023';
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    delivery_status = 'Delivered',
    status = 'delivered'::public.delivery_status,
    image_comparison_status = 'Pending',
    rider_photo_path = clean_path,
    rider_verified_at = now(),
    delivered_at = coalesce(delivered_at, now()),
    delivery_notes = coalesce(clean_notes, delivery_notes)
  where id = p_delivery_id
  returning * into updated_row;

  update public.food_listings
  set status = 'completed'::public.listing_status
  where id = task_row.listing_id;

  update public.food_requests
  set status = 'completed'::public.request_status
  where id = task_row.request_id;

  select full_name into rider_name from public.profiles where id = caller_id;
  select organization_name into ngo_org from public.profiles where id = task_row.ngo_id;
  select title, servings_estimate into listing_title, servings_count
  from public.food_listings where id = task_row.listing_id;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    notes,
    metadata
  ) values (
    p_delivery_id,
    caller_id,
    'rider_photo_submitted',
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    clean_notes,
    jsonb_build_object(
      'photo_path', clean_path,
      'batch_id', task_row.listing_id,
      'provider_id', task_row.provider_id,
      'ngo_id', task_row.ngo_id,
      'volunteer_id', caller_id
    )
  );

  insert into public.notifications (
    recipient_id,
    delivery_id,
    type,
    title,
    message
  ) values (
    task_row.ngo_id,
    p_delivery_id,
    'rider_handover_proof_submitted',
    'Delivery Handover Proof Submitted',
    format(
      '%s submitted handover photo proof for %s (%s). Please capture and submit your received-food photograph to verify.',
      coalesce(rider_name, 'Riding Saviour'),
      coalesce(listing_title, 'Food Batch'),
      updated_row.delivery_code
    )
  );

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'delivery_handover_proof_submitted',
    'delivery_task',
    p_delivery_id,
    format(
      '%s submitted handover photo for %s (%s meals) to %s. Delivery Status: Delivered | Image Comparison: Pending.',
      coalesce(rider_name, 'Riding Saviour'),
      coalesce(updated_row.delivery_code, p_delivery_id::text),
      coalesce(servings_count, 0),
      coalesce(ngo_org, 'NGO')
    )
  );

  return updated_row;
end;
$$;

create or replace function public.submit_ngo_received_proof(
  p_delivery_id uuid,
  p_photo_path text
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
  clean_path text := trim(coalesce(p_photo_path, ''));
  expected_prefix text;
  ngo_org text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.ngo_id is distinct from caller_id then
    raise exception 'Only the assigned NGO can confirm received food with a photograph.'
      using errcode = '42501';
  end if;

  if task_row.delivery_status <> 'Delivered' or task_row.rider_photo_path is null then
    raise exception 'Riding Saviour handover proof must be submitted before NGO confirmation.'
      using errcode = '22023';
  end if;

  if task_row.ngo_photo_path is not null
     and task_row.image_comparison_status in ('Matched', 'Review Required', 'Manually Approved', 'Rejected') then
    raise exception 'Received food proof has already been submitted and processed for this delivery.'
      using errcode = '22023';
  end if;

  expected_prefix := p_delivery_id::text || '/ngo/';
  if clean_path = '' or left(clean_path, length(expected_prefix)) <> expected_prefix then
    raise exception 'Invalid NGO received-food photograph path.' using errcode = '22023';
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    delivery_status = 'Delivered',
    status = 'delivered'::public.delivery_status,
    image_comparison_status = 'Processing',
    ngo_photo_path = clean_path,
    ngo_verified_at = now(),
    ngo_verified_by = caller_id
  where id = p_delivery_id
  returning * into updated_row;

  select organization_name into ngo_org from public.profiles where id = caller_id;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    metadata
  ) values (
    p_delivery_id,
    caller_id,
    'ngo_photo_submitted',
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    jsonb_build_object(
      'photo_path', clean_path,
      'batch_id', task_row.listing_id,
      'ngo_id', caller_id
    )
  );

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'ngo_received_proof_submitted',
    'delivery_task',
    p_delivery_id,
    format(
      '%s submitted received-food photo for %s. Image Comparison: Processing.',
      coalesce(ngo_org, 'NGO'),
      coalesce(updated_row.delivery_code, p_delivery_id::text)
    )
  );

  return updated_row;
end;
$$;

drop function if exists public.complete_delivery_image_comparison(uuid, numeric, boolean, jsonb);

create or replace function public.complete_delivery_image_comparison(
  p_delivery_id uuid,
  p_similarity_score numeric,
  p_passed boolean,
  p_details jsonb default '{}'::jsonb,
  p_outcome text default null
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
  next_comp_status text;
  next_del_status text;
  next_enum_status text;
  admin_rec record;
  listing_title text;
  resolved_outcome text;
begin
  if auth.role() <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Image comparison results can only be recorded by the backend verification service.'
      using errcode = '42501';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.rider_photo_path is null or task_row.ngo_photo_path is null then
    raise exception 'Both Riding Saviour and NGO photographs are required before comparison.'
      using errcode = '22023';
  end if;

  if task_row.image_comparison_status in ('Matched', 'Review Required', 'Manually Approved', 'Rejected') then
    return task_row;
  end if;

  resolved_outcome := coalesce(
    nullif(trim(p_outcome), ''),
    case when p_passed then 'Matched' else 'Review Required' end
  );

  if resolved_outcome not in ('Matched', 'Review Required', 'Not Matched', 'Comparison Failed') then
    resolved_outcome := case when p_passed then 'Matched' else 'Review Required' end;
  end if;

  if resolved_outcome = 'Matched' then
    next_comp_status := 'Matched';
    next_del_status := 'Verified';
    next_enum_status := 'verified';
  elsif resolved_outcome = 'Not Matched' then
    next_comp_status := 'Not Matched';
    next_del_status := 'Delivered';
    next_enum_status := 'delivered';
  elsif resolved_outcome = 'Comparison Failed' then
    next_comp_status := 'Comparison Failed';
    next_del_status := 'Delivered';
    next_enum_status := 'delivered';
  else
    next_comp_status := 'Review Required';
    next_del_status := 'Delivered';
    next_enum_status := 'delivered';
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    image_comparison_status = next_comp_status,
    delivery_status = next_del_status,
    status = next_enum_status::public.delivery_status,
    similarity_score = round(p_similarity_score, 2),
    comparison_details = coalesce(p_details, '{}'::jsonb),
    comparison_completed_at = now()
  where id = p_delivery_id
  returning * into updated_row;

  select title into listing_title from public.food_listings where id = task_row.listing_id;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    similarity_score,
    metadata
  ) values (
    p_delivery_id,
    null,
    case next_comp_status
      when 'Matched' then 'comparison_matched'
      when 'Not Matched' then 'comparison_not_matched'
      when 'Comparison Failed' then 'comparison_failed'
      else 'comparison_review_required'
    end,
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    updated_row.similarity_score,
    coalesce(p_details, '{}'::jsonb)
  );

  if next_comp_status = 'Matched' then
    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values
      (
        task_row.provider_id,
        p_delivery_id,
        'delivery_verified',
        'Delivery Verified',
        format('Delivery %s (%s) passed two-stage photo verification (%s%% match).',
          updated_row.delivery_code, coalesce(listing_title, 'Food Batch'), round(p_similarity_score))
      ),
      (
        task_row.ngo_id,
        p_delivery_id,
        'delivery_verified',
        'Delivery Verified',
        format('Delivery %s (%s) passed two-stage photo verification (%s%% match).',
          updated_row.delivery_code, coalesce(listing_title, 'Food Batch'), round(p_similarity_score))
      );

    if task_row.volunteer_id is not null then
      insert into public.notifications (recipient_id, delivery_id, type, title, message)
      values (
        task_row.volunteer_id,
        p_delivery_id,
        'delivery_verified',
        'Delivery Verified',
        format('Delivery %s (%s) passed two-stage photo verification (%s%% match).',
          updated_row.delivery_code, coalesce(listing_title, 'Food Batch'), round(p_similarity_score))
      );
    end if;
  elsif next_comp_status = 'Not Matched' then
    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values (
      task_row.ngo_id,
      p_delivery_id,
      'verification_not_matched',
      'Verification Failed: Photos Did Not Match',
      format('Delivery %s (%s) scored %s%% similarity and did not match. Please capture a clearer received-food photo to retry.',
        updated_row.delivery_code, coalesce(listing_title, 'Food Batch'), round(p_similarity_score))
    );
  elsif next_comp_status = 'Review Required' then
    for admin_rec in select id from public.profiles where role = 'admin' loop
      insert into public.notifications (recipient_id, delivery_id, type, title, message)
      values (
        admin_rec.id,
        p_delivery_id,
        'verification_review_required',
        'Manual Verification Review Required',
        format('Delivery %s (%s) scored %s%% similarity and requires Admin inspection.',
          updated_row.delivery_code, coalesce(listing_title, 'Food Batch'), round(p_similarity_score))
      );
    end loop;
  end if;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    null,
    case next_comp_status
      when 'Matched' then 'delivery_image_matched'
      when 'Not Matched' then 'delivery_image_not_matched'
      when 'Comparison Failed' then 'delivery_image_comparison_failed'
      else 'delivery_image_review_required'
    end,
    'delivery_task',
    p_delivery_id,
    format(
      'Backend comparison for %s scored %s%%. Image Comparison: %s | Delivery Status: %s.',
      coalesce(updated_row.delivery_code, p_delivery_id::text),
      round(p_similarity_score, 1),
      next_comp_status,
      next_del_status
    )
  );

  return updated_row;
end;
$$;

create or replace function public.mark_delivery_comparison_failed(
  p_delivery_id uuid,
  p_reason text default null
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.ngo_id is distinct from caller_id and not public.is_admin() then
    raise exception 'Only the assigned NGO or an Admin can mark comparison failed.'
      using errcode = '42501';
  end if;

  if task_row.image_comparison_status in ('Matched', 'Review Required', 'Manually Approved', 'Rejected') then
    return task_row;
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    image_comparison_status = 'Comparison Failed',
    delivery_status = 'Delivered',
    status = 'delivered'::public.delivery_status
  where id = p_delivery_id
  returning * into updated_row;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    notes
  ) values (
    p_delivery_id,
    caller_id,
    'comparison_failed',
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    nullif(trim(coalesce(p_reason, '')), '')
  );

  return updated_row;
end;
$$;

create or replace function public.admin_review_delivery_verification(
  p_delivery_id uuid,
  p_decision text,
  p_notes text default null
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
  clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
  next_del_status text;
  next_enum_status text;
  listing_title text;
begin
  if caller_id is null or not public.is_admin() then
    raise exception 'Only authorized administrators can review delivery verification.'
      using errcode = '42501';
  end if;

  if p_decision not in ('Manually Approved', 'Rejected') then
    raise exception 'Invalid admin verification decision.' using errcode = '22023';
  end if;

  if p_decision = 'Rejected' and clean_notes is null then
    raise exception 'Please provide review notes when rejecting photo verification.'
      using errcode = '22023';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.rider_photo_path is null or task_row.ngo_photo_path is null then
    raise exception 'Both Riding Saviour and NGO photographs must be submitted before Admin review.'
      using errcode = '22023';
  end if;

  if p_decision = 'Manually Approved' then
    next_del_status := 'Verified';
    next_enum_status := 'verified';
  else
    next_del_status := 'Delivered';
    next_enum_status := 'delivered';
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    image_comparison_status = p_decision,
    delivery_status = next_del_status,
    status = next_enum_status::public.delivery_status,
    admin_reviewed_by = caller_id,
    admin_reviewed_at = now(),
    admin_review_notes = clean_notes
  where id = p_delivery_id
  returning * into updated_row;

  select title into listing_title from public.food_listings where id = task_row.listing_id;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    similarity_score,
    notes
  ) values (
    p_delivery_id,
    caller_id,
    case when p_decision = 'Manually Approved' then 'admin_manually_approved' else 'admin_rejected' end,
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    updated_row.similarity_score,
    clean_notes
  );

  insert into public.notifications (recipient_id, delivery_id, type, title, message)
  values
    (
      task_row.provider_id,
      p_delivery_id,
      case when p_decision = 'Manually Approved' then 'delivery_verified' else 'verification_rejected' end,
      case when p_decision = 'Manually Approved' then 'Delivery Manually Verified' else 'Photo Verification Rejected' end,
      format('Admin %s photo verification for %s (%s).%s',
        case when p_decision = 'Manually Approved' then 'approved' else 'rejected' end,
        updated_row.delivery_code,
        coalesce(listing_title, 'Food Batch'),
        case when clean_notes is not null then ' Notes: ' || clean_notes else '' end
      )
    ),
    (
      task_row.ngo_id,
      p_delivery_id,
      case when p_decision = 'Manually Approved' then 'delivery_verified' else 'verification_rejected' end,
      case when p_decision = 'Manually Approved' then 'Delivery Manually Verified' else 'Photo Verification Rejected' end,
      format('Admin %s photo verification for %s (%s).%s',
        case when p_decision = 'Manually Approved' then 'approved' else 'rejected' end,
        updated_row.delivery_code,
        coalesce(listing_title, 'Food Batch'),
        case when clean_notes is not null then ' Notes: ' || clean_notes else '' end
      )
    );

  if task_row.volunteer_id is not null then
    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values (
      task_row.volunteer_id,
      p_delivery_id,
      case when p_decision = 'Manually Approved' then 'delivery_verified' else 'verification_rejected' end,
      case when p_decision = 'Manually Approved' then 'Delivery Manually Verified' else 'Photo Verification Rejected' end,
      format('Admin %s photo verification for %s (%s).%s',
        case when p_decision = 'Manually Approved' then 'approved' else 'rejected' end,
        updated_row.delivery_code,
        coalesce(listing_title, 'Food Batch'),
        case when clean_notes is not null then ' Notes: ' || clean_notes else '' end
      )
    );
  end if;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    case when p_decision = 'Manually Approved' then 'admin_delivery_approved' else 'admin_delivery_rejected' end,
    'delivery_task',
    p_delivery_id,
    format(
      'Admin marked %s Image Comparison as %s (Delivery Status: %s).%s',
      coalesce(updated_row.delivery_code, p_delivery_id::text),
      p_decision,
      next_del_status,
      case when clean_notes is not null then ' Notes: ' || clean_notes else '' end
    )
  );

  return updated_row;
end;
$$;

create or replace function public.update_similarity_threshold(p_threshold numeric)
returns public.verification_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_settings public.verification_settings;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can update the similarity threshold.'
      using errcode = '42501';
  end if;

  if p_threshold is null or p_threshold < 10 or p_threshold > 99 then
    raise exception 'Similarity threshold must be between 10 and 99.'
      using errcode = '22023';
  end if;

  update public.verification_settings
  set
    similarity_threshold = round(p_threshold, 2),
    updated_by = auth.uid(),
    updated_at = now()
  where id = 1
  returning * into updated_settings;

  return updated_settings;
end;
$$;

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.notifications
  set is_read = true
  where id = p_notification_id
    and recipient_id = auth.uid();
end;
$$;

grant select on public.verification_settings to authenticated;
grant all on public.verification_settings to service_role;

grant select on public.delivery_verification_events to authenticated;
grant all on public.delivery_verification_events to service_role;

grant select, update on public.notifications to authenticated;
grant all on public.notifications to service_role;

grant execute on function public.submit_rider_handover_proof(uuid, text, text) to authenticated;
grant execute on function public.submit_ngo_received_proof(uuid, text) to authenticated;
grant execute on function public.complete_delivery_image_comparison(uuid, numeric, boolean, jsonb, text) to service_role;
grant execute on function public.mark_delivery_comparison_failed(uuid, text) to authenticated;
grant execute on function public.admin_review_delivery_verification(uuid, text, text) to authenticated;
grant execute on function public.update_similarity_threshold(numeric) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

-- NGO Self-Pickup single-side camera verification trigger & RPCs
create or replace function public.enforce_food_request_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.delivery_preference = 'self_pickup'
     and new.status = 'approved'
     and new.pickup_status is null then
    new.pickup_status := 'pending_pickup';
  end if;

  if current_setting('app.trusted_request_op', true) = 'true'
     or auth.role() = 'service_role'
     or current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if new.ngo_pickup_image_url is distinct from old.ngo_pickup_image_url
     or new.image_verification_status is distinct from old.image_verification_status
     or new.verified_at is distinct from old.verified_at
     or new.verification_result is distinct from old.verification_result
     or new.admin_reviewed_by is distinct from old.admin_reviewed_by
     or new.admin_reviewed_at is distinct from old.admin_reviewed_at
     or new.admin_review_notes is distinct from old.admin_review_notes then
    raise exception 'Self-pickup verification fields can only be modified by the trusted backend verification service.'
      using errcode = '42501';
  end if;

  if new.delivery_preference = 'self_pickup'
     and (new.pickup_status = 'completed' or new.status = 'completed')
     and coalesce(old.image_verification_status, 'pending') not in ('verified', 'manually_approved') then
    raise exception 'NGO camera verification is required before completing a Self-Pickup.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_food_requests_enforce_update on public.food_requests;
create trigger trg_food_requests_enforce_update
  before update on public.food_requests
  for each row execute function public.enforce_food_request_update();

create or replace function public.submit_self_pickup_verification_proof(
  p_request_id uuid,
  p_photo_path text
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  req_row public.food_requests;
  updated_row public.food_requests;
  clean_path text := trim(coalesce(p_photo_path, ''));
  expected_prefix text;
  ngo_org text;
  is_ngo_profile boolean;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.profiles p
    where p.id = caller_id
      and p.role = 'ngo'
  ) into is_ngo_profile;

  if not is_ngo_profile then
    raise exception 'Only authenticated NGO accounts can submit Self-Pickup verification.'
      using errcode = '42501';
  end if;

  select * into req_row
  from public.food_requests
  where id = p_request_id
  for update;

  if req_row.id is null then
    raise exception 'Food request not found.' using errcode = 'P0002';
  end if;

  if req_row.ngo_id is distinct from caller_id then
    raise exception 'Only the assigned NGO can submit Self-Pickup verification evidence.'
      using errcode = '42501';
  end if;

  if req_row.delivery_preference <> 'self_pickup' then
    raise exception 'This verification flow is only for NGO Self-Pickup requests.'
      using errcode = '22023';
  end if;

  if req_row.status <> 'approved' or coalesce(req_row.pickup_status, 'pending_pickup') <> 'pending_pickup' then
    raise exception 'Self-Pickup must be approved and pending pickup before verification.'
      using errcode = '22023';
  end if;

  if req_row.image_verification_status in ('verified', 'manually_approved')
     or req_row.pickup_status = 'completed' then
    raise exception 'Self-Pickup has already been verified and completed.'
      using errcode = '22023';
  end if;

  expected_prefix := 'self-pickup/' || p_request_id::text || '/ngo/';
  if clean_path = '' or left(clean_path, length(expected_prefix)) <> expected_prefix then
    raise exception 'Invalid Self-Pickup verification photograph path.' using errcode = '22023';
  end if;

  perform set_config('app.trusted_request_op', 'true', true);

  update public.food_requests
  set
    ngo_pickup_image_url = clean_path,
    image_verification_status = 'processing',
    pickup_status = 'pending_pickup'
  where id = p_request_id
  returning * into updated_row;

  select organization_name into ngo_org from public.profiles where id = caller_id;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'self_pickup_photo_submitted',
    'food_request',
    p_request_id,
    format(
      '%s submitted live camera photo for Self-Pickup request %s. Verification: processing.',
      coalesce(ngo_org, 'NGO'),
      p_request_id::text
    )
  );

  return updated_row;
end;
$$;

create or replace function public.complete_self_pickup_verification(
  p_request_id uuid,
  p_image_verification_status text,
  p_verification_result jsonb default '{}'::jsonb
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  req_row public.food_requests;
  updated_row public.food_requests;
  listing_row public.food_listings;
  clean_status text := lower(trim(coalesce(p_image_verification_status, '')));
  next_pickup_status text;
  next_request_status public.request_status;
  admin_rec record;
begin
  if auth.role() <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Self-Pickup verification results can only be recorded by the backend verification service.'
      using errcode = '42501';
  end if;

  select * into req_row
  from public.food_requests
  where id = p_request_id
  for update;

  if req_row.id is null then
    raise exception 'Food request not found.' using errcode = 'P0002';
  end if;

  if req_row.delivery_preference <> 'self_pickup' then
    raise exception 'Target request is not a Self-Pickup request.' using errcode = '22023';
  end if;

  if req_row.image_verification_status in ('verified', 'manually_approved')
     and req_row.pickup_status = 'completed' then
    return req_row;
  end if;

  if clean_status not in ('verified', 'failed', 'review_required') then
    raise exception 'Invalid verification status: %', clean_status using errcode = '22023';
  end if;

  if clean_status = 'verified' then
    next_pickup_status := 'completed';
    next_request_status := 'completed'::public.request_status;
  else
    next_pickup_status := 'pending_pickup';
    next_request_status := 'approved'::public.request_status;
  end if;

  perform set_config('app.trusted_request_op', 'true', true);

  update public.food_requests
  set
    image_verification_status = clean_status,
    pickup_status = next_pickup_status,
    status = next_request_status,
    verified_at = case when clean_status = 'verified' then now() else verified_at end,
    verification_result = coalesce(p_verification_result, '{}'::jsonb)
  where id = p_request_id
  returning * into updated_row;

  select * into listing_row from public.food_listings where id = req_row.listing_id;

  if clean_status = 'verified' then
    update public.food_listings
    set status = 'completed'::public.listing_status
    where id = req_row.listing_id;

    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values
      (
        listing_row.provider_id,
        null,
        'self_pickup_verified',
        'Self-Pickup Completed',
        format('NGO verified food collection for "%s" via live camera. Pickup is now completed.', coalesce(listing_row.title, 'Food Batch'))
      ),
      (
        req_row.ngo_id,
        null,
        'self_pickup_verified',
        'Food Collection Verified',
        format('Your Self-Pickup for "%s" passed camera verification and is now completed.', coalesce(listing_row.title, 'Food Batch'))
      );
  elsif clean_status = 'review_required' then
    for admin_rec in select id from public.profiles where role = 'admin' loop
      insert into public.notifications (recipient_id, delivery_id, type, title, message)
      values (
        admin_rec.id,
        null,
        'self_pickup_review_required',
        'Self-Pickup Verification Review Required',
        format('Self-Pickup for "%s" requires Admin review.', coalesce(listing_row.title, 'Food Batch'))
      );
    end loop;
  else
    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values (
      req_row.ngo_id,
      null,
      'self_pickup_failed',
      'Self-Pickup Verification Failed',
      format('Camera verification for "%s" did not pass. Please retake and submit a clearer photo.', coalesce(listing_row.title, 'Food Batch'))
    );
  end if;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    null,
    'self_pickup_verification_' || clean_status,
    'food_request',
    p_request_id,
    format(
      'Self-Pickup verification for "%s" finished with status: %s (pickup_status: %s).',
      coalesce(listing_row.title, 'Food Batch'),
      clean_status,
      next_pickup_status
    )
  );

  return updated_row;
end;
$$;

create or replace function public.mark_self_pickup_verification_failed(
  p_request_id uuid,
  p_reason text default null
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  req_row public.food_requests;
  updated_row public.food_requests;
  clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into req_row
  from public.food_requests
  where id = p_request_id
  for update;

  if req_row.id is null then
    raise exception 'Food request not found.' using errcode = 'P0002';
  end if;

  if not public.is_admin() and req_row.ngo_id is distinct from caller_id then
    raise exception 'Only the assigned NGO or an Admin can update verification status.'
      using errcode = '42501';
  end if;

  if req_row.image_verification_status in ('verified', 'manually_approved') then
    return req_row;
  end if;

  perform set_config('app.trusted_request_op', 'true', true);

  update public.food_requests
  set
    image_verification_status = 'failed',
    pickup_status = 'pending_pickup',
    verification_result = jsonb_build_object(
      'error', coalesce(clean_reason, 'Verification service error. Please retake and retry.')
    )
  where id = p_request_id
  returning * into updated_row;

  return updated_row;
end;
$$;

create or replace function public.admin_review_self_pickup_verification(
  p_request_id uuid,
  p_decision text,
  p_notes text default null
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  req_row public.food_requests;
  updated_row public.food_requests;
  listing_row public.food_listings;
  clean_decision text := lower(trim(coalesce(p_decision, '')));
  clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if caller_id is null or not public.is_admin() then
    raise exception 'Only authorized administrators can review Self-Pickup verifications.'
      using errcode = '42501';
  end if;

  if clean_decision not in ('manually_approved', 'rejected') then
    raise exception 'Decision must be manually_approved or rejected.' using errcode = '22023';
  end if;

  if clean_decision = 'rejected' and clean_notes is null then
    raise exception 'Please provide review notes when rejecting Self-Pickup verification.'
      using errcode = '22023';
  end if;

  select * into req_row
  from public.food_requests
  where id = p_request_id
  for update;

  if req_row.id is null then
    raise exception 'Food request not found.' using errcode = 'P0002';
  end if;

  perform set_config('app.trusted_request_op', 'true', true);

  update public.food_requests
  set
    image_verification_status = clean_decision,
    pickup_status = case when clean_decision = 'manually_approved' then 'completed' else 'pending_pickup' end,
    status = case when clean_decision = 'manually_approved' then 'completed'::public.request_status else 'approved'::public.request_status end,
    verified_at = case when clean_decision = 'manually_approved' then now() else verified_at end,
    admin_reviewed_by = caller_id,
    admin_reviewed_at = now(),
    admin_review_notes = clean_notes
  where id = p_request_id
  returning * into updated_row;

  select * into listing_row from public.food_listings where id = req_row.listing_id;

  if clean_decision = 'manually_approved' then
    update public.food_listings
    set status = 'completed'::public.listing_status
    where id = req_row.listing_id;
  end if;

  insert into public.notifications (recipient_id, delivery_id, type, title, message)
  values
    (
      req_row.ngo_id,
      null,
      'self_pickup_admin_review',
      case when clean_decision = 'manually_approved' then 'Self-Pickup Approved by Admin' else 'Self-Pickup Verification Rejected' end,
      case when clean_decision = 'manually_approved'
        then format('Admin approved Self-Pickup verification for "%s".', coalesce(listing_row.title, 'Food Batch'))
        else format('Admin rejected Self-Pickup photo for "%s": %s. Please retake and resubmit.', coalesce(listing_row.title, 'Food Batch'), clean_notes)
      end
    );

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'admin_self_pickup_' || clean_decision,
    'food_request',
    p_request_id,
    format('Admin %s Self-Pickup verification for "%s".', clean_decision, coalesce(listing_row.title, 'Food Batch'))
  );

  return updated_row;
end;
$$;

grant execute on function public.submit_self_pickup_verification_proof(uuid, text) to authenticated;
grant execute on function public.complete_self_pickup_verification(uuid, text, jsonb) to service_role;
grant execute on function public.mark_self_pickup_verification_failed(uuid, text) to authenticated;
grant execute on function public.admin_review_self_pickup_verification(uuid, text, text) to authenticated;

alter table public.verification_settings enable row level security;
alter table public.delivery_verification_events enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Authenticated users can read verification settings" on public.verification_settings;
create policy "Authenticated users can read verification settings"
  on public.verification_settings for select
  to authenticated
  using (true);

drop policy if exists "Participants and admins can read delivery verification events" on public.delivery_verification_events;
create policy "Participants and admins can read delivery verification events"
  on public.delivery_verification_events for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.delivery_tasks d
      where d.id = delivery_id
        and auth.uid() in (d.provider_id, d.ngo_id, d.volunteer_id)
    )
  );

drop policy if exists "Users can read own notifications" on public.notifications;
create policy "Users can read own notifications"
  on public.notifications for select
  to authenticated
  using (recipient_id = auth.uid() or public.is_admin());

drop policy if exists "Users can mark own notifications read" on public.notifications;
create policy "Users can mark own notifications read"
  on public.notifications for update
  to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- =============================================================================
-- SUPABASE STORAGE: FOOD IMAGES & PRIVATE DELIVERY VERIFICATION BUCKETS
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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'delivery-verification',
  'delivery-verification',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create or replace function public.can_access_delivery_verification_object(
  object_name text,
  operation text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parts text[] := string_to_array(coalesce(object_name, ''), '/');
  target_delivery_id uuid;
  target_request_id uuid;
  stage text;
  file_name text;
  task_row public.delivery_tasks;
  req_row public.food_requests;
  listing_provider_id uuid;
  is_ngo_profile boolean;
begin
  if auth.uid() is null then
    return false;
  end if;

  if array_length(parts, 1) >= 4 and parts[1] = 'self-pickup' then
    begin
      target_request_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    stage := parts[3];
    file_name := parts[4];

    select * into req_row
    from public.food_requests
    where id = target_request_id;

    if req_row.id is null or req_row.delivery_preference <> 'self_pickup' then
      return false;
    end if;

    select provider_id into listing_provider_id
    from public.food_listings
    where id = req_row.listing_id;

    select exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'ngo'
    ) into is_ngo_profile;

    if operation = 'select' then
      return public.is_admin()
        or (is_ngo_profile and auth.uid() = req_row.ngo_id)
        or auth.uid() = listing_provider_id;
    end if;

    if operation in ('insert', 'update') then
      return stage = 'ngo'
        and file_name ~ '^collection\.(jpg|jpeg|png|webp)$'
        and is_ngo_profile
        and auth.uid() = req_row.ngo_id
        and req_row.status = 'approved'
        and coalesce(req_row.pickup_status, 'pending_pickup') = 'pending_pickup'
        and coalesce(req_row.image_verification_status, 'pending') in (
          'pending',
          'processing',
          'failed',
          'review_required',
          'rejected'
        );
    end if;

    if operation = 'delete' then
      return public.is_admin();
    end if;

    return false;
  end if;

  if array_length(parts, 1) < 3 then
    return false;
  end if;

  begin
    target_delivery_id := parts[1]::uuid;
  exception when others then
    return false;
  end;

  stage := parts[2];
  file_name := parts[3];

  select * into task_row
  from public.delivery_tasks
  where id = target_delivery_id;

  if task_row.id is null then
    return false;
  end if;

  if operation = 'select' then
    return public.is_admin()
      or auth.uid() = task_row.volunteer_id
      or auth.uid() = task_row.ngo_id;
  end if;

  if operation in ('insert', 'update') then
    if stage = 'rider' and file_name ~ '^handover\.(jpg|jpeg|png|webp)$' then
      return auth.uid() = task_row.volunteer_id
        and task_row.delivery_status in ('Picked Up', 'Delivered')
        and task_row.rider_photo_path is null;
    end if;

    if stage = 'ngo' and file_name ~ '^received\.(jpg|jpeg|png|webp)$' then
      return auth.uid() = task_row.ngo_id
        and task_row.delivery_status = 'Delivered'
        and task_row.rider_photo_path is not null
        and (
          task_row.ngo_photo_path is null
          or task_row.image_comparison_status in ('Not Matched', 'Comparison Failed')
        );
    end if;

    return false;
  end if;

  if operation = 'delete' then
    return public.is_admin();
  end if;

  return false;
end;
$$;

grant execute on function public.can_access_delivery_verification_object(text, text) to authenticated;

drop policy if exists "Authorized parties can view delivery verification images" on storage.objects;
create policy "Authorized parties can view delivery verification images"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'select')
  );

drop policy if exists "Assigned rider or NGO can upload delivery verification images" on storage.objects;
create policy "Assigned rider or NGO can upload delivery verification images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'insert')
  );

drop policy if exists "Assigned rider or NGO can replace pending delivery verification images" on storage.objects;
create policy "Assigned rider or NGO can replace pending delivery verification images"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'update')
  )
  with check (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'update')
  );

drop policy if exists "Admins can delete delivery verification images" on storage.objects;
create policy "Admins can delete delivery verification images"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'delete')
  );

-- Enable Realtime on delivery_tasks and notifications
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'delivery_tasks'
    ) then
      alter publication supabase_realtime add table public.delivery_tasks;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'food_requests'
    ) then
      alter publication supabase_realtime add table public.food_requests;
    end if;
  end if;
end $$;

-- =============================================================================
-- FOOD RESCUE JOURNEY, RANKING & COMMUNITY RECOGNITION
-- (Synchronized with supabase/migrations/20261213_food_rescue_journey_and_recognition.sql)
-- =============================================================================

alter table public.profiles
  add column if not exists leaderboard_visible boolean not null default true;

alter table public.food_listings
  add column if not exists completed_at timestamptz;

create index if not exists idx_food_listings_completed_at
  on public.food_listings(completed_at)
  where completed_at is not null;

-- Backfill completed_at ONLY from genuine verified delivery/self-pickup events.
-- Legacy rows without a verified completion event remain NULL and are excluded
-- from calendar-month rankings so they never distort monthly leaderboards.
drop trigger if exists trg_food_listings_completed_at on public.food_listings;
update public.food_listings fl
set completed_at = src.verified_ts
from (
  select
    l.id as listing_id,
    coalesce(
      (
        select max(coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at))
        from public.delivery_tasks d
        where d.listing_id = l.id
          and d.delivery_status = 'Verified'
          and d.image_comparison_status in ('Matched', 'Manually Approved')
      ),
      (
        select max(coalesce(r.verified_at, r.admin_reviewed_at))
        from public.food_requests r
        where r.listing_id = l.id
          and r.delivery_preference = 'self_pickup'
          and r.pickup_status = 'completed'
          and r.image_verification_status in ('verified', 'manually_approved')
      )
    ) as verified_ts
  from public.food_listings l
  where l.status = 'completed'
    and l.completed_at is null
) src
where fl.id = src.listing_id
  and src.verified_ts is not null;

-- Lock food_listings.completed_at against any ordinary user INSERT/UPDATE.
-- Only Admins or trusted internal verification triggers (app.trusted_journey_op = 'true'
-- inside a nested trigger) may write completed_at. Never inferred from status = 'completed'.
create or replace function public.enforce_food_listing_completed_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_trusted_trigger boolean :=
    current_setting('app.trusted_journey_op', true) = 'true'
    and pg_trigger_depth() > 1;
begin
  if tg_op = 'INSERT' then
    if not public.is_admin() and not is_trusted_trigger then
      new.completed_at := null;
    end if;
    return new;
  end if;

  if new.completed_at is distinct from old.completed_at then
    if not public.is_admin() and not is_trusted_trigger then
      new.completed_at := old.completed_at;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_food_listings_completed_at on public.food_listings;
create trigger trg_food_listings_completed_at
  before insert or update on public.food_listings
  for each row execute function public.enforce_food_listing_completed_at();

create or replace function public.sync_listing_completed_at_on_delivery_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  verified_ts timestamptz;
begin
  if new.delivery_status = 'Verified'
     and new.image_comparison_status in ('Matched', 'Manually Approved') then
    verified_ts := coalesce(new.ngo_verified_at, new.comparison_completed_at, new.admin_reviewed_at);
    if verified_ts is not null then
      perform set_config('app.trusted_journey_op', 'true', true);
      update public.food_listings
      set completed_at = coalesce(completed_at, verified_ts)
      where id = new.listing_id;
      perform set_config('app.trusted_journey_op', '', true);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_listing_completed_at_delivery on public.delivery_tasks;
create trigger trg_sync_listing_completed_at_delivery
  after insert or update of delivery_status, image_comparison_status on public.delivery_tasks
  for each row execute function public.sync_listing_completed_at_on_delivery_verified();

create or replace function public.sync_listing_completed_at_on_self_pickup_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  verified_ts timestamptz;
begin
  if new.delivery_preference = 'self_pickup'
     and new.pickup_status = 'completed'
     and new.image_verification_status in ('verified', 'manually_approved') then
    verified_ts := coalesce(new.verified_at, new.admin_reviewed_at);
    if verified_ts is not null then
      perform set_config('app.trusted_journey_op', 'true', true);
      update public.food_listings
      set completed_at = coalesce(completed_at, verified_ts)
      where id = new.listing_id;
      perform set_config('app.trusted_journey_op', '', true);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_listing_completed_at_self_pickup on public.food_requests;
create trigger trg_sync_listing_completed_at_self_pickup
  after insert or update of pickup_status, image_verification_status on public.food_requests
  for each row execute function public.sync_listing_completed_at_on_self_pickup_verified();

create table if not exists public.ranking_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('provider', 'volunteer')),
  entity_type text not null check (entity_type in ('food_listing', 'delivery_task', 'provider_day')),
  entity_id uuid not null,
  flag_type text not null check (flag_type in ('over_listing_cap', 'over_daily_cap', 'manual_review')),
  flag_date date,
  raw_value integer not null default 0,
  capped_value integer not null default 0,
  reason text not null,
  status text not null default 'open'
    check (status in ('open', 'approved_full_credit', 'kept_capped', 'excluded')),
  admin_notes text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_ranking_flags_unique_entity
  on public.ranking_flags(entity_type, entity_id, flag_type)
  where flag_type <> 'over_daily_cap';

create unique index if not exists idx_ranking_flags_unique_daily
  on public.ranking_flags(user_id, flag_type, flag_date)
  where flag_type = 'over_daily_cap';

create index if not exists idx_ranking_flags_status on public.ranking_flags(status);
create index if not exists idx_ranking_flags_user on public.ranking_flags(user_id);

create table if not exists public.ranking_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('provider', 'volunteer')),
  delta_value integer not null,
  reason text not null,
  admin_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ranking_adjustments_user on public.ranking_adjustments(user_id);

create sequence if not exists public.certificate_code_seq start with 1001 increment by 1;

create table if not exists public.appreciation_certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_code text not null unique,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  recipient_role text not null default 'volunteer' check (recipient_role in ('volunteer', 'provider')),
  volunteer_id uuid references public.profiles(id) on delete cascade,
  delivery_id uuid references public.delivery_tasks(id) on delete cascade,
  request_id uuid references public.food_requests(id) on delete cascade,
  title text not null,
  message text,
  issued_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'revoked')),
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  check (delivery_id is not null or request_id is not null)
);

create index if not exists idx_certificates_volunteer on public.appreciation_certificates(volunteer_id);
create index if not exists idx_certificates_recipient on public.appreciation_certificates(recipient_id);
create index if not exists idx_certificates_code on public.appreciation_certificates(certificate_code);
create unique index if not exists idx_certificates_unique_delivery_role
  on public.appreciation_certificates(ngo_id, delivery_id, recipient_role)
  where delivery_id is not null;
create unique index if not exists idx_certificates_unique_request_role
  on public.appreciation_certificates(ngo_id, request_id, recipient_role)
  where request_id is not null;

create table if not exists public.sponsorship_offers (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid not null references public.profiles(id) on delete cascade,
  offer_type text not null check (offer_type in ('fuel_voucher', 'meal_coupon', 'safety_gear', 'delivery_gear', 'other')),
  title text not null,
  description text not null,
  terms text,
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'declined', 'fulfilled', 'moderated_removed')),
  moderation_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_sponsorship_offers_updated_at on public.sponsorship_offers;
create trigger trg_sponsorship_offers_updated_at
  before update on public.sponsorship_offers
  for each row execute function public.set_updated_at();

create index if not exists idx_sponsorship_volunteer on public.sponsorship_offers(volunteer_id);
create index if not exists idx_sponsorship_provider on public.sponsorship_offers(provider_id);

create table if not exists public.thank_you_notes (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('ngo', 'provider')),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  delivery_id uuid references public.delivery_tasks(id) on delete set null,
  message text not null check (char_length(trim(message)) between 1 and 280),
  is_public boolean not null default true,
  moderation_status text not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'rejected', 'hidden')),
  created_at timestamptz not null default now()
);

create index if not exists idx_thank_you_recipient on public.thank_you_notes(recipient_id);

create table if not exists public.mentorship_tips (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  category text not null default 'general' check (category in ('general', 'food_safety', 'delivery', 'packaging')),
  tip_text text not null check (char_length(trim(tip_text)) between 1 and 240),
  moderation_status text not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'rejected', 'hidden')),
  created_at timestamptz not null default now()
);

grant select, insert, update on public.ranking_flags to authenticated;
grant select, insert on public.ranking_adjustments to authenticated;
grant select, insert, update on public.appreciation_certificates to authenticated;
grant select, insert, update on public.sponsorship_offers to authenticated;
grant select, insert, update on public.thank_you_notes to authenticated;
grant select, insert, update on public.mentorship_tips to authenticated;
grant usage, select on sequence public.certificate_code_seq to authenticated;

alter table public.ranking_flags enable row level security;
alter table public.ranking_adjustments enable row level security;
alter table public.appreciation_certificates enable row level security;
alter table public.sponsorship_offers enable row level security;
alter table public.thank_you_notes enable row level security;
alter table public.mentorship_tips enable row level security;

drop policy if exists "Admins manage ranking flags" on public.ranking_flags;
create policy "Admins manage ranking flags"
  on public.ranking_flags for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Users read own adjustments or admin all" on public.ranking_adjustments;
create policy "Users read own adjustments or admin all"
  on public.ranking_adjustments for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Admins insert ranking adjustments" on public.ranking_adjustments;
create policy "Admins insert ranking adjustments"
  on public.ranking_adjustments for insert to authenticated
  with check (public.is_admin());

drop policy if exists "Certificate participants or admin can read" on public.appreciation_certificates;
create policy "Certificate participants or admin can read"
  on public.appreciation_certificates for select to authenticated
  using (ngo_id = auth.uid() or volunteer_id = auth.uid() or recipient_id = auth.uid() or public.is_admin());

drop policy if exists "Admins update certificates" on public.appreciation_certificates;
create policy "Admins update certificates"
  on public.appreciation_certificates for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Sponsorship participants or admin can read" on public.sponsorship_offers;
create policy "Sponsorship participants or admin can read"
  on public.sponsorship_offers for select to authenticated
  using (provider_id = auth.uid() or volunteer_id = auth.uid() or public.is_admin());

drop policy if exists "Verified providers can create sponsorship offers" on public.sponsorship_offers;
create policy "Verified providers can create sponsorship offers"
  on public.sponsorship_offers for insert to authenticated
  with check (
    provider_id = auth.uid()
    and provider_id <> volunteer_id
    and public.is_verified_user()
    and public.has_capability('provider')
    and status = 'offered'
    and exists (
      select 1 from public.profiles vp
      where vp.id = volunteer_id
        and vp.verification_status = 'verified'
        and (
          vp.role = 'volunteer'
          or exists (
            select 1 from public.user_capabilities uc
            where uc.user_id = volunteer_id
              and uc.capability = 'volunteer'
          )
        )
    )
  );

drop policy if exists "Authorized parties update sponsorship offers" on public.sponsorship_offers;
drop policy if exists "Admins update sponsorship offers" on public.sponsorship_offers;
create policy "Admins update sponsorship offers"
  on public.sponsorship_offers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Thank you note participants or admin can read" on public.thank_you_notes;
create policy "Thank you note participants or admin can read"
  on public.thank_you_notes for select to authenticated
  using (
    sender_id = auth.uid()
    or public.is_admin()
    or (recipient_id = auth.uid() and moderation_status = 'approved')
  );

drop policy if exists "Verified NGO or provider can send thank you note" on public.thank_you_notes;
drop policy if exists "Verified NGO can send thank you note" on public.thank_you_notes;
create policy "Verified NGO can send thank you note"
  on public.thank_you_notes for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_id <> recipient_id
    and sender_role = 'ngo'
    and public.current_user_role() = 'ngo'
    and public.is_verified_user()
    and moderation_status = 'pending'
    and (
      exists (
        select 1 from public.delivery_tasks d
        where d.ngo_id = auth.uid()
          and (d.volunteer_id = recipient_id or d.provider_id = recipient_id)
          and d.delivery_status = 'Verified'
          and d.image_comparison_status in ('Matched', 'Manually Approved')
      )
      or exists (
        select 1 from public.food_requests r
        join public.food_listings l on l.id = r.listing_id
        where r.ngo_id = auth.uid()
          and r.delivery_preference = 'self_pickup'
          and r.pickup_status = 'completed'
          and r.image_verification_status in ('verified', 'manually_approved')
          and l.provider_id = recipient_id
      )
    )
  );

drop policy if exists "Admins moderate thank you notes" on public.thank_you_notes;
create policy "Admins moderate thank you notes"
  on public.thank_you_notes for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Authenticated users read approved mentorship tips" on public.mentorship_tips;
create policy "Authenticated users read approved mentorship tips"
  on public.mentorship_tips for select to authenticated
  using (moderation_status = 'approved' or author_id = auth.uid() or public.is_admin());

drop policy if exists "Verified users can post mentorship tips" on public.mentorship_tips;
drop policy if exists "Verified users submit pending mentorship tips" on public.mentorship_tips;
create policy "Verified users submit pending mentorship tips"
  on public.mentorship_tips for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.is_verified_user()
    and moderation_status = 'pending'
  );

drop policy if exists "Admins moderate mentorship tips" on public.mentorship_tips;
create policy "Admins moderate mentorship tips"
  on public.mentorship_tips for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.respond_sponsorship_offer(
  p_offer_id uuid,
  p_next_status text
)
returns public.sponsorship_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  offer_row public.sponsorship_offers;
  updated_row public.sponsorship_offers;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_next_status not in ('accepted', 'declined', 'fulfilled') then
    raise exception 'Invalid sponsorship status transition.' using errcode = '22023';
  end if;

  select * into offer_row
  from public.sponsorship_offers
  where id = p_offer_id
  for update;

  if offer_row.id is null then
    raise exception 'Sponsorship offer not found.' using errcode = 'P0002';
  end if;

  if p_next_status in ('accepted', 'declined') then
    if offer_row.volunteer_id <> caller_id or offer_row.status <> 'offered' then
      raise exception 'Only the target Riding Savior may accept or decline an offered sponsorship.' using errcode = '42501';
    end if;
  elsif p_next_status = 'fulfilled' then
    if offer_row.provider_id <> caller_id or offer_row.status <> 'accepted' then
      raise exception 'Only the issuing Food Provider may mark an accepted sponsorship as fulfilled.' using errcode = '42501';
    end if;
  end if;

  update public.sponsorship_offers
  set
    status = p_next_status,
    updated_at = now()
  where id = p_offer_id
  returning * into updated_row;

  return updated_row;
end;
$$;

create or replace function public.sync_ranking_flags_for_verified_contributions()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only Platform Admins may sync ranking flags.' using errcode = '42501';
  end if;

  insert into public.ranking_flags (
    user_id, category, entity_type, entity_id, flag_type, flag_date, raw_value, capped_value, reason
  )
  select
    fl.provider_id,
    'provider',
    'food_listing',
    fl.id,
    'over_listing_cap',
    null,
    fl.servings_estimate,
    500,
    format('Single verified listing exceeded 500 servings (%s servings). Queued for Admin listing-cap review.', fl.servings_estimate)
  from public.food_listings fl
  where fl.status = 'completed'
    and fl.servings_estimate > 500
    and (
      exists (
        select 1 from public.delivery_tasks d
        where d.listing_id = fl.id
          and d.delivery_status = 'Verified'
          and d.image_comparison_status in ('Matched', 'Manually Approved')
      )
      or exists (
        select 1 from public.food_requests r
        where r.listing_id = fl.id
          and r.delivery_preference = 'self_pickup'
          and r.pickup_status = 'completed'
          and r.image_verification_status in ('verified', 'manually_approved')
      )
    )
  on conflict (entity_type, entity_id, flag_type) where (flag_type <> 'over_daily_cap') do nothing;

  insert into public.ranking_flags (
    user_id, category, entity_type, entity_id, flag_type, flag_date, raw_value, capped_value, reason
  )
  select
    daily.provider_id,
    'provider',
    'provider_day',
    daily.provider_id,
    'over_daily_cap',
    daily.utc_day,
    daily.day_servings::integer,
    2000,
    format('Provider UTC daily verified total on %s exceeded 2,000 servings (%s servings). Queued for Admin daily-cap review.', daily.utc_day, daily.day_servings)
  from (
    select
      fl.provider_id,
      (fl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when coalesce(rf.status, 'none') = 'excluded' then 0
          when coalesce(rf.status, 'none') = 'approved_full_credit' then fl.servings_estimate
          else least(fl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing'
     and rf.entity_id = fl.id
     and rf.flag_type = 'over_listing_cap'
    where fl.status = 'completed'
      and fl.completed_at is not null
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id
            and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id
            and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
    group by fl.provider_id, (fl.completed_at at time zone 'UTC')::date
  ) daily
  where daily.day_servings > 2000
  on conflict (user_id, flag_type, flag_date) where (flag_type = 'over_daily_cap') do update
  set
    raw_value = excluded.raw_value,
    capped_value = excluded.capped_value,
    reason = excluded.reason
  where public.ranking_flags.raw_value is distinct from excluded.raw_value
     or public.ranking_flags.capped_value is distinct from excluded.capped_value
     or public.ranking_flags.reason is distinct from excluded.reason;

  with daily_recalc as (
    select
      fl.provider_id,
      (fl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when coalesce(rf.status, 'none') = 'excluded' then 0
          when coalesce(rf.status, 'none') = 'approved_full_credit' then fl.servings_estimate
          else least(fl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing'
     and rf.entity_id = fl.id
     and rf.flag_type = 'over_listing_cap'
    where fl.status = 'completed'
      and fl.completed_at is not null
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id
            and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id
            and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
    group by fl.provider_id, (fl.completed_at at time zone 'UTC')::date
  )
  update public.ranking_flags rf
  set
    raw_value = coalesce(dr.day_servings, 0)::integer,
    capped_value = least(coalesce(dr.day_servings, 0), 2000)::integer,
    reason = format(
      'Provider UTC daily verified total on %s is now %s servings (within the 2,000-serving daily cap; no longer over cap).',
      rf.flag_date,
      coalesce(dr.day_servings, 0)
    )
  from (
    select
      f.id as flag_id,
      dr.day_servings
    from public.ranking_flags f
    left join daily_recalc dr
      on dr.provider_id = f.user_id
     and dr.utc_day = f.flag_date
    where f.flag_type = 'over_daily_cap'
      and coalesce(dr.day_servings, 0) <= 2000
  ) dr
  where rf.id = dr.flag_id
    and (
      rf.raw_value is distinct from coalesce(dr.day_servings, 0)::integer
      or rf.capped_value is distinct from least(coalesce(dr.day_servings, 0), 2000)::integer
      or rf.reason is distinct from format(
        'Provider UTC daily verified total on %s is now %s servings (within the 2,000-serving daily cap; no longer over cap).',
        rf.flag_date,
        coalesce(dr.day_servings, 0)
      )
    );
end;
$$;

create or replace function public.get_public_leaderboard(
  p_category text default 'provider',
  p_period text default 'all_time',
  p_limit integer default 50
)
returns table (
  rank integer,
  display_name text,
  is_current_user boolean,
  contribution_total bigint,
  tenure_days integer,
  badge_level text
)
language sql
stable
security definer
set search_path = public
as $$
  with month_bounds as (
    select
      date_trunc('month', now() at time zone 'UTC') as month_start_utc,
      (date_trunc('month', now() at time zone 'UTC') + interval '1 month') as month_end_utc
  ),
  verified_listings as (
    select distinct
      fl.id,
      fl.provider_id,
      fl.servings_estimate,
      fl.completed_at,
      coalesce(rf.status, 'none') as listing_flag_status
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing'
     and rf.entity_id = fl.id
     and rf.flag_type = 'over_listing_cap'
    where fl.status = 'completed'
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id
            and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id
            and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
  ),
  provider_daily as (
    select
      vl.provider_id,
      (vl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when vl.listing_flag_status = 'excluded' then 0
          when vl.listing_flag_status = 'approved_full_credit' then vl.servings_estimate
          else least(vl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from verified_listings vl
    cross join month_bounds mb
    where (
      p_period <> 'this_month'
      or (vl.completed_at is not null
          and (vl.completed_at at time zone 'UTC') >= mb.month_start_utc
          and (vl.completed_at at time zone 'UTC') < mb.month_end_utc)
    )
    group by vl.provider_id, (vl.completed_at at time zone 'UTC')::date
  ),
  provider_scores as (
    select
      pd.provider_id as user_id,
      (
        sum(
          case
            when pd.utc_day is null or pd.day_servings <= 2000 then pd.day_servings
            when coalesce(df.status, 'none') = 'excluded' then 0
            when coalesce(df.status, 'none') = 'approved_full_credit' then pd.day_servings
            else least(pd.day_servings, 2000)
          end
        )
        + coalesce((
            select sum(ra.delta_value)
            from public.ranking_adjustments ra
            where ra.user_id = pd.provider_id
              and ra.category = 'provider'
              and (
                p_period <> 'this_month'
                or ((ra.created_at at time zone 'UTC') >= (select month_start_utc from month_bounds)
                    and (ra.created_at at time zone 'UTC') < (select month_end_utc from month_bounds))
              )
          ), 0)
      )::bigint as total_score
    from provider_daily pd
    left join public.ranking_flags df
      on df.user_id = pd.provider_id
     and df.flag_type = 'over_daily_cap'
     and df.flag_date = pd.utc_day
    group by pd.provider_id
  ),
  volunteer_scores as (
    select
      d.volunteer_id as user_id,
      (
        count(distinct d.id)
        + coalesce((
            select sum(ra.delta_value)
            from public.ranking_adjustments ra
            where ra.user_id = d.volunteer_id
              and ra.category = 'volunteer'
              and (
                p_period <> 'this_month'
                or ((ra.created_at at time zone 'UTC') >= (select month_start_utc from month_bounds)
                    and (ra.created_at at time zone 'UTC') < (select month_end_utc from month_bounds))
              )
          ), 0)
      )::bigint as total_score
    from public.delivery_tasks d
    cross join month_bounds mb
    where d.volunteer_id is not null
      and d.delivery_status = 'Verified'
      and d.image_comparison_status in ('Matched', 'Manually Approved')
      and not exists (
        select 1 from public.ranking_flags rf
        where rf.entity_type = 'delivery_task'
          and rf.entity_id = d.id
          and rf.status = 'excluded'
      )
      and (
        p_period <> 'this_month'
        or (
          coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) is not null
          and (coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) at time zone 'UTC') >= mb.month_start_utc
          and (coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) at time zone 'UTC') < mb.month_end_utc
        )
      )
    group by d.volunteer_id
  ),
  combined as (
    select
      p.id,
      coalesce(nullif(trim(p.organization_name), ''), p.full_name) as display_name,
      greatest(0, floor(extract(epoch from (now() - p.created_at)) / 86400))::integer as tenure_days,
      s.total_score as contribution_total
    from (
      select user_id, total_score from provider_scores where p_category = 'provider'
      union all
      select user_id, total_score from volunteer_scores where p_category = 'volunteer'
    ) s
    join public.profiles p on p.id = s.user_id
    where p.leaderboard_visible = true
      and p.verification_status = 'verified'
      and s.total_score > 0
  )
  select
    row_number() over (order by c.contribution_total desc, c.tenure_days desc, c.display_name asc)::integer as rank,
    c.display_name,
    (c.id = auth.uid()) as is_current_user,
    c.contribution_total,
    c.tenure_days,
    case
      when p_category = 'provider' then
        case
          when c.contribution_total >= 15000 and c.tenure_days >= 730 then 'community_pillar'
          when c.contribution_total >= 5000 and c.tenure_days >= 365 then 'guardian'
          when c.contribution_total >= 1500 and c.tenure_days >= 180 then 'harvester'
          when c.contribution_total >= 500 and c.tenure_days >= 90 then 'sprout'
          when c.contribution_total >= 100 and c.tenure_days >= 30 then 'seedling'
          else 'none'
        end
      else
        case
          when c.contribution_total >= 500 and c.tenure_days >= 730 then 'community_pillar'
          when c.contribution_total >= 200 and c.tenure_days >= 365 then 'guardian'
          when c.contribution_total >= 75 and c.tenure_days >= 180 then 'harvester'
          when c.contribution_total >= 25 and c.tenure_days >= 90 then 'sprout'
          when c.contribution_total >= 5 and c.tenure_days >= 30 then 'seedling'
          else 'none'
        end
    end as badge_level
  from combined c
  order by rank asc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

create or replace function public.get_my_journey_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  prof public.profiles;
  tenure_days integer := 0;
  provider_all bigint := 0;
  provider_month bigint := 0;
  volunteer_all bigint := 0;
  volunteer_month bigint := 0;
  ngo_verified_count bigint := 0;
  provider_rank integer := null;
  provider_total integer := 0;
  volunteer_rank integer := null;
  volunteer_total integer := 0;
  month_start timestamptz := (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC');
  month_end timestamptz := ((date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC');
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into prof from public.profiles where id = caller_id;
  if prof.id is null then
    raise exception 'Profile not found.' using errcode = 'P0002';
  end if;

  tenure_days := greatest(0, floor(extract(epoch from (now() - prof.created_at)) / 86400))::integer;

  with p_daily as (
    select
      (fl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when coalesce(rf.status, 'none') = 'excluded' then 0
          when coalesce(rf.status, 'none') = 'approved_full_credit' then fl.servings_estimate
          else least(fl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing' and rf.entity_id = fl.id and rf.flag_type = 'over_listing_cap'
    where fl.provider_id = caller_id
      and fl.status = 'completed'
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
    group by (fl.completed_at at time zone 'UTC')::date
  )
  select greatest(0, (
    coalesce(sum(
      case
        when pd.utc_day is null or pd.day_servings <= 2000 then pd.day_servings
        when coalesce(df.status, 'none') = 'excluded' then 0
        when coalesce(df.status, 'none') = 'approved_full_credit' then pd.day_servings
        else least(pd.day_servings, 2000)
      end
    ), 0)
    + coalesce((
        select sum(ra.delta_value)
        from public.ranking_adjustments ra
        where ra.user_id = caller_id
          and ra.category = 'provider'
      ), 0)
  ))::bigint
  into provider_all
  from p_daily pd
  left join public.ranking_flags df
    on df.user_id = caller_id and df.flag_type = 'over_daily_cap' and df.flag_date = pd.utc_day;

  with p_daily_month as (
    select
      (fl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when coalesce(rf.status, 'none') = 'excluded' then 0
          when coalesce(rf.status, 'none') = 'approved_full_credit' then fl.servings_estimate
          else least(fl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing' and rf.entity_id = fl.id and rf.flag_type = 'over_listing_cap'
    where fl.provider_id = caller_id
      and fl.status = 'completed'
      and fl.completed_at is not null
      and fl.completed_at >= month_start
      and fl.completed_at < month_end
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
    group by (fl.completed_at at time zone 'UTC')::date
  )
  select greatest(0, (
    coalesce(sum(
      case
        when pdm.utc_day is null or pdm.day_servings <= 2000 then pdm.day_servings
        when coalesce(df.status, 'none') = 'excluded' then 0
        when coalesce(df.status, 'none') = 'approved_full_credit' then pdm.day_servings
        else least(pdm.day_servings, 2000)
      end
    ), 0)
    + coalesce((
        select sum(ra.delta_value)
        from public.ranking_adjustments ra
        where ra.user_id = caller_id
          and ra.category = 'provider'
          and ra.created_at >= month_start
          and ra.created_at < month_end
      ), 0)
  ))::bigint
  into provider_month
  from p_daily_month pdm
  left join public.ranking_flags df
    on df.user_id = caller_id and df.flag_type = 'over_daily_cap' and df.flag_date = pdm.utc_day;

  select greatest(0, (
    count(distinct d.id)
    + coalesce((
        select sum(ra.delta_value)
        from public.ranking_adjustments ra
        where ra.user_id = caller_id
          and ra.category = 'volunteer'
      ), 0)
  ))::bigint
  into volunteer_all
  from public.delivery_tasks d
  where d.volunteer_id = caller_id
    and d.delivery_status = 'Verified'
    and d.image_comparison_status in ('Matched', 'Manually Approved')
    and not exists (
      select 1 from public.ranking_flags rf
      where rf.entity_type = 'delivery_task'
        and rf.entity_id = d.id
        and rf.status = 'excluded'
    );

  select greatest(0, (
    count(distinct d.id)
    + coalesce((
        select sum(ra.delta_value)
        from public.ranking_adjustments ra
        where ra.user_id = caller_id
          and ra.category = 'volunteer'
          and ra.created_at >= month_start
          and ra.created_at < month_end
      ), 0)
  ))::bigint
  into volunteer_month
  from public.delivery_tasks d
  where d.volunteer_id = caller_id
    and d.delivery_status = 'Verified'
    and d.image_comparison_status in ('Matched', 'Manually Approved')
    and not exists (
      select 1 from public.ranking_flags rf
      where rf.entity_type = 'delivery_task'
        and rf.entity_id = d.id
        and rf.status = 'excluded'
    )
    and coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) is not null
    and coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) >= month_start
    and coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) < month_end;

  select count(*)::bigint
  into ngo_verified_count
  from (
    select d.id
    from public.delivery_tasks d
    where d.ngo_id = caller_id
      and d.delivery_status = 'Verified'
      and d.image_comparison_status in ('Matched', 'Manually Approved')
    union all
    select r.id
    from public.food_requests r
    where r.ngo_id = caller_id
      and r.delivery_preference = 'self_pickup'
      and r.pickup_status = 'completed'
      and r.image_verification_status in ('verified', 'manually_approved')
  ) ngo_rescues;

  with p_daily_all as (
    select
      fl.provider_id as uid,
      (fl.completed_at at time zone 'UTC')::date as utc_day,
      sum(
        case
          when coalesce(rf.status, 'none') = 'excluded' then 0
          when coalesce(rf.status, 'none') = 'approved_full_credit' then fl.servings_estimate
          else least(fl.servings_estimate, 500)
        end
      )::bigint as day_servings
    from public.food_listings fl
    left join public.ranking_flags rf
      on rf.entity_type = 'food_listing' and rf.entity_id = fl.id and rf.flag_type = 'over_listing_cap'
    where fl.status = 'completed'
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
    group by fl.provider_id, (fl.completed_at at time zone 'UTC')::date
  ),
  p_totals as (
    select
      pda.uid,
      (
        sum(
          case
            when pda.utc_day is null or pda.day_servings <= 2000 then pda.day_servings
            when coalesce(df.status, 'none') = 'excluded' then 0
            when coalesce(df.status, 'none') = 'approved_full_credit' then pda.day_servings
            else least(pda.day_servings, 2000)
          end
        )
        + coalesce((
            select sum(ra.delta_value)
            from public.ranking_adjustments ra
            where ra.user_id = pda.uid
              and ra.category = 'provider'
          ), 0)
      )::bigint as total
    from p_daily_all pda
    left join public.ranking_flags df
      on df.user_id = pda.uid and df.flag_type = 'over_daily_cap' and df.flag_date = pda.utc_day
    group by pda.uid
  ),
  p_ranked as (
    select
      pt.uid,
      row_number() over (
        order by
          pt.total desc,
          greatest(0, floor(extract(epoch from (now() - p.created_at)) / 86400))::integer desc,
          coalesce(nullif(trim(p.organization_name), ''), p.full_name) asc
      )::integer as rnk
    from p_totals pt
    join public.profiles p on p.id = pt.uid
    where p.verification_status = 'verified'
      and (p.leaderboard_visible = true or p.id = caller_id)
      and pt.total > 0
  )
  select
    (select rnk from p_ranked where uid = caller_id),
    (select count(*)::integer from p_ranked)
  into provider_rank, provider_total;

  with v_totals as (
    select
      d.volunteer_id as uid,
      (
        count(distinct d.id)
        + coalesce((
            select sum(ra.delta_value)
            from public.ranking_adjustments ra
            where ra.user_id = d.volunteer_id
              and ra.category = 'volunteer'
          ), 0)
      )::bigint as total
    from public.delivery_tasks d
    where d.volunteer_id is not null
      and d.delivery_status = 'Verified'
      and d.image_comparison_status in ('Matched', 'Manually Approved')
      and not exists (
        select 1 from public.ranking_flags rf
        where rf.entity_type = 'delivery_task'
          and rf.entity_id = d.id
          and rf.status = 'excluded'
      )
    group by d.volunteer_id
  ),
  v_ranked as (
    select
      vt.uid,
      row_number() over (
        order by
          vt.total desc,
          greatest(0, floor(extract(epoch from (now() - p.created_at)) / 86400))::integer desc,
          coalesce(nullif(trim(p.organization_name), ''), p.full_name) asc
      )::integer as rnk
    from v_totals vt
    join public.profiles p on p.id = vt.uid
    where p.verification_status = 'verified'
      and (p.leaderboard_visible = true or p.id = caller_id)
      and vt.total > 0
  )
  select
    (select rnk from v_ranked where uid = caller_id),
    (select count(*)::integer from v_ranked)
  into volunteer_rank, volunteer_total;

  return jsonb_build_object(
    'tenureDays', tenure_days,
    'createdAt', prof.created_at,
    'leaderboardVisible', prof.leaderboard_visible,
    'providerServingsAllTime', provider_all,
    'providerServingsThisMonth', provider_month,
    'volunteerDeliveriesAllTime', volunteer_all,
    'volunteerDeliveriesThisMonth', volunteer_month,
    'ngoVerifiedDeliveries', ngo_verified_count,
    'providerRank', provider_rank,
    'providerTotal', provider_total,
    'volunteerRank', volunteer_rank,
    'volunteerTotal', volunteer_total
  );
end;
$$;

create or replace function public.get_public_community_impact()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with month_bounds as (
    select date_trunc('month', now() at time zone 'UTC') as month_start_utc
  ),
  verified_listings as (
    select distinct fl.id, fl.provider_id, fl.servings_estimate, fl.completed_at
    from public.food_listings fl
    where fl.status = 'completed'
      and (
        exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = fl.id and d.delivery_status = 'Verified'
            and d.image_comparison_status in ('Matched', 'Manually Approved')
        )
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = fl.id and r.delivery_preference = 'self_pickup'
            and r.pickup_status = 'completed'
            and r.image_verification_status in ('verified', 'manually_approved')
        )
      )
  ),
  verified_deliveries as (
    select distinct d.id, d.ngo_id, d.volunteer_id,
      coalesce(d.ngo_verified_at, d.comparison_completed_at, d.admin_reviewed_at) as verified_ts
    from public.delivery_tasks d
    where d.delivery_status = 'Verified'
      and d.image_comparison_status in ('Matched', 'Manually Approved')
  )
  select jsonb_build_object(
    'allTimeServings', coalesce((select sum(servings_estimate) from verified_listings), 0)::bigint,
    'monthlyServings', coalesce((
      select sum(vl.servings_estimate)
      from verified_listings vl, month_bounds mb
      where vl.completed_at is not null and (vl.completed_at at time zone 'UTC') >= mb.month_start_utc
    ), 0)::bigint,
    'allTimeDeliveries', (select count(*) from verified_deliveries)::bigint,
    'monthlyDeliveries', (
      select count(*) from verified_deliveries vd, month_bounds mb
      where vd.verified_ts is not null and (vd.verified_ts at time zone 'UTC') >= mb.month_start_utc
    )::bigint,
    'participatingProviders', (select count(distinct provider_id) from verified_listings)::bigint,
    'supportedNgos', (select count(distinct ngo_id) from verified_deliveries)::bigint,
    'participatingOrgs', (
      select count(*) from public.profiles where verification_status = 'verified'
    )::bigint,
    'reportingPeriodUtc', to_char(now() at time zone 'UTC', 'YYYY-MM')
  );
$$;

create or replace function public.issue_appreciation_certificate(
  p_volunteer_id uuid,
  p_delivery_id uuid default null,
  p_title text default 'Certificate of Community Appreciation',
  p_message text default null,
  p_recipient_role text default 'volunteer',
  p_request_id uuid default null
)
returns public.appreciation_certificates
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_prof public.profiles;
  recipient_prof public.profiles;
  task_row public.delivery_tasks;
  req_row public.food_requests;
  listing_row public.food_listings;
  resolved_role text := case when p_recipient_role = 'provider' then 'provider' else 'volunteer' end;
  cert_code text;
  inserted_row public.appreciation_certificates;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into caller_prof from public.profiles where id = caller_id;
  if caller_prof.id is null or caller_prof.role <> 'ngo' or caller_prof.verification_status <> 'verified' then
    raise exception 'Only verified NGOs may issue appreciation certificates.' using errcode = '42501';
  end if;

  if p_volunteer_id is null or p_volunteer_id = caller_id then
    raise exception 'Select a valid eligible recipient.' using errcode = '22023';
  end if;

  select * into recipient_prof from public.profiles where id = p_volunteer_id;

  if resolved_role = 'provider' then
    if recipient_prof.id is null
       or recipient_prof.verification_status <> 'verified'
       or not (
         recipient_prof.role = 'provider'
         or exists (
           select 1 from public.user_capabilities uc
           where uc.user_id = p_volunteer_id
             and uc.capability = 'provider'
         )
       ) then
      raise exception 'Certificates can only be issued to verified Food Providers.' using errcode = '22023';
    end if;

    if p_delivery_id is not null then
      select * into task_row from public.delivery_tasks where id = p_delivery_id;
      if task_row.id is not null and task_row.listing_id is not null then
        select * into listing_row from public.food_listings where id = task_row.listing_id;
      end if;
      if task_row.id is null
         or task_row.ngo_id <> caller_id
         or coalesce(task_row.provider_id, listing_row.provider_id) <> p_volunteer_id
         or task_row.delivery_status <> 'Verified'
         or task_row.image_comparison_status not in ('Matched', 'Manually Approved') then
        raise exception 'Certificates can only be issued for verified deliveries connected to your NGO.' using errcode = '22023';
      end if;
      if exists (
        select 1 from public.appreciation_certificates c
        where c.ngo_id = caller_id
          and c.delivery_id = p_delivery_id
          and c.recipient_role = 'provider'
      ) then
        raise exception 'An appreciation certificate has already been issued for this Food Provider and delivery.' using errcode = '23505';
      end if;
    elsif p_request_id is not null then
      select * into req_row from public.food_requests where id = p_request_id;
      select * into listing_row from public.food_listings where id = req_row.listing_id;
      if req_row.id is null
         or req_row.ngo_id <> caller_id
         or req_row.delivery_preference <> 'self_pickup'
         or req_row.pickup_status <> 'completed'
         or req_row.image_verification_status not in ('verified', 'manually_approved')
         or listing_row.id is null
         or listing_row.provider_id <> p_volunteer_id then
        raise exception 'Certificates can only be issued for verified self-pickups connected to your NGO.' using errcode = '22023';
      end if;
      if exists (
        select 1 from public.appreciation_certificates c
        where c.ngo_id = caller_id
          and c.request_id = p_request_id
          and c.recipient_role = 'provider'
      ) then
        raise exception 'An appreciation certificate has already been issued for this Food Provider and self-pickup.' using errcode = '23505';
      end if;
    else
      raise exception 'A verified delivery or self-pickup activity is required.' using errcode = '22023';
    end if;
  else
    if recipient_prof.id is null
       or recipient_prof.verification_status <> 'verified'
       or not (
         recipient_prof.role = 'volunteer'
         or exists (
           select 1 from public.user_capabilities uc
           where uc.user_id = p_volunteer_id
             and uc.capability = 'volunteer'
         )
       ) then
      raise exception 'Certificates can only be issued to verified Riding Saviors.' using errcode = '22023';
    end if;

    select * into task_row from public.delivery_tasks where id = p_delivery_id;
    if task_row.id is null
       or task_row.ngo_id <> caller_id
       or task_row.volunteer_id <> p_volunteer_id
       or task_row.delivery_status <> 'Verified'
       or task_row.image_comparison_status not in ('Matched', 'Manually Approved') then
      raise exception 'Certificates can only be issued for verified deliveries completed to your NGO.' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.appreciation_certificates c
      where c.ngo_id = caller_id
        and c.delivery_id = p_delivery_id
        and c.recipient_role = 'volunteer'
    ) then
      raise exception 'An appreciation certificate has already been issued for this Riding Savior and delivery.' using errcode = '23505';
    end if;
  end if;

  cert_code := 'FB-CERT-' || to_char(now() at time zone 'UTC', 'YYYY') || '-' || lpad(nextval('public.certificate_code_seq')::text, 5, '0');

  insert into public.appreciation_certificates (
    certificate_code, ngo_id, recipient_id, recipient_role, volunteer_id, delivery_id, request_id, title, message
  ) values (
    cert_code,
    caller_id,
    p_volunteer_id,
    resolved_role,
    case when resolved_role = 'volunteer' then p_volunteer_id else null end,
    p_delivery_id,
    p_request_id,
    left(trim(coalesce(nullif(p_title, ''), 'Appreciation for Responsible Food Rescue')), 140),
    nullif(left(trim(coalesce(p_message, '')), 280), '')
  )
  returning * into inserted_row;

  insert into public.notifications (recipient_id, delivery_id, type, title, message)
  values (
    p_volunteer_id,
    p_delivery_id,
    'certificate_issued',
    'Appreciation Certificate Received',
    format('%s issued appreciation certificate %s for your verified food rescue.',
      coalesce(nullif(trim(caller_prof.organization_name), ''), caller_prof.full_name),
      cert_code)
  );

  return inserted_row;
end;
$$;

create or replace function public.verify_public_certificate(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'found', true,
    'certificateCode', c.certificate_code,
    'status', c.status,
    'title', c.title,
    'message', c.message,
    'issuedAt', c.issued_at,
    'issuingNgoName', coalesce(nullif(trim(ngo.organization_name), ''), ngo.full_name),
    'recipientRole', c.recipient_role,
    'recipientDisplayName', case
      when rec.leaderboard_visible then coalesce(nullif(trim(rec.organization_name), ''), rec.full_name)
      when c.recipient_role = 'provider' then 'Verified Food Provider'
      else 'Verified Riding Savior'
    end,
    'revokeReason', case when c.status = 'revoked' then c.revoke_reason else null end
  )
  from public.appreciation_certificates c
  join public.profiles ngo on ngo.id = c.ngo_id
  join public.profiles rec on rec.id = coalesce(c.recipient_id, c.volunteer_id)
  where upper(trim(c.certificate_code)) = upper(trim(coalesce(p_code, '')))
  limit 1;
$$;

create or replace function public.get_public_appreciation_wall(p_limit integer default 12)
returns table (
  id uuid,
  sender_name text,
  recipient_name text,
  message text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    n.id,
    coalesce(nullif(trim(s.organization_name), ''), s.full_name) as sender_name,
    case
      when r.leaderboard_visible then coalesce(nullif(trim(r.organization_name), ''), r.full_name)
      when r.role = 'provider' then 'Verified Food Provider'
      else 'Verified Riding Savior'
    end as recipient_name,
    n.message,
    n.created_at
  from public.thank_you_notes n
  join public.profiles s on s.id = n.sender_id
  join public.profiles r on r.id = n.recipient_id
  where n.sender_role = 'ngo'
    and n.is_public = true
    and n.moderation_status = 'approved'
  order by n.created_at desc
  limit greatest(1, least(coalesce(p_limit, 12), 50));
$$;

create or replace function public.get_public_mentorship_tips(p_limit integer default 20)
returns table (
  id uuid,
  category text,
  tip_text text,
  author_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.category,
    t.tip_text,
    case
      when p.leaderboard_visible then coalesce(nullif(trim(p.organization_name), ''), p.full_name)
      else 'Verified Contributor'
    end as author_name,
    t.created_at
  from public.mentorship_tips t
  join public.profiles p on p.id = t.author_id
  where t.moderation_status = 'approved'
  order by t.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

create or replace function public.admin_review_ranking_flag(
  p_flag_id uuid,
  p_decision text,
  p_notes text
)
returns public.ranking_flags
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  updated_flag public.ranking_flags;
begin
  if not public.is_admin() then
    raise exception 'Only Platform Admins may review ranking flags.' using errcode = '42501';
  end if;

  if p_decision not in ('approved_full_credit', 'kept_capped', 'excluded') then
    raise exception 'Invalid flag decision.' using errcode = '22023';
  end if;

  if nullif(trim(coalesce(p_notes, '')), '') is null then
    raise exception 'Admin review notes are required.' using errcode = '22023';
  end if;

  update public.ranking_flags
  set
    status = p_decision,
    admin_notes = trim(p_notes),
    reviewed_by = caller_id,
    reviewed_at = now()
  where id = p_flag_id
  returning * into updated_flag;

  if updated_flag.id is null then
    raise exception 'Ranking flag not found.' using errcode = 'P0002';
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    caller_id,
    'ranking_flag_' || p_decision,
    'ranking_flag',
    p_flag_id,
    format('Admin set ranking flag %s (%s) to %s: %s', p_flag_id, updated_flag.flag_type, p_decision, trim(p_notes))
  );

  return updated_flag;
end;
$$;

create or replace function public.admin_revoke_certificate(
  p_certificate_id uuid,
  p_reason text
)
returns public.appreciation_certificates
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  updated_cert public.appreciation_certificates;
begin
  if not public.is_admin() then
    raise exception 'Only Platform Admins may revoke certificates.' using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Revocation reason is required.' using errcode = '22023';
  end if;

  update public.appreciation_certificates
  set
    status = 'revoked',
    revoked_by = caller_id,
    revoked_at = now(),
    revoke_reason = trim(p_reason)
  where id = p_certificate_id
  returning * into updated_cert;

  if updated_cert.id is null then
    raise exception 'Certificate not found.' using errcode = 'P0002';
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    caller_id,
    'certificate_revoked',
    'appreciation_certificate',
    p_certificate_id,
    format('Admin revoked certificate %s: %s', updated_cert.certificate_code, trim(p_reason))
  );

  return updated_cert;
end;
$$;

revoke all on function public.enforce_food_listing_completed_at() from public;
revoke all on function public.sync_listing_completed_at_on_delivery_verified() from public;
revoke all on function public.sync_listing_completed_at_on_self_pickup_verified() from public;
revoke all on function public.respond_sponsorship_offer(uuid, text) from public;
revoke all on function public.sync_ranking_flags_for_verified_contributions() from public;
revoke all on function public.get_public_leaderboard(text, text, integer) from public;
revoke all on function public.get_my_journey_summary() from public;
revoke all on function public.get_public_community_impact() from public;
revoke all on function public.issue_appreciation_certificate(uuid, uuid, text, text, text, uuid) from public;
revoke all on function public.verify_public_certificate(text) from public;
revoke all on function public.get_public_appreciation_wall(integer) from public;
revoke all on function public.get_public_mentorship_tips(integer) from public;
revoke all on function public.admin_review_ranking_flag(uuid, text, text) from public;
revoke all on function public.admin_revoke_certificate(uuid, text) from public;

grant execute on function public.respond_sponsorship_offer(uuid, text) to authenticated;
grant execute on function public.sync_ranking_flags_for_verified_contributions() to authenticated;
grant execute on function public.get_public_leaderboard(text, text, integer) to anon, authenticated;
grant execute on function public.get_my_journey_summary() to authenticated;
grant execute on function public.get_public_community_impact() to anon, authenticated;
grant execute on function public.issue_appreciation_certificate(uuid, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.verify_public_certificate(text) to anon, authenticated;
grant execute on function public.get_public_appreciation_wall(integer) to anon, authenticated;
grant execute on function public.get_public_mentorship_tips(integer) to anon, authenticated;
grant execute on function public.admin_review_ranking_flag(uuid, text, text) to authenticated;
grant execute on function public.admin_revoke_certificate(uuid, text) to authenticated;

alter table public.notifications
  add column if not exists listing_id uuid references public.food_listings(id) on delete cascade,
  add column if not exists distance_km numeric(6, 2),
  add column if not exists priority_rank integer;

create unique index if not exists uq_food_requests_one_active_per_listing
  on public.food_requests(listing_id)
  where status in ('pending', 'approved', 'in_transit');

create unique index if not exists uq_notifications_rider_listing
  on public.notifications(recipient_id, listing_id)
  where type = 'nearby_surplus_priority' and listing_id is not null;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
