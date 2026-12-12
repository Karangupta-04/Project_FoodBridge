-- =============================================================================
-- FoodBridge Migration: 3-Way Image Comparison Outcomes (Matched / Not Matched /
-- Review Required) & Comparison Failure Retry Support
-- Non-destructive, idempotent migration for live Supabase databases.
-- =============================================================================

-- 1. Extend image_comparison_status CHECK constraint to support 'Not Matched' and 'Comparison Failed'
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

-- 2. Allow NGO to re-submit received-food photo if previous comparison was 'Not Matched' or 'Comparison Failed'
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

-- 3. Update complete_delivery_image_comparison to support Matched, Review Required, Not Matched, and Comparison Failed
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

  -- Idempotency guard for terminal outcomes (allow re-run if previously Not Matched or Comparison Failed)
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

revoke all on function public.complete_delivery_image_comparison(uuid, numeric, boolean, jsonb, text) from public;
grant execute on function public.complete_delivery_image_comparison(uuid, numeric, boolean, jsonb, text) to service_role;

-- 4. Safe RPC to record Comparison Failed so NGO/Admin can retry instead of staying stuck in Processing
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

revoke all on function public.mark_delivery_comparison_failed(uuid, text) from public;
grant execute on function public.mark_delivery_comparison_failed(uuid, text) to authenticated;

notify pgrst, 'reload schema';
