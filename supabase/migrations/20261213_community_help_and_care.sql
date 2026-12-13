-- =============================================================================
-- FoodBridge — Community Help + Community Care Food Distribution System
-- Migration: 20261213_community_help_and_care.sql
-- =============================================================================

-- 1. COMMUNITY REPORTS TABLE
create sequence if not exists public.community_report_code_seq start with 1 increment by 1;

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  report_code text unique,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  photo_path text not null,
  description text,
  people_count integer check (people_count is null or people_count > 0),
  assistance_types text[] not null default '{}',
  latitude double precision not null,
  longitude double precision not null,
  address text not null,
  status text not null default 'active',
  assigned_ngo_id uuid references public.profiles(id) on delete set null,
  assigned_volunteer_id uuid references public.profiles(id) on delete set null,
  reported_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_community_reports_assistance_types check (
    cardinality(assistance_types) > 0
    and assistance_types <@ array[
      'Food',
      'Water',
      'Clothes',
      'Essentials',
      'General Assistance'
    ]::text[]
  ),
  constraint chk_community_reports_status check (
    status in ('active', 'matched', 'in_progress', 'completed', 'cancelled')
  )
);

create index if not exists idx_community_reports_status on public.community_reports(status);
create index if not exists idx_community_reports_reporter on public.community_reports(reporter_id);
create index if not exists idx_community_reports_reported_at on public.community_reports(reported_at desc);

drop trigger if exists trg_community_reports_updated_at on public.community_reports;
create trigger trg_community_reports_updated_at
  before update on public.community_reports
  for each row execute function public.set_updated_at();

create or replace function public.handle_community_report_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.report_code is null or btrim(new.report_code) = '' then
    new.report_code := 'CH-' || lpad(nextval('public.community_report_code_seq')::text, 3, '0');
  end if;
  if new.reported_at is null then
    new.reported_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_community_reports_insert on public.community_reports;
create trigger trg_community_reports_insert
  before insert on public.community_reports
  for each row execute function public.handle_community_report_insert();

create or replace function public.enforce_community_report_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.reporter_id <> old.reporter_id then
    raise exception 'Cannot transfer community report ownership.';
  end if;

  if new.report_code is distinct from old.report_code then
    raise exception 'Cannot modify community report code.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_community_reports_enforce_update on public.community_reports;
create trigger trg_community_reports_enforce_update
  before update on public.community_reports
  for each row execute function public.enforce_community_report_update();

-- 2. EXTEND FOOD LISTINGS FOR DISTRIBUTION TYPE & QUANTITY TRACKING
alter table public.food_listings
  add column if not exists distribution_type text not null default 'open_to_all',
  add column if not exists allocated_quantity integer not null default 0,
  add column if not exists available_quantity integer;

alter table public.food_listings
  drop constraint if exists chk_food_listings_distribution_type;
alter table public.food_listings
  add constraint chk_food_listings_distribution_type
  check (distribution_type in ('community_care', 'open_to_all'));

alter table public.food_listings
  drop constraint if exists chk_food_listings_allocated_quantity;
alter table public.food_listings
  add constraint chk_food_listings_allocated_quantity
  check (allocated_quantity >= 0);

-- Ensure SQL Editor (postgres) and service_role migrations can backfill food_listings
create or replace function public.enforce_food_listing_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role'
     or current_user in ('postgres', 'supabase_admin')
     or public.is_admin() then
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

update public.food_listings
set available_quantity = greatest(0, servings_estimate - coalesce(allocated_quantity, 0))
where available_quantity is null;

create index if not exists idx_food_listings_distribution_type
  on public.food_listings(distribution_type, status);

create or replace function public.sync_food_listing_quantities()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.allocated_quantity := coalesce(new.allocated_quantity, 0);
  if new.allocated_quantity < 0 then
    raise exception using errcode = '23514', message = 'Allocated quantity cannot be negative.';
  end if;
  if new.allocated_quantity > new.servings_estimate then
    raise exception using errcode = '23514', message = 'Allocated quantity cannot exceed total servings estimate.';
  end if;
  new.available_quantity := greatest(0, new.servings_estimate - new.allocated_quantity);
  return new;
end;
$$;

drop trigger if exists trg_food_listings_sync_quantities on public.food_listings;
create trigger trg_food_listings_sync_quantities
  before insert or update on public.food_listings
  for each row execute function public.sync_food_listing_quantities();

-- 3. COMMUNITY FOOD ALLOCATIONS TABLE
create table if not exists public.community_food_allocations (
  id uuid primary key default gen_random_uuid(),
  food_listing_id uuid not null references public.food_listings(id) on delete cascade,
  community_report_id uuid not null references public.community_reports(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  ngo_id uuid references public.profiles(id) on delete set null,
  volunteer_id uuid references public.profiles(id) on delete set null,
  allocated_quantity integer not null check (allocated_quantity > 0),
  allocation_status text not null default 'allocated',
  delivery_mode text not null default 'volunteer',
  food_request_id uuid references public.food_requests(id) on delete set null,
  delivery_verification_photo_path text,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  verified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_community_food_allocations_listing_report unique (food_listing_id, community_report_id),
  constraint chk_community_food_allocations_status check (
    allocation_status in (
      'allocated',
      'ngo_accepted',
      'rider_assigned',
      'picked_up',
      'delivered',
      'completed',
      'cancelled'
    )
  ),
  constraint chk_community_food_allocations_delivery_mode check (
    delivery_mode in ('volunteer', 'self_pickup')
  )
);

create index if not exists idx_community_allocations_listing
  on public.community_food_allocations(food_listing_id);
create index if not exists idx_community_allocations_report
  on public.community_food_allocations(community_report_id);
create index if not exists idx_community_allocations_ngo
  on public.community_food_allocations(ngo_id);
create index if not exists idx_community_allocations_volunteer
  on public.community_food_allocations(volunteer_id);

drop trigger if exists trg_community_allocations_updated_at on public.community_food_allocations;
create trigger trg_community_allocations_updated_at
  before update on public.community_food_allocations
  for each row execute function public.set_updated_at();

-- Link food_requests back to community_food_allocations when coordinated
alter table public.food_requests
  add column if not exists community_allocation_id uuid references public.community_food_allocations(id) on delete set null;

create index if not exists idx_food_requests_community_allocation
  on public.food_requests(community_allocation_id);

-- 4. GRANTS & ROW LEVEL SECURITY
grant select, insert, update, delete on public.community_reports to authenticated;
grant select, insert, update, delete on public.community_food_allocations to authenticated;
grant usage, select on sequence public.community_report_code_seq to authenticated;

alter table public.community_reports enable row level security;
alter table public.community_food_allocations enable row level security;

-- Update food_listings SELECT policy so Community Care batches are NEVER exposed publicly
drop policy if exists "Public can view available or active listings" on public.food_listings;
create policy "Public can view available or active listings"
  on public.food_listings for select
  using (
    (
      distribution_type = 'open_to_all'
      and (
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
      )
    )
    or (
      distribution_type = 'community_care'
      and auth.uid() is not null
      and (
        provider_id = auth.uid()
        or public.is_admin()
        or (public.current_user_role() = 'ngo' and public.is_verified_user())
        or (public.has_capability('volunteer') and public.current_user_verification_status() <> 'rejected')
        or exists (
          select 1 from public.food_requests r
          where r.listing_id = id and r.ngo_id = auth.uid()
        )
        or exists (
          select 1 from public.delivery_tasks d
          where d.listing_id = id and d.volunteer_id = auth.uid()
        )
      )
    )
  );

-- Community Reports RLS
drop policy if exists "Authorized FoodBridge users can view community reports" on public.community_reports;
create policy "Authorized FoodBridge users can view community reports"
  on public.community_reports for select
  to authenticated
  using (
    public.is_admin()
    or reporter_id = auth.uid()
    or (public.has_capability('volunteer') and public.current_user_verification_status() <> 'rejected')
    or (public.has_capability('provider') and public.is_verified_user())
    or (public.current_user_role() = 'ngo' and public.is_verified_user())
  );

drop policy if exists "Riding Saviours can create community reports" on public.community_reports;
create policy "Riding Saviours can create community reports"
  on public.community_reports for insert
  to authenticated
  with check (
    reporter_id = auth.uid()
    and public.has_capability('volunteer')
    and public.current_user_verification_status() <> 'rejected'
  );

drop policy if exists "Admins or reporter can update community reports" on public.community_reports;
create policy "Admins or reporter can update community reports"
  on public.community_reports for update
  to authenticated
  using (
    public.is_admin()
    or (
      reporter_id = auth.uid()
      and public.has_capability('volunteer')
      and status in ('active', 'matched')
    )
  )
  with check (
    public.is_admin()
    or (
      reporter_id = auth.uid()
      and public.has_capability('volunteer')
    )
  );

drop policy if exists "Admins can delete community reports" on public.community_reports;
create policy "Admins can delete community reports"
  on public.community_reports for delete
  to authenticated
  using (public.is_admin());

-- Community Food Allocations RLS
drop policy if exists "Authorized participants can view community allocations" on public.community_food_allocations;
create policy "Authorized participants can view community allocations"
  on public.community_food_allocations for select
  to authenticated
  using (
    public.is_admin()
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
    or (public.current_user_role() = 'ngo' and public.is_verified_user())
    or (public.has_capability('volunteer') and public.current_user_verification_status() <> 'rejected')
  );

drop policy if exists "Providers can insert community allocations for own batches" on public.community_food_allocations;
create policy "Providers can insert community allocations for own batches"
  on public.community_food_allocations for insert
  to authenticated
  with check (
    provider_id = auth.uid()
    and public.has_capability('provider')
    and public.is_verified_user()
    and exists (
      select 1 from public.food_listings l
      where l.id = food_listing_id
        and l.provider_id = auth.uid()
        and l.distribution_type = 'community_care'
    )
  );

drop policy if exists "Authorized participants can update community allocations" on public.community_food_allocations;
create policy "Authorized participants can update community allocations"
  on public.community_food_allocations for update
  to authenticated
  using (
    public.is_admin()
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
  );

-- 5. PRIVATE STORAGE BUCKET FOR COMMUNITY REPORT PHOTOS
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'community-reports',
  'community-reports',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create or replace function public.can_access_community_report_object(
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
  folder_uid uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  if array_length(parts, 1) < 2 then
    return false;
  end if;

  begin
    folder_uid := parts[1]::uuid;
  exception when others then
    return false;
  end;

  if operation = 'select' then
    return public.is_admin()
      or folder_uid = auth.uid()
      or (public.has_capability('volunteer') and public.current_user_verification_status() <> 'rejected')
      or (public.has_capability('provider') and public.is_verified_user())
      or (public.current_user_role() = 'ngo' and public.is_verified_user());
  end if;

  if operation in ('insert', 'update') then
    return folder_uid = auth.uid()
      and public.has_capability('volunteer')
      and public.current_user_verification_status() <> 'rejected';
  end if;

  if operation = 'delete' then
    return public.is_admin() or folder_uid = auth.uid();
  end if;

  return false;
end;
$$;

grant execute on function public.can_access_community_report_object(text, text) to authenticated;

drop policy if exists "Authorized users can view community report images" on storage.objects;
create policy "Authorized users can view community report images"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'community-reports'
    and public.can_access_community_report_object(name, 'select')
  );

drop policy if exists "Riding Saviours can upload community report images" on storage.objects;
create policy "Riding Saviours can upload community report images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'community-reports'
    and public.can_access_community_report_object(name, 'insert')
  );

drop policy if exists "Admins or owner can delete community report images" on storage.objects;
create policy "Admins or owner can delete community report images"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'community-reports'
    and public.can_access_community_report_object(name, 'delete')
  );

-- 6. TRUSTED RPCs FOR COMMUNITY CARE ALLOCATIONS & COORDINATION
create or replace function public.create_community_care_allocations(
  p_listing_id uuid,
  p_allocations jsonb
)
returns setof public.community_food_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_listing public.food_listings;
  v_item jsonb;
  v_report public.community_reports;
  v_qty integer;
  v_total_new integer := 0;
  v_alloc public.community_food_allocations;
  v_ngo record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_listing
  from public.food_listings
  where id = p_listing_id
  for update;

  if v_listing.id is null then
    raise exception 'Food batch not found.';
  end if;

  if v_listing.provider_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the batch owner can allocate Community Care reports.';
  end if;

  if v_listing.distribution_type <> 'community_care' then
    raise exception 'Allocations are only allowed for Community Care food batches.';
  end if;

  if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'Select at least one Community Help report.';
  end if;

  for v_item in select * from jsonb_array_elements(p_allocations)
  loop
    v_qty := coalesce((v_item->>'allocated_quantity')::integer, 0);
    if v_qty <= 0 then
      raise exception 'Allocated quantity for each report must be greater than zero.';
    end if;
    v_total_new := v_total_new + v_qty;
  end loop;

  if v_total_new > coalesce(v_listing.available_quantity, v_listing.servings_estimate) then
    raise exception 'Requested allocation (% servings) exceeds available batch quantity (% servings).',
      v_total_new, coalesce(v_listing.available_quantity, v_listing.servings_estimate);
  end if;

  for v_item in select * from jsonb_array_elements(p_allocations)
  loop
    select * into v_report
    from public.community_reports
    where id = (v_item->>'community_report_id')::uuid
    for update;

    if v_report.id is null then
      raise exception 'Community Help report not found.';
    end if;

    if v_report.status <> 'active'
       or exists (
         select 1 from public.community_food_allocations a
         where a.community_report_id = v_report.id
           and a.allocation_status <> 'cancelled'
       ) then
      raise exception 'Report % already has an offered food batch and is locked.',
        coalesce(v_report.report_code, v_report.id::text);
    end if;

    v_qty := (v_item->>'allocated_quantity')::integer;

    insert into public.community_food_allocations (
      food_listing_id,
      community_report_id,
      provider_id,
      allocated_quantity,
      allocation_status
    )
    values (
      v_listing.id,
      v_report.id,
      v_listing.provider_id,
      v_qty,
      'allocated'
    )
    returning * into v_alloc;

    update public.community_reports
    set status = case when status = 'active' then 'matched' else status end
    where id = v_report.id;

    -- Notify the Riding Saviour who filed the report
    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_report.reporter_id,
      'community_care_available',
      'Community Care Food Matched',
      format(
        '%s reserved %s servings from "%s" for Community Help report %s.',
        coalesce((select organization_name from public.profiles where id = v_listing.provider_id), 'A verified provider'),
        v_qty,
        v_listing.title,
        coalesce(v_report.report_code, left(v_report.id::text, 8))
      )
    );

    return next v_alloc;
  end loop;

  update public.food_listings
  set
    allocated_quantity = coalesce(allocated_quantity, 0) + v_total_new,
    status = case
      when (servings_estimate - (coalesce(allocated_quantity, 0) + v_total_new)) <= 0 then 'reserved'::public.listing_status
      else status
    end
  where id = v_listing.id;

  -- Notify verified NGOs that Community Care allocations are ready for coordination
  for v_ngo in
    select id from public.profiles
    where role = 'ngo' and verification_status = 'verified'
  loop
    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_ngo.id,
      'community_care_ngo_alert',
      'Community Care Batch Available for Coordination',
      format(
        'Community Care batch "%s" (%s servings allocated across %s report(s)) is ready for NGO coordination.',
        v_listing.title,
        v_total_new,
        jsonb_array_length(p_allocations)
      )
    );
  end loop;

  if (coalesce(v_listing.available_quantity, v_listing.servings_estimate) - v_total_new) <= 0 then
    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_listing.provider_id,
      'community_care_fully_allocated',
      'Community Care Batch Fully Allocated',
      format('Your batch "%s" is now fully allocated to selected Community Help reports.', v_listing.title)
    );
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    auth.uid(),
    'community_care_allocated',
    'food_listing',
    v_listing.id,
    format('Allocated %s servings from "%s" across %s Community Help report(s).', v_total_new, v_listing.title, jsonb_array_length(p_allocations))
  );

  return;
end;
$$;

grant execute on function public.create_community_care_allocations(uuid, jsonb) to authenticated;

-- NGO accepts responsibility & coordinates Community Care allocation
create or replace function public.ngo_coordinate_community_care(
  p_allocation_id uuid,
  p_delivery_mode text default 'volunteer',
  p_notes text default null
)
returns public.community_food_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc public.community_food_allocations;
  v_listing public.food_listings;
  v_report public.community_reports;
  v_request public.food_requests;
  v_ngo_name text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if public.current_user_role() <> 'ngo' or not public.is_verified_user() then
    raise exception 'Only verified NGOs can coordinate Community Care assistance.';
  end if;

  if p_delivery_mode not in ('volunteer', 'self_pickup') then
    raise exception 'Invalid delivery mode.';
  end if;

  select * into v_alloc
  from public.community_food_allocations
  where id = p_allocation_id
  for update;

  if v_alloc.id is null then
    raise exception 'Community Care allocation not found.';
  end if;

  if v_alloc.allocation_status <> 'allocated' or v_alloc.ngo_id is not null then
    raise exception 'This Community Care allocation has already been coordinated.';
  end if;

  select * into v_listing from public.food_listings where id = v_alloc.food_listing_id;
  select * into v_report from public.community_reports where id = v_alloc.community_report_id;
  select coalesce(organization_name, full_name) into v_ngo_name from public.profiles where id = auth.uid();

  insert into public.food_requests (
    listing_id,
    ngo_id,
    requested_servings,
    delivery_preference,
    status,
    ngo_notes,
    provider_response_note,
    pickup_status,
    community_allocation_id
  )
  values (
    v_alloc.food_listing_id,
    auth.uid(),
    v_alloc.allocated_quantity,
    p_delivery_mode,
    'approved',
    coalesce(p_notes, format('Community Care coordination for report %s', coalesce(v_report.report_code, ''))),
    'Auto-approved via Community Care allocation',
    case when p_delivery_mode = 'self_pickup' then 'pending_pickup' else null end,
    v_alloc.id
  )
  returning * into v_request;

  if p_delivery_mode = 'volunteer' then
    insert into public.delivery_tasks (
      listing_id,
      request_id,
      provider_id,
      ngo_id,
      status,
      delivery_status,
      image_comparison_status,
      delivery_notes
    )
    values (
      v_alloc.food_listing_id,
      v_request.id,
      v_alloc.provider_id,
      auth.uid(),
      'awaiting_volunteer',
      'Pending',
      'Pending',
      format('Community Care delivery for %s (%s)', coalesce(v_report.report_code, 'Report'), v_report.address)
    );
  end if;

  update public.community_food_allocations
  set
    ngo_id = auth.uid(),
    delivery_mode = p_delivery_mode,
    food_request_id = v_request.id,
    allocation_status = 'ngo_accepted',
    notes = coalesce(p_notes, notes)
  where id = v_alloc.id
  returning * into v_alloc;

  update public.community_reports
  set
    assigned_ngo_id = auth.uid(),
    status = 'in_progress'
  where id = v_report.id;

  -- Notify Provider and Reporter
  insert into public.notifications (recipient_id, type, title, message)
  values (
    v_alloc.provider_id,
    'community_care_ngo_accepted',
    'NGO Accepted Community Care Coordination',
    format('%s accepted coordination (%s) for report %s.', v_ngo_name, p_delivery_mode, coalesce(v_report.report_code, ''))
  );

  if v_report.reporter_id <> v_alloc.provider_id then
    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_report.reporter_id,
      'community_care_ngo_accepted',
      'NGO Coordinating Your Report',
      format('%s accepted assistance for report %s.', v_ngo_name, coalesce(v_report.report_code, ''))
    );
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    auth.uid(),
    'community_care_ngo_accepted',
    'community_food_allocation',
    v_alloc.id,
    format('%s accepted Community Care allocation for %s (%s).', v_ngo_name, coalesce(v_report.report_code, 'Report'), p_delivery_mode)
  );

  return v_alloc;
end;
$$;

grant execute on function public.ngo_coordinate_community_care(uuid, text, text) to authenticated;

-- Admin update community report status
create or replace function public.admin_update_community_report_status(
  p_report_id uuid,
  p_status text
)
returns public.community_reports
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.community_reports;
begin
  if not public.is_admin() then
    raise exception 'Only admins can update Community Help report status.';
  end if;

  update public.community_reports
  set
    status = p_status,
    completed_at = case when p_status = 'completed' then now() else completed_at end
  where id = p_report_id
  returning * into v_report;

  if v_report.id is null then
    raise exception 'Community Help report not found.';
  end if;

  if p_status = 'completed' then
    update public.community_food_allocations
    set allocation_status = 'completed'
    where community_report_id = p_report_id
      and allocation_status <> 'cancelled';

    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_report.reporter_id,
      'community_report_completed',
      'Community Help Report Completed',
      format('Report %s has been marked completed.', coalesce(v_report.report_code, ''))
    );
  end if;

  return v_report;
end;
$$;

grant execute on function public.admin_update_community_report_status(uuid, text) to authenticated;

-- Sync delivery_tasks & food_requests changes back to community_food_allocations & community_reports
create or replace function public.sync_community_allocation_from_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc public.community_food_allocations;
  v_next_alloc_status text;
  v_report_code text;
  v_reporter_id uuid;
begin
  select a.* into v_alloc
  from public.community_food_allocations a
  join public.food_requests r on r.community_allocation_id = a.id
  where r.id = new.request_id;

  if v_alloc.id is null then
    return new;
  end if;

  v_next_alloc_status := case
    when new.delivery_status = 'Verified' then 'completed'
    when new.delivery_status = 'Delivered' then 'delivered'
    when new.delivery_status = 'Picked Up' then 'picked_up'
    when new.volunteer_id is not null then 'rider_assigned'
    else v_alloc.allocation_status
  end;

  update public.community_food_allocations
  set
    volunteer_id = coalesce(new.volunteer_id, volunteer_id),
    allocation_status = v_next_alloc_status
  where id = v_alloc.id;

  if new.volunteer_id is not null and old.volunteer_id is null then
    update public.community_reports
    set assigned_volunteer_id = new.volunteer_id
    where id = v_alloc.community_report_id;

    insert into public.notifications (recipient_id, delivery_id, type, title, message)
    values (
      new.volunteer_id,
      new.id,
      'community_care_rider_assigned',
      'Community Care Delivery Assigned',
      format('You claimed Community Care delivery %s.', coalesce(new.delivery_code, ''))
    );
  end if;

  if new.delivery_status in ('Delivered', 'Verified') and old.delivery_status is distinct from new.delivery_status then
    select report_code, reporter_id into v_report_code, v_reporter_id
    from public.community_reports
    where id = v_alloc.community_report_id;

    if new.delivery_status = 'Verified' then
      update public.community_reports
      set status = 'completed', completed_at = now()
      where id = v_alloc.community_report_id;
    end if;

    if v_reporter_id is not null then
      insert into public.notifications (recipient_id, delivery_id, type, title, message)
      values (
        v_reporter_id,
        new.id,
        'community_care_delivered',
        'Community Care Food Delivered',
        format('Food assistance for report %s has been %s.', coalesce(v_report_code, ''), lower(new.delivery_status))
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_delivery_tasks_sync_community_allocation on public.delivery_tasks;
create trigger trg_delivery_tasks_sync_community_allocation
  after update on public.delivery_tasks
  for each row execute function public.sync_community_allocation_from_delivery();

create or replace function public.sync_community_allocation_from_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report_code text;
  v_reporter_id uuid;
  v_alloc public.community_food_allocations;
begin
  if new.community_allocation_id is null then
    return new;
  end if;

  if new.status = 'completed' and old.status is distinct from 'completed' then
    update public.community_food_allocations
    set allocation_status = 'completed'
    where id = new.community_allocation_id
    returning * into v_alloc;

    if v_alloc.id is not null then
      update public.community_reports
      set status = 'completed', completed_at = now()
      where id = v_alloc.community_report_id
      returning report_code, reporter_id into v_report_code, v_reporter_id;

      if v_reporter_id is not null then
        insert into public.notifications (recipient_id, type, title, message)
        values (
          v_reporter_id,
          'community_care_delivered',
          'Community Care Assistance Completed',
          format('Self-pickup assistance for report %s is completed.', coalesce(v_report_code, ''))
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_food_requests_sync_community_allocation on public.food_requests;
create trigger trg_food_requests_sync_community_allocation
  after update on public.food_requests
  for each row execute function public.sync_community_allocation_from_request();

-- 7. ENABLE REALTIME FOR COMMUNITY TABLES
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'community_reports'
    ) then
      alter publication supabase_realtime add table public.community_reports;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'community_food_allocations'
    ) then
      alter publication supabase_realtime add table public.community_food_allocations;
    end if;
  end if;
end $$;

-- Idempotent additive columns for direct Rider delivery & photo verification
alter table public.community_food_allocations
  add column if not exists delivery_verification_photo_path text,
  add column if not exists picked_up_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists verified_at timestamptz;

-- Riding Saviour claims a Community Care allocation directly from Provider
create or replace function public.claim_community_care_allocation(
  p_allocation_id uuid
)
returns public.community_food_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc public.community_food_allocations;
  v_report public.community_reports;
  v_rider_name text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if not public.has_capability('volunteer') or public.current_user_verification_status() = 'rejected' then
    raise exception 'Only active Riding Saviours can claim Community Care deliveries.';
  end if;

  select * into v_alloc
  from public.community_food_allocations
  where id = p_allocation_id
  for update;

  if v_alloc.id is null then
    raise exception 'Community Care allocation not found.';
  end if;

  if v_alloc.allocation_status <> 'allocated' or v_alloc.volunteer_id is not null then
    raise exception 'This Community Care delivery has already been claimed.';
  end if;

  select * into v_report from public.community_reports where id = v_alloc.community_report_id;
  select full_name into v_rider_name from public.profiles where id = auth.uid();

  update public.community_food_allocations
  set
    volunteer_id = auth.uid(),
    allocation_status = 'rider_assigned'
  where id = v_alloc.id
  returning * into v_alloc;

  update public.community_reports
  set
    assigned_volunteer_id = auth.uid(),
    status = 'in_progress'
  where id = v_alloc.community_report_id;

  insert into public.notifications (recipient_id, type, title, message)
  values (
    v_alloc.provider_id,
    'community_care_rider_assigned',
    'Riding Saviour Claimed Community Care Pickup',
    format('%s claimed pickup for report %s.', coalesce(v_rider_name, 'A Riding Saviour'), coalesce(v_report.report_code, ''))
  );

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    auth.uid(),
    'community_care_rider_claimed',
    'community_food_allocation',
    v_alloc.id,
    format('%s claimed Community Care delivery for %s.', coalesce(v_rider_name, 'Riding Saviour'), coalesce(v_report.report_code, 'report'))
  );

  return v_alloc;
end;
$$;

grant execute on function public.claim_community_care_allocation(uuid) to authenticated;

-- Riding Saviour marks Community Care batch picked up from Provider
create or replace function public.pickup_community_care_allocation(
  p_allocation_id uuid
)
returns public.community_food_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc public.community_food_allocations;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_alloc
  from public.community_food_allocations
  where id = p_allocation_id
  for update;

  if v_alloc.id is null then
    raise exception 'Community Care allocation not found.';
  end if;

  if v_alloc.volunteer_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the assigned Riding Saviour can mark this batch as picked up.';
  end if;

  if v_alloc.allocation_status <> 'rider_assigned' then
    raise exception 'Allocation must be claimed before marking picked up.';
  end if;

  update public.community_food_allocations
  set
    allocation_status = 'picked_up',
    picked_up_at = now()
  where id = v_alloc.id
  returning * into v_alloc;

  update public.food_listings
  set status = 'in_transit'
  where id = v_alloc.food_listing_id
    and status in ('available', 'reserved');

  return v_alloc;
end;
$$;

grant execute on function public.pickup_community_care_allocation(uuid) to authenticated;

-- Riding Saviour submits live camera verification photo upon delivering to reported people
create or replace function public.verify_community_care_delivery(
  p_allocation_id uuid,
  p_photo_path text,
  p_notes text default null
)
returns public.community_food_allocations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc public.community_food_allocations;
  v_report public.community_reports;
  v_pending_count integer;
  v_listing public.food_listings;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_photo_path is null or btrim(p_photo_path) = '' then
    raise exception 'A live delivery verification photograph is required.';
  end if;

  select * into v_alloc
  from public.community_food_allocations
  where id = p_allocation_id
  for update;

  if v_alloc.id is null then
    raise exception 'Community Care allocation not found.';
  end if;

  if v_alloc.volunteer_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the assigned Riding Saviour can verify this delivery.';
  end if;

  if v_alloc.allocation_status <> 'picked_up' then
    raise exception 'Batch must be marked picked up before verifying delivery.';
  end if;

  update public.community_food_allocations
  set
    allocation_status = 'completed',
    delivery_verification_photo_path = p_photo_path,
    delivered_at = now(),
    verified_at = now(),
    notes = coalesce(nullif(btrim(p_notes), ''), notes)
  where id = v_alloc.id
  returning * into v_alloc;

  update public.community_reports
  set
    status = 'completed',
    completed_at = now()
  where id = v_alloc.community_report_id
  returning * into v_report;

  select count(*) into v_pending_count
  from public.community_food_allocations
  where food_listing_id = v_alloc.food_listing_id
    and allocation_status not in ('completed', 'cancelled');

  select * into v_listing from public.food_listings where id = v_alloc.food_listing_id;

  if v_pending_count = 0 and coalesce(v_listing.available_quantity, 0) <= 0 then
    update public.food_listings
    set status = 'completed'
    where id = v_alloc.food_listing_id;
  end if;

  insert into public.notifications (recipient_id, type, title, message)
  values (
    v_alloc.provider_id,
    'community_care_delivered',
    'Community Care Delivery Verified',
    format('Food for report %s was delivered and verified with live photo.', coalesce(v_report.report_code, ''))
  );

  if v_report.reporter_id <> v_alloc.provider_id then
    insert into public.notifications (recipient_id, type, title, message)
    values (
      v_report.reporter_id,
      'community_care_delivered',
      'Community Care Delivery Verified',
      format('Assistance for report %s has been delivered and verified.', coalesce(v_report.report_code, ''))
    );
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    auth.uid(),
    'community_care_delivery_verified',
    'community_food_allocation',
    v_alloc.id,
    format('Verified Community Care delivery for report %s with live photo.', coalesce(v_report.report_code, ''))
  );

  return v_alloc;
end;
$$;

grant execute on function public.verify_community_care_delivery(uuid, text, text) to authenticated;

  -- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
