-- =============================================================================
-- FoodBridge — Location-Based 10 KM NGO Visibility, Rider Priority Notifications
-- & Atomic Batch Locking
-- Migration: 20261214_location_visibility_priority_locking.sql
-- =============================================================================

-- 1. HAVERSINE DISTANCE HELPER (KM)
create or replace function public.haversine_distance_km(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
returns double precision
language plpgsql
immutable
as $$
declare
  r constant double precision := 6371.0;
  dlat double precision;
  dlon double precision;
  a double precision;
  c double precision;
begin
  if lat1 is null or lon1 is null or lat2 is null or lon2 is null then
    return null;
  end if;
  if lat1 < -90 or lat1 > 90 or lat2 < -90 or lat2 > 90
     or lon1 < -180 or lon1 > 180 or lon2 < -180 or lon2 > 180 then
    return null;
  end if;

  dlat := radians(lat2 - lat1);
  dlon := radians(lon2 - lon1);
  a := power(sin(dlat / 2.0), 2)
       + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(dlon / 2.0), 2);
  a := least(1.0, greatest(0.0, a));
  c := 2.0 * asin(sqrt(a));
  return r * c;
end;
$$;

grant execute on function public.haversine_distance_km(double precision, double precision, double precision, double precision) to anon, authenticated;

-- Geospatial index on food_listings & profiles coordinates
create index if not exists idx_food_listings_coords
  on public.food_listings(latitude, longitude)
  where status in ('available', 'requested');

create index if not exists idx_profiles_role_coords
  on public.profiles(role, verification_status, latitude, longitude);

-- 2. NGO 10 KM INCLUSIVE VISIBILITY HELPER & RLS
create or replace function public.can_ngo_view_listing(
  p_listing_id uuid,
  p_listing_lat double precision,
  p_listing_lng double precision,
  p_listing_status public.listing_status,
  p_listing_dist_type text,
  p_listing_provider_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ngo_lat double precision;
  v_ngo_lng double precision;
  v_dist double precision;
begin
  if v_uid is null then
    return false;
  end if;

  -- Own listing or already involved NGO can always see
  if p_listing_provider_id = v_uid then
    return true;
  end if;

  if exists (
    select 1 from public.food_requests r
    where r.listing_id = p_listing_id and r.ngo_id = v_uid
  ) then
    return true;
  end if;

  -- Locked, non-available, or non-open_to_all batches are hidden from other NGOs
  if p_listing_status <> 'available' or coalesce(p_listing_dist_type, 'open_to_all') <> 'open_to_all' then
    return false;
  end if;

  select latitude, longitude
  into v_ngo_lat, v_ngo_lng
  from public.profiles
  where id = v_uid;

  v_dist := public.haversine_distance_km(p_listing_lat, p_listing_lng, v_ngo_lat, v_ngo_lng);
  if v_dist is null then
    return false;
  end if;

  -- Inclusive 10.0 KM limit
  return round(v_dist::numeric, 3) <= 10.000;
end;
$$;

grant execute on function public.can_ngo_view_listing(uuid, double precision, double precision, public.listing_status, text, uuid) to authenticated;

drop policy if exists "Public can view available or active listings" on public.food_listings;
create policy "Public can view available or active listings"
  on public.food_listings for select
  using (
    (
      coalesce(distribution_type, 'open_to_all') = 'open_to_all'
      and (
        (
          auth.uid() is not null
          and public.current_user_role() = 'ngo'
          and public.can_ngo_view_listing(
            id,
            latitude,
            longitude,
            status,
            coalesce(distribution_type, 'open_to_all'),
            provider_id
          )
        )
        or (
          (auth.uid() is null or public.current_user_role() <> 'ngo')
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

-- 3. ATOMIC BATCH LOCKING & SINGLE ACTIVE REQUEST ENFORCEMENT
create unique index if not exists uq_food_requests_one_active_per_listing
  on public.food_requests(listing_id)
  where status in ('pending', 'approved', 'in_transit');

drop policy if exists "Verified NGOs can create requests" on public.food_requests;
create policy "Verified NGOs can create requests"
  on public.food_requests for insert
  to authenticated
  with check (
    ngo_id = auth.uid()
    and public.current_user_role() = 'ngo'
    and public.is_verified_user()
    and exists (
      select 1
      from public.food_listings l
      join public.profiles p on p.id = auth.uid()
      where l.id = listing_id
        and l.status = 'available'
        and coalesce(l.distribution_type, 'open_to_all') = 'open_to_all'
        and l.provider_id <> auth.uid()
        and round(public.haversine_distance_km(l.latitude, l.longitude, p.latitude, p.longitude)::numeric, 3) <= 10.000
    )
  );

create or replace function public.request_food_batch(
  p_listing_id uuid,
  p_requested_servings integer,
  p_delivery_preference text default 'volunteer',
  p_ngo_notes text default null
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ngo public.profiles;
  v_listing public.food_listings;
  v_dist double precision;
  v_req public.food_requests;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_ngo
  from public.profiles
  where id = v_uid;

  if v_ngo.id is null or v_ngo.role <> 'ngo' then
    raise exception 'Only NGO accounts can request surplus food batches.';
  end if;

  if v_ngo.verification_status <> 'verified' then
    raise exception 'Your NGO must be verified by an administrator before requesting food.';
  end if;

  if p_delivery_preference not in ('volunteer', 'self_pickup') then
    raise exception 'Invalid delivery preference.';
  end if;

  -- Lock listing row atomically to prevent concurrent double-booking
  select * into v_listing
  from public.food_listings
  where id = p_listing_id
  for update;

  if v_listing.id is null then
    raise exception 'Surplus food batch not found.';
  end if;

  if v_listing.provider_id = v_uid then
    raise exception 'You cannot request your own surplus food batch.';
  end if;

  if coalesce(v_listing.distribution_type, 'open_to_all') <> 'open_to_all' then
    raise exception 'This batch is reserved for Community Care and cannot be requested here.';
  end if;

  if v_listing.expires_at <= now() then
    raise exception 'This surplus batch has expired and is no longer available.';
  end if;

  if v_listing.status <> 'available' then
    raise exception 'This surplus batch has already been requested and is no longer available.';
  end if;

  if exists (
    select 1 from public.food_requests
    where listing_id = p_listing_id
      and status in ('pending', 'approved', 'in_transit')
  ) then
    raise exception 'This surplus batch has already been requested and is no longer available.';
  end if;

  v_dist := public.haversine_distance_km(
    v_listing.latitude,
    v_listing.longitude,
    v_ngo.latitude,
    v_ngo.longitude
  );
  if v_dist is null then
    raise exception 'Please set a valid NGO location in your profile before requesting food.';
  end if;

  if round(v_dist::numeric, 3) > 10.000 then
    raise exception 'This surplus batch is %.1f km away, which is outside the 10 km NGO radius.', v_dist;
  end if;

  if p_requested_servings is null or p_requested_servings <= 0 or p_requested_servings > v_listing.servings_estimate then
    raise exception 'Requested servings must be between 1 and %.', v_listing.servings_estimate;
  end if;

  insert into public.food_requests (
    listing_id,
    ngo_id,
    requested_servings,
    delivery_preference,
    ngo_notes,
    status
  )
  values (
    p_listing_id,
    v_uid,
    p_requested_servings,
    p_delivery_preference,
    nullif(btrim(p_ngo_notes), ''),
    'pending'
  )
  returning * into v_req;

  update public.food_listings
  set status = 'requested'
  where id = p_listing_id;

  -- Notify Provider
  insert into public.notifications (recipient_id, type, title, message, listing_id, distance_km)
  values (
    v_listing.provider_id,
    'ngo_request_received',
    'New NGO Food Request',
    format(
      '%s (%s km away) requested %s servings of "%s". Batch is now locked.',
      coalesce(v_ngo.organization_name, v_ngo.full_name),
      round(v_dist::numeric, 1),
      p_requested_servings,
      v_listing.title
    ),
    v_listing.id,
    round(v_dist::numeric, 1)
  );

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    v_uid,
    'request_created',
    'food_request',
    v_req.id,
    format(
      '%s requested %s servings of "%s" (%s km away). Batch locked.',
      coalesce(v_ngo.organization_name, v_ngo.full_name),
      p_requested_servings,
      v_listing.title,
      round(v_dist::numeric, 1)
    )
  );

  return v_req;
end;
$$;

grant execute on function public.request_food_batch(uuid, integer, text, text) to authenticated;

-- Controlled cancellation RPC for NGOs
create or replace function public.cancel_food_request(
  p_request_id uuid
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.food_requests;
  v_listing public.food_listings;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_req
  from public.food_requests
  where id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'Request not found.';
  end if;

  if v_req.ngo_id <> v_uid and not public.is_admin() then
    raise exception 'Only the requesting NGO or an admin can cancel this request.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Only pending requests can be cancelled.';
  end if;

  update public.food_requests
  set status = 'cancelled'
  where id = p_request_id
  returning * into v_req;

  select * into v_listing
  from public.food_listings
  where id = v_req.listing_id
  for update;

  if v_listing.id is not null
     and v_listing.status = 'requested'
     and v_listing.expires_at > now()
     and not exists (
       select 1 from public.food_requests
       where listing_id = v_listing.id
         and status in ('pending', 'approved', 'in_transit')
     ) then
    update public.food_listings
    set status = 'available'
    where id = v_listing.id;
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (
    v_uid,
    'request_cancelled',
    'food_request',
    v_req.id,
    format('Cancelled food request for listing %s.', coalesce(v_listing.title, v_req.listing_id::text))
  );

  return v_req;
end;
$$;

grant execute on function public.cancel_food_request(uuid) to authenticated;

-- 4. NOTIFICATIONS EXTENSIONS & RIDER PRIORITY TRIGGER
alter table public.notifications
  add column if not exists listing_id uuid references public.food_listings(id) on delete cascade,
  add column if not exists distance_km numeric(6, 2),
  add column if not exists priority_rank integer;

create unique index if not exists uq_notifications_rider_listing
  on public.notifications(recipient_id, listing_id)
  where type = 'nearby_surplus_priority' and listing_id is not null;

create or replace function public.notify_riders_on_new_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_provider_name text;
  v_rider record;
  v_dist double precision;
  v_priority integer;
begin
  if new.status <> 'available'
     or coalesce(new.distribution_type, 'open_to_all') <> 'community_care'
     or new.latitude is null
     or new.longitude is null then
    return new;
  end if;

  select coalesce(organization_name, full_name, 'Food Provider')
  into v_provider_name
  from public.profiles
  where id = new.provider_id;

  for v_rider in
    select distinct p.id, p.latitude, p.longitude
    from public.profiles p
    left join public.user_capabilities uc on uc.user_id = p.id
    where p.id <> new.provider_id
      and p.verification_status <> 'rejected'
      and (p.role = 'volunteer' or uc.capability = 'volunteer')
      and p.latitude is not null
      and p.longitude is not null
  loop
    v_dist := public.haversine_distance_km(new.latitude, new.longitude, v_rider.latitude, v_rider.longitude);
    if v_dist is null then
      continue;
    end if;

    v_dist := round(v_dist::numeric, 1);

    select count(*) + 1 into v_priority
    from public.food_listings l
    where l.id <> new.id
      and coalesce(l.distribution_type, 'open_to_all') = 'community_care'
      and l.status in ('available', 'reserved', 'in_transit')
      and l.expires_at > now()
      and (
        round(public.haversine_distance_km(l.latitude, l.longitude, v_rider.latitude, v_rider.longitude)::numeric, 1) < v_dist
        or (
          round(public.haversine_distance_km(l.latitude, l.longitude, v_rider.latitude, v_rider.longitude)::numeric, 1) = v_dist
          and l.created_at < new.created_at
        )
      );

    insert into public.notifications (
      recipient_id,
      listing_id,
      type,
      title,
      message,
      distance_km,
      priority_rank
    )
    values (
      v_rider.id,
      new.id,
      'nearby_surplus_priority',
      format('Community Help Priority #%s (%s km)', v_priority, v_dist),
      format(
        '%s posted "%s" (%s servings) at %s — %s km away.',
        v_provider_name,
        new.title,
        new.servings_estimate,
        new.pickup_address,
        v_dist
      ),
      v_dist,
      v_priority
    )
    on conflict (recipient_id, listing_id)
      where type = 'nearby_surplus_priority' and listing_id is not null
    do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_food_listings_notify_riders on public.food_listings;
create trigger trg_food_listings_notify_riders
  after insert on public.food_listings
  for each row execute function public.notify_riders_on_new_listing();

-- 5. PROVIDER NEARBY ELIGIBLE NGO COUNT RPC & RIDER PRIORITY RPC
create or replace function public.get_provider_nearby_ngo_counts(
  p_listing_ids uuid[]
)
returns table (
  listing_id uuid,
  nearby_ngo_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    l.id as listing_id,
    (
      select count(*)::integer
      from public.profiles ngo
      where ngo.role = 'ngo'
        and ngo.verification_status = 'verified'
        and ngo.latitude is not null
        and ngo.longitude is not null
        and round(public.haversine_distance_km(l.latitude, l.longitude, ngo.latitude, ngo.longitude)::numeric, 3) <= 10.000
    ) as nearby_ngo_count
  from public.food_listings l
  where l.id = any(p_listing_ids)
    and (l.provider_id = auth.uid() or public.is_admin());
$$;

grant execute on function public.get_provider_nearby_ngo_counts(uuid[]) to authenticated;

drop function if exists public.get_rider_priority_listings();
create or replace function public.get_rider_priority_listings()
returns table (
  id uuid,
  provider_id uuid,
  provider_name text,
  title text,
  category text,
  distribution_type text,
  servings_estimate integer,
  pickup_address text,
  latitude double precision,
  longitude double precision,
  status public.listing_status,
  expires_at timestamptz,
  created_at timestamptz,
  distance_km double precision,
  priority_rank bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_lat double precision;
  v_lng double precision;
begin
  if v_uid is null or not public.has_capability('volunteer') then
    return;
  end if;

  select latitude, longitude into v_lat, v_lng
  from public.profiles
  where id = v_uid;

  if v_lat is null or v_lng is null then
    return;
  end if;

  return query
  with ranked as (
    select
      l.id,
      l.provider_id,
      coalesce(p.organization_name, p.full_name, 'Food Provider') as provider_name,
      l.title,
      l.category,
      coalesce(l.distribution_type, 'open_to_all') as distribution_type,
      l.servings_estimate,
      l.pickup_address,
      l.latitude,
      l.longitude,
      l.status,
      l.expires_at,
      l.created_at,
      round(public.haversine_distance_km(l.latitude, l.longitude, v_lat, v_lng)::numeric, 1)::double precision as distance_km
    from public.food_listings l
    join public.profiles p on p.id = l.provider_id
    where l.expires_at > now()
      and coalesce(l.distribution_type, 'open_to_all') = 'community_care'
      and l.status in ('available', 'reserved', 'in_transit')
      and exists (
        select 1 from public.community_food_allocations a
        where a.food_listing_id = l.id
          and a.allocation_status = 'allocated'
      )
  )
  select
    r.*,
    row_number() over (order by r.distance_km asc, r.created_at asc) as priority_rank
  from ranked r
  order by r.distance_km asc, r.created_at asc;
end;
$$;

grant execute on function public.get_rider_priority_listings() to authenticated;

-- 6. ENABLE REALTIME FOR FOOD_LISTINGS
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'food_listings'
    ) then
      alter publication supabase_realtime add table public.food_listings;
    end if;
  end if;
end $$;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
