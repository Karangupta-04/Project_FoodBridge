-- =============================================================================
-- FoodBridge Migration: Two-Stage Camera Verification with Separate
-- delivery_status and image_comparison_status
-- Non-destructive, idempotent migration for live Supabase databases.
-- =============================================================================

-- 1. Extend delivery_status enum safely (never cast 'verified' at DDL time in same tx)
alter type public.delivery_status add value if not exists 'verified';

-- 2. Sequence for human-readable delivery codes (e.g., FB-DEL-001)
create sequence if not exists public.delivery_code_seq start with 1 increment by 1;

-- 3. Add two-stage verification columns to existing public.delivery_tasks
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

-- Ensure CHECK constraints for independent delivery_status and image_comparison_status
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
      'Review Required',
      'Manually Approved',
      'Rejected'
    )
  );

-- Backfill delivery_status and delivery_code for any existing rows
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

create unique index if not exists idx_delivery_tasks_delivery_code
  on public.delivery_tasks(delivery_code)
  where delivery_code is not null;
create index if not exists idx_delivery_tasks_delivery_status
  on public.delivery_tasks(delivery_status);
create index if not exists idx_delivery_tasks_image_comparison_status
  on public.delivery_tasks(image_comparison_status);

-- 4. Configurable verification settings (threshold)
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

-- 5. Verification audit trail table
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

-- 6. Notifications table (notifies NGO when rider submits proof, etc.)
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

-- 7. Trigger to auto-assign delivery_code & default independent statuses on INSERT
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

-- 8. Trigger to protect independent verification statuses from unauthorized client updates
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

  -- Block direct tampering with camera verification & comparison columns from browser clients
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

  -- Ordinary users cannot override a Verified delivery state
  if old.delivery_status = 'Verified' and not public.is_admin() then
    raise exception 'Verified deliveries cannot be modified.'
      using errcode = '42501';
  end if;

  -- Delivery cannot be marked Delivered or Verified directly without the two-stage camera RPCs
  if (new.delivery_status = 'Verified' or new.status::text = 'verified') then
    raise exception 'Deliveries cannot be marked Verified before backend image comparison or Admin approval.'
      using errcode = '42501';
  end if;

  if (new.delivery_status = 'Delivered' or new.status::text = 'delivered')
     and old.delivery_status <> 'Delivered' then
    raise exception 'Submit handover proof photograph via camera verification before marking a delivery Delivered.'
      using errcode = '42501';
  end if;

  -- Keep delivery_status in sync for standard pre-delivery transitions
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

-- 9. Trusted Backend RPCs for Two-Stage Camera Verification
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

  if task_row.provider_id = caller_id then
    raise exception 'Providers cannot submit delivery handover proof for their own listing.'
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

  -- Keep delivery_status = 'Delivered' and set image_comparison_status = 'Processing'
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

create or replace function public.complete_delivery_image_comparison(
  p_delivery_id uuid,
  p_similarity_score numeric,
  p_passed boolean,
  p_details jsonb default '{}'::jsonb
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
begin
  -- Restrict to backend service_role (Supabase Edge Function)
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

  -- Idempotency guard: prevent duplicate processing after terminal comparison
  if task_row.image_comparison_status in ('Matched', 'Review Required', 'Manually Approved', 'Rejected') then
    return task_row;
  end if;

  if p_passed then
    next_comp_status := 'Matched';
    next_del_status := 'Verified';
    next_enum_status := 'verified';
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
    case when p_passed then 'comparison_matched' else 'comparison_review_required' end,
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    updated_row.similarity_score,
    coalesce(p_details, '{}'::jsonb)
  );

  if p_passed then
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
  else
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
    case when p_passed then 'delivery_image_matched' else 'delivery_image_review_required' end,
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

-- 10. Update get_platform_stats() to count both 'Delivered' and 'Verified' deliveries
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
    where delivery_status in ('Delivered', 'Verified')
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

-- 11. Storage Bucket: private 'delivery-verification' bucket + least-privilege policies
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
  stage text;
  file_name text;
  task_row public.delivery_tasks;
begin
  if auth.uid() is null then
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
        and task_row.provider_id <> auth.uid()
        and task_row.delivery_status in ('Picked Up', 'Delivered')
        and task_row.rider_photo_path is null;
    end if;

    if stage = 'ngo' and file_name ~ '^received\.(jpg|jpeg|png|webp)$' then
      return auth.uid() = task_row.ngo_id
        and task_row.delivery_status = 'Delivered'
        and task_row.rider_photo_path is not null
        and task_row.ngo_photo_path is null;
    end if;

    return false;
  end if;

  if operation = 'delete' then
    return public.is_admin();
  end if;

  return false;
end;
$$;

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

-- 12. Update food_listings update policy to remain compatible with Verified deliveries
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

-- 13. Grants & RLS for new tables and RPCs
grant select on public.verification_settings to authenticated;
grant all on public.verification_settings to service_role;

grant select on public.delivery_verification_events to authenticated;
grant all on public.delivery_verification_events to service_role;

grant select, update on public.notifications to authenticated;
grant all on public.notifications to service_role;

grant execute on function public.submit_rider_handover_proof(uuid, text, text) to authenticated;
grant execute on function public.submit_ngo_received_proof(uuid, text) to authenticated;
grant execute on function public.complete_delivery_image_comparison(uuid, numeric, boolean, jsonb) to service_role;
grant execute on function public.admin_review_delivery_verification(uuid, text, text) to authenticated;
grant execute on function public.update_similarity_threshold(numeric) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
grant execute on function public.can_access_delivery_verification_object(text, text) to authenticated;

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

-- 14. Enable Supabase Realtime for delivery_tasks & notifications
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
  end if;
end $$;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
