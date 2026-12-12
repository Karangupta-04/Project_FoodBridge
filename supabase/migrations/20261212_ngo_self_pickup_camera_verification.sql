-- =============================================================================
-- FoodBridge: NGO Self-Pickup Single-Side Camera Verification
-- Additive migration reusing public.food_requests and private delivery-verification bucket.
-- =============================================================================

-- 1. Add missing self-pickup verification columns to public.food_requests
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

create index if not exists idx_food_requests_pickup_status
  on public.food_requests(pickup_status);
create index if not exists idx_food_requests_image_verification_status
  on public.food_requests(image_verification_status);

-- Backfill existing self-pickup rows safely
do $$
begin
  perform set_config('app.trusted_request_op', 'true', true);
  update public.food_requests
  set pickup_status = case
    when status = 'approved' then 'pending_pickup'
    when status = 'completed' then 'completed'
    when status in ('rejected', 'cancelled') then 'cancelled'
    else pickup_status
  end
  where delivery_preference = 'self_pickup'
    and pickup_status is null;
end $$;

-- 2. Trigger to protect verification fields and enforce self-pickup completion rules
create or replace function public.enforce_food_request_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Auto-initialize pickup_status when a self_pickup request is approved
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

-- 3. Trusted RPC: NGO submits live-camera photo path for self-pickup verification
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

-- 4. Trusted RPC: Edge Function (service_role) completes automatic self-pickup verification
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

-- 5. Trusted RPC: Mark self-pickup verification as failed if Edge Function invocation fails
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

-- 6. Trusted RPC: Admin manual review of failed / review_required self-pickup cases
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

-- 7. Extend private storage bucket RLS helper for self-pickup/<request_id>/ngo/collection.<ext>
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
begin
  if auth.uid() is null then
    return false;
  end if;

  -- Path A: NGO Self-Pickup -> self-pickup/<request_id>/ngo/collection.(jpg|jpeg|png|webp)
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

    if operation = 'select' then
      return public.is_admin()
        or auth.uid() = req_row.ngo_id
        or auth.uid() = listing_provider_id;
    end if;

    if operation in ('insert', 'update') then
      return stage = 'ngo'
        and file_name ~ '^collection\.(jpg|jpeg|png|webp)$'
        and auth.uid() = req_row.ngo_id
        and req_row.status = 'approved'
        and coalesce(req_row.pickup_status, 'pending_pickup') = 'pending_pickup'
        and coalesce(req_row.image_verification_status, 'pending') in ('pending', 'failed', 'review_required', 'rejected');
    end if;

    if operation = 'delete' then
      return public.is_admin();
    end if;

    return false;
  end if;

  -- Path B: Two-stage Riding Saviour delivery -> <delivery_id>/(rider|ngo)/(handover|received).<ext>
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

-- 8. Enable Realtime on food_requests so NGO & Provider dashboards auto-refresh
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'food_requests'
    ) then
      alter publication supabase_realtime add table public.food_requests;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
