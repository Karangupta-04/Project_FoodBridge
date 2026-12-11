-- =============================================================================
-- FoodBridge Migration: Fix Admin Verification & food_listings Permissions
-- Non-destructive, idempotent migration for live Supabase databases.
-- Preserves all existing profiles, food_listings, requests, deliveries, and logs.
-- =============================================================================

-- 1. Ensure rejection_reason column exists on public.profiles (reuse existing profiles table)
alter table public.profiles
  add column if not exists rejection_reason text;

-- 2. Ensure user_capabilities table exists & backfill primary provider/volunteer roles
create table if not exists public.user_capabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  capability public.user_role not null check (capability in ('provider', 'volunteer')),
  activated_at timestamptz not null default now(),
  unique (user_id, capability)
);

create index if not exists idx_user_capabilities_user on public.user_capabilities(user_id);

insert into public.user_capabilities (user_id, capability)
select id, role
from public.profiles
where role in ('provider', 'volunteer')
on conflict (user_id, capability) do nothing;

-- 3. Ensure self-delivery prevention constraint exists
alter table public.delivery_tasks
  drop constraint if exists chk_delivery_volunteer_not_provider;

alter table public.delivery_tasks
  add constraint chk_delivery_volunteer_not_provider
  check (volunteer_id is null or volunteer_id <> provider_id);

-- 4. Keep handle_new_user() setting provider/ngo to pending and volunteer to verified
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
  )
  on conflict (id) do nothing;

  if safe_role in ('provider', 'volunteer') then
    insert into public.user_capabilities (user_id, capability)
    values (new.id, safe_role)
    on conflict (user_id, capability) do nothing;
  end if;

  return new;
end;
$$;

-- 5. RLS helper functions (SECURITY DEFINER, recursion-free)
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

-- 6. Enforce Admin verification when a Riding Savior (volunteer) activates Provider capability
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

  -- Primary Riding Saviors are auto-verified for deliveries on signup,
  -- so activating Food Provider capability requires Admin verification first.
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

-- 7. Protect food_listings ownership & non-owner status transitions at DB boundary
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

  -- Involved NGOs and assigned Riding Saviors may only transition listing status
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

-- 8. Trusted Backend RPCs (Admin Verification, Capability Activation, Safe Partner Reads)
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
    'co2PreventedKg', round((select total_meals from completed_meals) * 1.15)::bigint
  );
$$;

-- 9. PostgreSQL Table & Function Privileges (Fixes "permission denied for table food_listings")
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

-- 10. Enable RLS & Enforce Least-Privilege Policies on All Tables
alter table public.profiles enable row level security;
alter table public.user_capabilities enable row level security;
alter table public.food_listings enable row level security;
alter table public.food_requests enable row level security;
alter table public.delivery_tasks enable row level security;
alter table public.activity_logs enable row level security;

-- PROFILES POLICIES
drop policy if exists "Profiles readable by authenticated users or public org info" on public.profiles;
drop policy if exists "Users can read own profile or admin can read all" on public.profiles;
create policy "Users can read own profile or admin can read all"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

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

-- DELIVERY TASKS UPDATE POLICY (allows primary Riding Saviors whose Provider upgrade is pending to continue deliveries unless rejected)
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

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
