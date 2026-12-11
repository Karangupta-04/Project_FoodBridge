-- =============================================================================
-- FoodBridge Migration: Dual-Role Capability System (Provider <-> Volunteer)
-- Non-destructive additive migration preserving primary roles in public.profiles
-- =============================================================================

-- 1. Dedicated capability mapping table (secondary capabilities alongside primary profiles.role)
create table if not exists public.user_capabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  capability public.user_role not null check (capability in ('provider', 'volunteer')),
  activated_at timestamptz not null default now(),
  unique (user_id, capability)
);

create index if not exists idx_user_capabilities_user on public.user_capabilities(user_id);

-- Backfill existing provider and volunteer primary roles into user_capabilities
insert into public.user_capabilities (user_id, capability)
select id, role
from public.profiles
where role in ('provider', 'volunteer')
on conflict (user_id, capability) do nothing;

-- 2. Keep handle_new_user() populating primary role and seeding initial capability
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

-- 3. Capability check helper (recognizes both original primary role and activated capabilities)
create or replace function public.has_capability(target_capability public.user_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = target_capability
  )
  or exists (
    select 1
    from public.user_capabilities uc
    where uc.user_id = auth.uid()
      and uc.capability = target_capability
  );
$$;

-- 4. RLS & grants for user_capabilities
alter table public.user_capabilities enable row level security;

grant select, insert on public.user_capabilities to authenticated;
grant all on public.user_capabilities to service_role;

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
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.verification_status <> 'rejected'
    )
  );

-- 5. Prevent self-delivery at the database constraint level
alter table public.delivery_tasks
  drop constraint if exists chk_delivery_volunteer_not_provider;

alter table public.delivery_tasks
  add constraint chk_delivery_volunteer_not_provider
  check (volunteer_id is null or volunteer_id <> provider_id);

-- 6. Update RLS policies to support capability-based Provider & Volunteer actions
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

-- 7. Refresh PostgREST schema cache so new table and functions are immediately visible
notify pgrst, 'reload schema';
