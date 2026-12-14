-- =============================================================================
-- FoodBridge — The Food Rescue Journey: Ranking, Badges & Community Recognition
-- Additive, non-destructive migration (DO NOT execute without explicit approval)
-- =============================================================================

-- 1. Profile public leaderboard opt-in/opt-out preference
alter table public.profiles
  add column if not exists leaderboard_visible boolean not null default true;

-- 2. Verified completion timestamp on food_listings (never inferred from updated_at)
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

-- Ensure enforce_food_listing_update() permits nested trusted verification triggers
-- (e.g. when service_role completes image comparison and updates completed_at)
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

-- Trusted trigger: set listing.completed_at ONLY when delivery_tasks reaches genuine Verified state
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

-- Trusted trigger: set listing.completed_at ONLY when self-pickup reaches genuine verified state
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

-- 3. Ranking Flags (non-punitive anomaly review + independent listing & daily caps)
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

-- 4. Auditable Ranking Adjustments (Admin-only)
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

-- 5. Appreciation Certificates (Verified NGO -> Verified Riding Savior)
create sequence if not exists public.certificate_code_seq start with 1001 increment by 1;

create table if not exists public.appreciation_certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_code text not null unique,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid not null references public.profiles(id) on delete cascade,
  delivery_id uuid not null references public.delivery_tasks(id) on delete cascade,
  title text not null,
  message text,
  issued_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'revoked')),
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  unique (ngo_id, delivery_id)
);

create index if not exists idx_certificates_volunteer on public.appreciation_certificates(volunteer_id);
create index if not exists idx_certificates_code on public.appreciation_certificates(certificate_code);

-- 6. Non-Monetary Sponsorship & Appreciation Offers (Provider -> Riding Savior)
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

-- 7. Thank-You Notes (Submitted as pending; Admin-approved)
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

-- 8. Lightweight Community Mentorship Tips (Submitted as pending; Admin-approved)
create table if not exists public.mentorship_tips (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  category text not null default 'general' check (category in ('general', 'food_safety', 'delivery', 'packaging')),
  tip_text text not null check (char_length(trim(tip_text)) between 1 and 240),
  moderation_status text not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'rejected', 'hidden')),
  created_at timestamptz not null default now()
);

-- =============================================================================
-- ROW LEVEL SECURITY & GRANTS
-- =============================================================================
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

-- ranking_flags: Admin only
drop policy if exists "Admins manage ranking flags" on public.ranking_flags;
create policy "Admins manage ranking flags"
  on public.ranking_flags for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ranking_adjustments: Own read or Admin all
drop policy if exists "Users read own adjustments or admin all" on public.ranking_adjustments;
create policy "Users read own adjustments or admin all"
  on public.ranking_adjustments for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Admins insert ranking adjustments" on public.ranking_adjustments;
create policy "Admins insert ranking adjustments"
  on public.ranking_adjustments for insert
  to authenticated
  with check (public.is_admin());

-- appreciation_certificates: Participants read own, Admin all (insert via RPC only)
drop policy if exists "Certificate participants or admin can read" on public.appreciation_certificates;
create policy "Certificate participants or admin can read"
  on public.appreciation_certificates for select
  to authenticated
  using (ngo_id = auth.uid() or volunteer_id = auth.uid() or public.is_admin());

drop policy if exists "Admins update certificates" on public.appreciation_certificates;
create policy "Admins update certificates"
  on public.appreciation_certificates for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- sponsorship_offers: Participant updates go ONLY through respond_sponsorship_offer() RPC;
-- direct table UPDATE is restricted to Admins only so participants cannot alter title/terms/ids.
drop policy if exists "Sponsorship participants or admin can read" on public.sponsorship_offers;
create policy "Sponsorship participants or admin can read"
  on public.sponsorship_offers for select
  to authenticated
  using (provider_id = auth.uid() or volunteer_id = auth.uid() or public.is_admin());

drop policy if exists "Verified providers can create sponsorship offers" on public.sponsorship_offers;
create policy "Verified providers can create sponsorship offers"
  on public.sponsorship_offers for insert
  to authenticated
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
  on public.sponsorship_offers for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- thank_you_notes: submitted as 'pending'; recipients see 'approved' only; Admins moderate
drop policy if exists "Thank you note participants or admin can read" on public.thank_you_notes;
create policy "Thank you note participants or admin can read"
  on public.thank_you_notes for select
  to authenticated
  using (
    sender_id = auth.uid()
    or public.is_admin()
    or (recipient_id = auth.uid() and moderation_status = 'approved')
  );

drop policy if exists "Verified NGO or provider can send thank you note" on public.thank_you_notes;
create policy "Verified NGO or provider can send thank you note"
  on public.thank_you_notes for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and sender_id <> recipient_id
    and public.is_verified_user()
    and moderation_status = 'pending'
    and (
      (sender_role = 'ngo' and public.current_user_role() = 'ngo')
      or (sender_role = 'provider' and public.has_capability('provider'))
    )
    and exists (
      select 1 from public.delivery_tasks d
      where d.volunteer_id = recipient_id
        and (d.ngo_id = auth.uid() or d.provider_id = auth.uid())
        and d.delivery_status = 'Verified'
        and d.image_comparison_status in ('Matched', 'Manually Approved')
    )
  );

drop policy if exists "Admins moderate thank you notes" on public.thank_you_notes;
create policy "Admins moderate thank you notes"
  on public.thank_you_notes for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- mentorship_tips: users submit as 'pending' only; Admins approve/reject/hide
drop policy if exists "Authenticated users read approved mentorship tips" on public.mentorship_tips;
create policy "Authenticated users read approved mentorship tips"
  on public.mentorship_tips for select
  to authenticated
  using (moderation_status = 'approved' or author_id = auth.uid() or public.is_admin());

drop policy if exists "Verified users can post mentorship tips" on public.mentorship_tips;
drop policy if exists "Verified users submit pending mentorship tips" on public.mentorship_tips;
create policy "Verified users submit pending mentorship tips"
  on public.mentorship_tips for insert
  to authenticated
  with check (
    author_id = auth.uid()
    and public.is_verified_user()
    and moderation_status = 'pending'
  );

drop policy if exists "Admins moderate mentorship tips" on public.mentorship_tips;
create policy "Admins moderate mentorship tips"
  on public.mentorship_tips for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- =============================================================================
-- SECURITY DEFINER RPCs (STRICT VERIFICATION + INDEPENDENT CAPS + NO PII)
-- =============================================================================

-- Safe RPC for Sponsorship status transitions (prevents tampering with title/terms/ids)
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

-- Helper: sync anti-gaming flags idempotently for verified listings > 500 AND daily totals > 2000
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

  -- 1. Flag single verified listings > 500 servings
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

  -- 2. Flag UTC daily provider totals > 2000 servings (independent of listing-level approval)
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

  -- 3. Refresh previously flagged daily-cap rows whose recalculated total is now <= 2000
  -- (preserving Admin audit metadata: status, admin_notes, reviewed_by, reviewed_at)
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

-- Public Leaderboard RPC (strict verification timestamps; no delivered_at fallback)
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

-- Private Journey Summary RPC (strict verification timestamps; consistent with public ranking rules)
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
  from public.delivery_tasks d
  where d.ngo_id = caller_id
    and d.delivery_status = 'Verified'
    and d.image_comparison_status in ('Matched', 'Manually Approved');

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

-- Public Community Impact & Monthly Transparency Report RPC (no delivered_at fallback)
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

-- Issue Appreciation Certificate RPC (Verified NGO -> Eligible Riding Savior only)
create or replace function public.issue_appreciation_certificate(
  p_volunteer_id uuid,
  p_delivery_id uuid,
  p_title text,
  p_message text default null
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

  select * into recipient_prof from public.profiles where id = p_volunteer_id;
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

  cert_code := 'FB-CERT-' || to_char(now() at time zone 'UTC', 'YYYY') || '-' || lpad(nextval('public.certificate_code_seq')::text, 5, '0');

  insert into public.appreciation_certificates (
    certificate_code, ngo_id, volunteer_id, delivery_id, title, message
  ) values (
    cert_code,
    caller_id,
    p_volunteer_id,
    p_delivery_id,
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
    format('%s issued appreciation certificate %s for your verified delivery.',
      coalesce(nullif(trim(caller_prof.organization_name), ''), caller_prof.full_name),
      cert_code)
  );

  return inserted_row;
end;
$$;

-- Public Certificate Verification RPC (No PII or internal UUIDs exposed)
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
    'recipientDisplayName', case
      when vol.leaderboard_visible then coalesce(nullif(trim(vol.organization_name), ''), vol.full_name)
      else 'Verified Riding Savior'
    end,
    'revokeReason', case when c.status = 'revoked' then c.revoke_reason else null end
  )
  from public.appreciation_certificates c
  join public.profiles ngo on ngo.id = c.ngo_id
  join public.profiles vol on vol.id = c.volunteer_id
  where upper(trim(c.certificate_code)) = upper(trim(coalesce(p_code, '')))
  limit 1;
$$;

-- Public NGO Appreciation Wall RPC (Approved public NGO notes only, safe display names)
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

-- Public Mentorship Tips RPC (Approved tips only, safe display names)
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

-- Admin Review Ranking Flag RPC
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

-- Admin Revoke Certificate RPC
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

-- =============================================================================
-- EXPLICIT FUNCTION EXECUTION PERMISSIONS (REVOKE FROM PUBLIC, LEAST PRIVILEGE)
-- =============================================================================
revoke all on function public.enforce_food_listing_completed_at() from public;
revoke all on function public.sync_listing_completed_at_on_delivery_verified() from public;
revoke all on function public.sync_listing_completed_at_on_self_pickup_verified() from public;
revoke all on function public.respond_sponsorship_offer(uuid, text) from public;
revoke all on function public.sync_ranking_flags_for_verified_contributions() from public;
revoke all on function public.get_public_leaderboard(text, text, integer) from public;
revoke all on function public.get_my_journey_summary() from public;
revoke all on function public.get_public_community_impact() from public;
revoke all on function public.issue_appreciation_certificate(uuid, uuid, text, text) from public;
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
grant execute on function public.issue_appreciation_certificate(uuid, uuid, text, text) to authenticated;
grant execute on function public.verify_public_certificate(text) to anon, authenticated;
grant execute on function public.get_public_appreciation_wall(integer) to anon, authenticated;
grant execute on function public.get_public_mentorship_tips(integer) to anon, authenticated;
grant execute on function public.admin_review_ranking_flag(uuid, text, text) to authenticated;
grant execute on function public.admin_revoke_certificate(uuid, text) to authenticated;

notify pgrst, 'reload schema';
