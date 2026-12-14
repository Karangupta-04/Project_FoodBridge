-- =============================================================================
-- FoodBridge — NGO Recognition for Food Providers & Riding Saviors,
-- NGO-Only Thank-You Notes, and NGO Verified Self-Pickup Rescue Progress
-- Additive, backward-compatible migration (DO NOT execute without review)
-- =============================================================================

-- 1. Extend appreciation_certificates to support both Riding Saviors and Food Providers
alter table public.appreciation_certificates
  add column if not exists recipient_id uuid references public.profiles(id) on delete cascade;

alter table public.appreciation_certificates
  add column if not exists recipient_role text not null default 'volunteer';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'chk_appreciation_certificates_recipient_role'
      and conrelid = 'public.appreciation_certificates'::regclass
  ) then
    alter table public.appreciation_certificates
      add constraint chk_appreciation_certificates_recipient_role
      check (recipient_role in ('volunteer', 'provider'));
  end if;
end $$;

alter table public.appreciation_certificates
  add column if not exists request_id uuid references public.food_requests(id) on delete cascade;

update public.appreciation_certificates
set recipient_id = volunteer_id
where recipient_id is null
  and volunteer_id is not null;

alter table public.appreciation_certificates
  alter column volunteer_id drop not null;

alter table public.appreciation_certificates
  alter column delivery_id drop not null;

alter table public.appreciation_certificates
  drop constraint if exists appreciation_certificates_ngo_id_delivery_id_key;

create unique index if not exists idx_certificates_unique_delivery_role
  on public.appreciation_certificates(ngo_id, delivery_id, recipient_role)
  where delivery_id is not null;

create unique index if not exists idx_certificates_unique_request_role
  on public.appreciation_certificates(ngo_id, request_id, recipient_role)
  where request_id is not null;

create index if not exists idx_certificates_recipient
  on public.appreciation_certificates(recipient_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'chk_appreciation_certificates_activity_ref'
      and conrelid = 'public.appreciation_certificates'::regclass
  ) then
    alter table public.appreciation_certificates
      add constraint chk_appreciation_certificates_activity_ref
      check (delivery_id is not null or request_id is not null);
  end if;
end $$;

drop policy if exists "Certificate participants or admin can read" on public.appreciation_certificates;
create policy "Certificate participants or admin can read"
  on public.appreciation_certificates for select
  to authenticated
  using (
    ngo_id = auth.uid()
    or volunteer_id = auth.uid()
    or recipient_id = auth.uid()
    or public.is_admin()
  );

-- 2. Update issue_appreciation_certificate RPC (Verified NGO -> Verified Riding Savior OR Verified Food Provider)
drop function if exists public.issue_appreciation_certificate(uuid, uuid, text, text);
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

revoke all on function public.issue_appreciation_certificate(uuid, uuid, text, text, text, uuid) from public;
grant execute on function public.issue_appreciation_certificate(uuid, uuid, text, text, text, uuid) to authenticated;

-- 3. Update verify_public_certificate RPC to include recipientRole and provider privacy label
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

-- 4. Restrict thank_you_notes INSERT to verified NGOs only (remove Provider sending permission)
drop policy if exists "Verified NGO or provider can send thank you note" on public.thank_you_notes;
drop policy if exists "Verified NGO can send thank you note" on public.thank_you_notes;
create policy "Verified NGO can send thank you note"
  on public.thank_you_notes for insert
  to authenticated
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

-- Update get_public_appreciation_wall privacy label for both Riding Saviors and Food Providers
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

-- 5. Update get_my_journey_summary() so ngoVerifiedDeliveries includes verified self-pickups too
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
  ngo_verified_deliveries bigint := 0;
  ngo_verified_pickups bigint := 0;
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
  into ngo_verified_deliveries
  from public.delivery_tasks d
  where d.ngo_id = caller_id
    and d.delivery_status = 'Verified'
    and d.image_comparison_status in ('Matched', 'Manually Approved');

  select count(*)::bigint
  into ngo_verified_pickups
  from public.food_requests r
  where r.ngo_id = caller_id
    and r.delivery_preference = 'self_pickup'
    and r.pickup_status = 'completed'
    and r.image_verification_status in ('verified', 'manually_approved');

  ngo_verified_count := ngo_verified_deliveries + ngo_verified_pickups;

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

notify pgrst, 'reload schema';
